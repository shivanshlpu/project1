import { Test, TestingModule } from '@nestjs/testing';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { DatabaseModule } from '../../database/database.module';
import { DatabaseService } from '../../database/database.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { BadRequestException } from '@nestjs/common';

describe('Tasks & 20m Geofence (Node 4 DoD Verification)', () => {
  let service: TasksService;
  let db: DatabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule, NotificationsModule, InventoryModule, OrdersModule],
      providers: [TasksService],
    }).compile();

    service = module.get<TasksService>(TasksService);
    db = module.get<DatabaseService>(DatabaseService);
    await db.onModuleInit();

    const t1 = db.tasks.find((t) => t.id === 'task-01');
    if (t1) {
      const now = new Date();
      t1.date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      t1.status = 'ASSIGNED';
    }
  });

  it('should create task and record assignment history', async () => {
    const task = await service.createTask(
      {
        title: 'New Clinic Detailing',
        assigned_mr_id: 'usr-mr-01',
        date: '2026-09-06',
        time: '14:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
      },
      'usr-mgr-01',
    );

    expect(task.id).toBeDefined();
    expect(task.geofence_radius_m).toBe(20);

    const assignment = db.taskAssignments.find((ta) => ta.task_id === task.id);
    expect(assignment).toBeDefined();
    expect(assignment?.mr_id).toBe('usr-mr-01');
  });

  it('should allow startTask when within 20m radius and log verification', async () => {
    // Task 1 coordinates: (28.5245, 77.2066)
    // Within ~5 meters: (28.52454, 77.20662)
    const res = await service.startTask('task-01', 'usr-mr-01', {
      latitude: 28.52454,
      longitude: 77.20662,
      gps_accuracy_m: 12,
    });

    expect(res.task.status).toBe('IN_PROGRESS');
    expect(res.verification.verified).toBe(true);
    expect(res.verification.distance_m).toBeLessThanOrEqual(20);

    // Verify audit log has the verification record
    const record = db.locationVerifications.find((lv) => lv.task_id === 'task-01');
    expect(record).toBeDefined();
    expect(record?.verified).toBe(true);
  });

  it('should reject startTask when distance > 20m and record unverified attempt', async () => {
    // Over 1km away: (28.5400, 77.2200)
    await expect(
      service.startTask('task-01', 'usr-mr-01', {
        latitude: 28.54,
        longitude: 77.22,
        gps_accuracy_m: 15,
      }),
    ).rejects.toThrow(BadRequestException);

    // Crucial PRD requirement: rejected attempt MUST be stored in location_verifications for audit!
    const failedLog = db.locationVerifications.find(
      (lv) => lv.task_id === 'task-01' && lv.verified === false,
    );
    expect(failedLog).toBeDefined();
    expect(failedLog?.distance_m).toBeGreaterThan(20);
  });

  it('should reject startTask when GPS accuracy is poor (>50m)', async () => {
    // Coordinates match exactly, but GPS accuracy is 65m (>50m threshold)
    await expect(
      service.startTask('task-01', 'usr-mr-01', {
        latitude: 28.5245,
        longitude: 77.2066,
        gps_accuracy_m: 65,
      }),
    ).rejects.toThrow(BadRequestException);

    const log = db.locationVerifications.find(
      (lv) => lv.task_id === 'task-01' && lv.gps_accuracy_m === 65,
    );
    expect(log).toBeDefined();
    expect(log?.verified).toBe(false);
  });

  it('should track secret meeting duration and capture immediate orders without signature', async () => {
    // Start task on-site
    await service.startTask('task-01', 'usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
      gps_accuracy_m: 10,
    });

    const taskBefore = db.tasks.find((t) => t.id === 'task-01');
    expect(taskBefore?.started_at).toBeDefined();

    // Complete task on-site with outcome and immediate orders
    const res = await service.completeTask('task-01', 'usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
      gps_accuracy_m: 10,
      outcome: 'Doctor agreed to prescribe CardioFix-50 for 20 new patients.',
      orders: [
        { product_name: 'CardioFix-50', quantity: 25, unit_price: 180, total_amount: 4500 },
      ],
    });

    expect(res.task.status).toBe('COMPLETED');
    expect(res.task.completed_at).toBeDefined();
    expect(res.task.duration_seconds).toBeGreaterThanOrEqual(1);
    expect(res.task.outcome).toContain('CardioFix-50');
    expect(res.task.orders?.length).toBe(1);

    // Verify secret duration is visible to Owner/Admin
    const adminTasks = await service.getAdminTasks({ mr_id: 'usr-mr-01' });
    const completedAdminTask = adminTasks.find((t) => t.id === 'task-01');
    expect(completedAdminTask?.duration_seconds).toBeDefined();
    expect(completedAdminTask?.orders?.[0].product_name).toBe('CardioFix-50');

    // Verify secret duration is HIDDEN from MR's personal view
    const myTasks = await service.getMyTasks('usr-mr-01');
    const myCompletedTask = myTasks.find((t) => t.id === 'task-01');
    expect((myCompletedTask as any)?.duration_seconds).toBeUndefined();
  });

  it('hides tasks suspended >4 days from MR endpoints while keeping them visible to Admin and restoring on unsuspend', async () => {
    const now = Date.now();
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();
    const tenDaysAgoDate = tenDaysAgo.slice(0, 10);

    db.tasks.push(
      {
        id: 'task-susp-recent',
        title: 'Recent Suspended Call',
        description: '',
        assigned_mr_id: 'usr-mr-01',
        date: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        time: '10:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
        priority: 'MEDIUM',
        status: 'SUSPENDED',
        suspended_at: twoDaysAgo,
        created_by: 'usr-mgr-01',
        created_at: twoDaysAgo,
      } as any,
      {
        id: 'task-susp-old',
        title: 'Old Suspended Call',
        description: '',
        assigned_mr_id: 'usr-mr-01',
        date: tenDaysAgoDate,
        time: '11:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
        priority: 'MEDIUM',
        status: 'SUSPENDED',
        suspended_at: tenDaysAgo,
        created_by: 'usr-mgr-01',
        created_at: tenDaysAgo,
      } as any,
    );

    const mrMyTasks = await service.getMyTasks('usr-mr-01');
    expect(mrMyTasks.some((t) => t.id === 'task-susp-recent')).toBe(true);
    expect(mrMyTasks.some((t) => t.id === 'task-susp-old')).toBe(false);

    const mrFilteredList = await service.getAdminTasks(
      { mr_id: 'usr-mr-01' },
      { excludeStaleSuspended: true },
    );
    expect(mrFilteredList.some((t) => t.id === 'task-susp-recent')).toBe(true);
    expect(mrFilteredList.some((t) => t.id === 'task-susp-old')).toBe(false);

    const adminList = await service.getAdminTasks({ mr_id: 'usr-mr-01' });
    expect(adminList.some((t) => t.id === 'task-susp-old')).toBe(true);

    // Unsuspend the old task from Admin Dashboard -> immediately reappears in MR app
    await service.unsuspendTask('task-susp-old', 'usr-admin-01');
    const mrAfterUnsuspend = await service.getMyTasks('usr-mr-01');
    const restored = mrAfterUnsuspend.find((t) => t.id === 'task-susp-old');
    expect(restored).toBeDefined();
    expect(restored?.status).toBe('ASSIGNED');
  });

  it('filters getAdminTasks cleanly for status=SUSPENDED and status=COMPLETED across startDate/endDate including normalized dates', async () => {
    db.tasks.push(
      {
        id: 'task-susp-in-range',
        title: 'Suspended Scheduled In Range',
        description: '',
        assigned_mr_id: 'usr-mr-01',
        date: '15-12-2026',
        time: '10:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
        priority: 'MEDIUM',
        status: 'SUSPENDED',
        suspended_at: '2026-12-16T01:00:00.000Z',
        created_by: 'usr-mgr-01',
        created_at: '2026-12-14T08:00:00.000Z',
      } as any,
      {
        id: 'task-susp-out-range',
        title: 'Suspended Scheduled Out Of Range',
        description: '',
        assigned_mr_id: 'usr-mr-01',
        date: '2026-11-20',
        time: '10:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
        priority: 'MEDIUM',
        status: 'SUSPENDED',
        suspended_at: '2026-12-16T01:00:00.000Z',
        created_by: 'usr-mgr-01',
        created_at: '2026-11-19T08:00:00.000Z',
      } as any,
      {
        id: 'task-comp-in-range',
        title: 'Completed In Range',
        description: '',
        assigned_mr_id: 'usr-mr-01',
        date: '2026-12-18',
        time: '11:00:00',
        latitude: 28.5245,
        longitude: 77.2066,
        geofence_radius_m: 20,
        priority: 'MEDIUM',
        status: 'COMPLETED',
        completed_at: '2026-12-18T11:30:00.000Z',
        created_by: 'usr-mgr-01',
        created_at: '2026-12-17T08:00:00.000Z',
      } as any,
    );

    const suspendedInRange = await service.getAdminTasks({
      status: 'SUSPENDED',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(suspendedInRange.map((t) => t.id)).toEqual(['task-susp-in-range']);

    const completedInRange = await service.getAdminTasks({
      status: 'COMPLETED',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(completedInRange.map((t) => t.id)).toEqual(['task-comp-in-range']);
  });

  it('includes today auto-suspended overdue tasks when includeSuspendedAt is enabled on /tasks', async () => {
    const now = new Date();
    const formatLocal = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayIso = formatLocal(now);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayIso = formatLocal(yesterday);

    db.tasks.push({
      id: 'task-auto-suspended-today',
      title: 'Overdue Yesterday Auto-Suspended Today',
      description: '',
      assigned_mr_id: 'usr-mr-01',
      date: yesterdayIso,
      time: '10:00:00',
      latitude: 28.5245,
      longitude: 77.2066,
      geofence_radius_m: 20,
      priority: 'HIGH',
      status: 'ASSIGNED',
      created_by: 'usr-mgr-01',
      created_at: yesterday.toISOString(),
    } as any);

    // Without includeSuspendedAt, strict task.date filtering does not include yesterday-dated tasks
    const strictToday = await service.getAdminTasks({
      status: 'SUSPENDED',
      startDate: todayIso,
      endDate: todayIso,
    });
    expect(strictToday.some((t) => t.id === 'task-auto-suspended-today')).toBe(false);

    // With includeSuspendedAt via TasksController, Approval Hub Today filter returns tasks suspended today
    const controller = new TasksController(service);
    const approvalToday = await controller.getAdminTasks(
      undefined,
      'SUSPENDED',
      todayIso,
      todayIso,
      'true',
      { id: 'usr-admin-01', role: 'SUPER_ADMIN' },
    );
    const matched = approvalToday.find((t) => t.id === 'task-auto-suspended-today');
    expect(matched).toBeDefined();
    expect(matched?.status).toBe('SUSPENDED');
  });
});
