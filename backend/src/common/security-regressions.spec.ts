import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DatabaseModule } from '../database/database.module';
import { DatabaseService } from '../database/database.service';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { InventoryModule } from '../modules/inventory/inventory.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { OrdersService } from '../modules/orders/orders.service';
import { AuthService } from '../modules/auth/auth.service';
import { UsersService } from '../modules/users/users.service';
import { TourPlansService } from '../modules/tour-plans/tour-plans.service';
import { TasksService } from '../modules/tasks/tasks.service';
import { AttendanceService } from '../modules/attendance/attendance.service';
import { SyncService } from '../modules/sync/sync.module';
import { NotificationsService } from '../modules/notifications/notifications.module';
import { NotFoundException } from '@nestjs/common';
import { AppController } from '../app.controller';
import { getIstDateString } from '../modules/attendance/attendance.utils';

describe('Security & Business-Logic Regression Suite', () => {
  let db: DatabaseService;
  let authService: AuthService;
  let usersService: UsersService;
  let tourPlansService: TourPlansService;
  let ordersService: OrdersService;
  let tasksService: TasksService;
  let attendanceService: AttendanceService;
  let syncService: SyncService;
  let notificationsService: NotificationsService;
  let appController: AppController;
  let testPassHash: string;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        JwtModule.register({
          secret: 'test-jwt-secret-key-at-least-32-chars',
          signOptions: { expiresIn: '7d' },
        }),
        NotificationsModule,
        InventoryModule,
        OrdersModule,
      ],
      providers: [
        AuthService,
        UsersService,
        TourPlansService,
        TasksService,
        AttendanceService,
        SyncService,
        AppController,
      ],
    }).compile();

    db = module.get<DatabaseService>(DatabaseService);
    authService = module.get<AuthService>(AuthService);
    usersService = module.get<UsersService>(UsersService);
    tourPlansService = module.get<TourPlansService>(TourPlansService);
    ordersService = module.get<OrdersService>(OrdersService);
    tasksService = module.get<TasksService>(TasksService);
    attendanceService = module.get<AttendanceService>(AttendanceService);
    syncService = module.get<SyncService>(SyncService);
    notificationsService = module.get<NotificationsService>(NotificationsService);
    appController = module.get<AppController>(AppController);

    jest.spyOn(db, 'persistToDisk').mockImplementation(() => {});
    jest.spyOn(db.supabase, 'getClient').mockReturnValue(null as any);

    testPassHash = await bcrypt.hash('CorrectPass#123', 10);

    db.headquarters = [
      {
        id: 'HQ-KOT-001',
        hq_id: 'HQ-KOT-001',
        name: 'Kotma',
        code: 'KOT',
        hq_code: 'KOT',
        state: 'MP',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      } as any,
    ];

    db.users = [
      {
        id: 'usr-super-01',
        name: 'Owner',
        email: 'owner@ahtri.com',
        phone: '9000000000',
        password_hash: testPassHash,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr-admin-01',
        name: 'Admin User',
        email: 'admin@ahtri.com',
        phone: '9000000001',
        password_hash: testPassHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr-mgr-01',
        name: 'Manager User',
        email: 'mgr@ahtri.com',
        phone: '9000000002',
        password_hash: testPassHash,
        role: 'MANAGER',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr-mr-01',
        name: 'Amar Dwivedi',
        email: 'amar.dwivedi@ahtri.com',
        phone: '9876543212',
        password_hash: testPassHash,
        role: 'MR',
        hq_id: 'HQ-KOT-001',
        hq_code: 'KOT',
        hq_name: 'Kotma',
        area_id: 'area-ktm-1',
        status: 'ACTIVE',
        logged_out: false,
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr-mr-02',
        name: 'Aman Rathore',
        email: 'aman.rathore@ahtri.com',
        phone: '9876543213',
        password_hash: testPassHash,
        role: 'MR',
        hq_id: 'HQ-SHD-001',
        hq_code: 'SHD',
        hq_name: 'Shahdol',
        area_id: 'area-shd-1',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      },
    ] as any[];

    db.medicines = [
      {
        id: 'med-test-01',
        name: 'AHTRI-S',
        code: 'AHS01',
        unit: 'Strip',
        pts_rate: 120.5,
        mrp: 150,
        base_price: 120.5,
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      } as any,
    ];

    db.doctors = [
      {
        id: 'doc-shd-01',
        name: 'Dr. Shahdol',
        clinic: 'Shahdol Clinic',
        address: 'Shahdol',
        latitude: 23.3,
        longitude: 81.35,
        area_id: 'area-shd-1',
        assigned_mr_id: 'usr-mr-02',
        created_by: 'usr-admin-01',
        created_at: new Date().toISOString(),
      } as any,
    ];
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects unauthenticated or wrong-password device OTP requests and keeps logged_out unchanged', async () => {
    const mr = db.users.find((u) => u.id === 'usr-mr-01')!;
    mr.logged_out = false;

    await expect(
      authService.requestDeviceOtpForEmployee('9876543212', 'dev-new-device-01', 'Pixel 8', 'WrongPass'),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      authService.requestDeviceOtpForEmployee('9876543212', 'dev-unknown', 'Pixel 8', 'CorrectPass#123'),
    ).rejects.toThrow(BadRequestException);

    expect(mr.logged_out).toBe(false);
  });

  it('enforces single-use approved device OTP claims and device binding', async () => {
    const req = await authService.requestDeviceOtpForEmployee(
      '9876543212',
      'dev-bound-test-01',
      'Samsung A54',
      'CorrectPass#123',
    );
    await authService.approveDeviceByOwner(req.request_id, 'usr-admin-01');

    // Wrong device cannot claim
    await expect(
      authService.claimApprovedDeviceAuth(req.request_id, 'dev-attacker-02'),
    ).rejects.toThrow(ForbiddenException);

    // Matching device succeeds once
    const claimed = await authService.claimApprovedDeviceAuth(req.request_id, 'dev-bound-test-01');
    expect(claimed.access_token).toBeTruthy();

    // Replay with the same requestId is rejected
    await expect(
      authService.claimApprovedDeviceAuth(req.request_id, 'dev-bound-test-01'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('enforces bound device check during SMS verifyOtp when user already has a bound device', async () => {
    const mr = db.users.find((u) => u.id === 'usr-mr-01')!;
    (mr as any).device_id = 'dev-real-hw-111';
    db.otpStore.set(mr.phone, { otp: '654321', expiresAt: new Date(Date.now() + 60000) });

    await expect(
      authService.verifyOtp({
        phone: mr.phone,
        otp: '654321',
        device_id: 'dev-spoofed-222',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks privilege escalation and unverified self-password changes in UsersService', async () => {
    const admin = db.users.find((u) => u.id === 'usr-admin-01')!;
    const superAdmin = db.users.find((u) => u.id === 'usr-super-01')!;
    const managerUser = { id: 'usr-mgr-01', role: 'MANAGER' };
    const mrUser = db.users.find((u) => u.id === 'usr-mr-01')!;

    // Manager cannot update, delete, or deactivate Admin
    await expect(
      usersService.updateUser(admin.id, { name: 'Hacked' }, managerUser),
    ).rejects.toThrow(ForbiddenException);
    await expect(usersService.deleteUser(admin.id, managerUser)).rejects.toThrow(ForbiddenException);
    await expect(usersService.deactivateUser(admin.id, managerUser)).rejects.toThrow(ForbiddenException);

    // Admin cannot delete, deactivate, or promote to SUPER_ADMIN
    await expect(
      usersService.updateUser(mrUser.id, { role: 'SUPER_ADMIN' } as any, { id: admin.id, role: 'ADMIN' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      usersService.deleteUser(superAdmin.id, { id: admin.id, role: 'ADMIN' }),
    ).rejects.toThrow(ForbiddenException);

    // Self password change without matching current_password is rejected
    await expect(
      usersService.updateUser(mrUser.id, { password: 'NewPassword#99' }, { id: mrUser.id, role: 'MR' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      usersService.updateUser(
        mrUser.id,
        { current_password: 'WrongPassword', password: 'NewPassword#99' },
        { id: mrUser.id, role: 'MR' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents overwriting approved monthly tour plans and blocks cross-MR getTourPlanById', async () => {
    const mr = db.users.find((u) => u.id === 'usr-mr-01')!;
    const month = '2026-12';
    db.monthlyTourPlans.push({
      id: 'tp-locked-1',
      mr_id: mr.id,
      mr_name: mr.name,
      hq_id: 'HQ-KOT-001',
      hq_name: 'Kotma',
      month,
      status: 'APPROVED',
      entries: [],
      submitted_at: new Date().toISOString(),
    } as any);

    await expect(
      tourPlansService.submitMonthlyTourPlan(mr.id, {
        month,
        entries: [
          {
            date: '2026-12-20',
            hq_id: 'HQ-KOT-001',
            hq_name: 'Kotma',
            planned_area: 'Kotma Central',
            work_type: 'FIELD WORK',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      tourPlansService.getTourPlanById('tp-locked-1', { id: 'usr-mr-02', role: 'MR' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents client price tampering in OrdersService and restricts MR auto-stock deduction', async () => {
    const med = db.medicines[0];
    const task: any = {
      id: 'task-order-sec-1',
      title: 'Order Security Test',
      assigned_mr_id: 'usr-mr-01',
      location_name: 'Clinic A',
      hq_id: 'HQ-KOT-001',
    };

    // Tampered unit_price on catalog item must be rejected
    await expect(
      ordersService.createFromTask(
        task,
        [
          {
            product_id: med.id,
            product_name: med.name,
            quantity: 2,
            unit_price: 0.01,
          },
        ],
        'usr-mr-01',
      ),
    ).rejects.toThrow(BadRequestException);

    // Valid item resolves authoritative PTS price from catalog
    const order = await ordersService.createFromTask(
      task,
      [
        {
          product_id: med.id,
          product_name: med.name,
          quantity: 2,
        },
      ],
      'usr-mr-01',
    );
    expect(order).toBeTruthy();
    const expectedPts = Number(med.pts_rate || med.base_price || 0);
    expect(order!.items[0].unit_price).toBe(expectedPts);
    expect(order!.total_amount).toBeCloseTo(expectedPts * 2, 2);

    const updatedByMr = await ordersService.updateDeliveryStatus(
      order!.id,
      { delivery_status: 'DELIVERED' },
      { id: 'usr-mr-01', role: 'MR' },
    );
    expect(updatedByMr.delivery_status).toBe('DELIVERED');
    expect(updatedByMr.hq_accepted).toBe(false);
  });

  it('blocks mock location or gallery source even when today attendance record already exists', async () => {
    const todayIst = getIstDateString();
    db.attendance.push({
      id: 'att-repeat-1',
      user_id: 'usr-mr-01',
      date: todayIst,
      check_in_at: new Date().toISOString(),
      check_in_lat: 23.2,
      check_in_lng: 81.9,
      status: 'PRESENT',
    });

    await expect(
      attendanceService.checkIn('usr-mr-01', {
        latitude: 23.2,
        longitude: 81.9,
        gps_accuracy_m: 15,
        is_mocked: true,
        photo_source: 'CAMERA',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      attendanceService.checkIn('usr-mr-01', {
        latitude: 23.2,
        longitude: 81.9,
        gps_accuracy_m: 15,
        is_mocked: false,
        photo_source: 'GALLERY',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('scopes TasksService and SyncService pull/push properly and rejects untrusted APK URLs', async () => {
    db.tasks.push({
      id: 'task-private-mr2',
      title: 'Private Task',
      assigned_mr_id: 'usr-mr-02',
      date: '2026-12-17',
      status: 'ASSIGNED',
      latitude: 23.3,
      longitude: 81.35,
      created_at: new Date().toISOString(),
    } as any);

    await expect(
      tasksService.getTaskById('task-private-mr2', { id: 'usr-mr-01', role: 'MR' }),
    ).rejects.toThrow(ForbiddenException);

    // SyncService pullData with unset area_id/hq_id must NOT leak other MRs' or HQs' doctors
    db.users.push({
      id: 'usr-mr-isolated',
      name: 'Isolated MR',
      email: 'isolated@ahtri.com',
      phone: '9111111111',
      role: 'MR',
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
    } as any);
    const pulled = await syncService.pullData('usr-mr-isolated');
    expect(pulled.doctors.length).toBe(0);

    // SyncService pushDrafts persists DCR drafts and validates photo payload
    const pushed = await syncService.pushDrafts('usr-mr-01', {
      dcr_drafts: [
        {
          id: 'dcr-offline-1',
          date: '2026-12-17',
          mr_id: 'spoofed-other-user',
          status: 'APPROVED',
        },
      ],
    });
    expect(pushed.synced_ids.dcrs).toContain('dcr-offline-1');
    const savedDcr = db.dcrList.find((d) => d.id === 'dcr-offline-1');
    expect(savedDcr?.mr_id).toBe('usr-mr-01');
    expect(savedDcr?.status).toBe('DRAFT');

    // AppController rejects untrusted APK download origins
    expect(() =>
      appController.updateAppVersion({
        downloadUrl: 'http://evil.example.com/payload.apk',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      appController.updateAppVersion({
        downloadUrl: 'https://attacker.com/app-release.apk',
      }),
    ).toThrow(BadRequestException);
  });

  it('supports refreshToken/refresh_token DTOs and invalidates refresh tokens on logout and resetDeviceBinding', async () => {
    const loginRes: any = await authService.login({
      identifier: '9876543212',
      password: 'CorrectPass#123',
      device_id: 'dev-bound-rt-1',
      device_model: 'Pixel 7',
    } as any);
    expect(loginRes.refresh_token).toBeTruthy();

    // Accepts snake_case refresh_token as well as camelCase refreshToken
    const refreshed = await authService.refresh({ refresh_token: loginRes.refresh_token } as any);
    expect(refreshed.access_token).toBeTruthy();
    expect(refreshed.refresh_token).toBeTruthy();

    // After resetDeviceBinding, existing refresh token is revoked and blocked
    await authService.resetDeviceBinding('usr-mr-01');
    await expect(
      authService.refresh({ refreshToken: refreshed.refresh_token }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('allows IN_PROGRESS task completion with photo proof up to 200m GPS accuracy and resets rejected TP timestamp', async () => {
    const todayNow = new Date();
    const todayLocal = `${todayNow.getFullYear()}-${String(todayNow.getMonth() + 1).padStart(2, '0')}-${String(todayNow.getDate()).padStart(2, '0')}`;
    db.tasks.push({
      id: 'task-photo-fallback-1',
      title: 'Photo Proof Visit',
      assigned_mr_id: 'usr-mr-01',
      date: todayLocal,
      status: 'IN_PROGRESS',
      started_at: new Date().toISOString(),
      latitude: 23.2015,
      longitude: 81.9682,
      geofence_radius_m: 50,
      created_at: new Date().toISOString(),
    } as any);

    const tinyPngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const completed = await tasksService.completeTask('task-photo-fallback-1', 'usr-mr-01', {
      latitude: 23.25, // away from clinic after leaving site
      longitude: 82.0,
      gps_accuracy_m: 180,
      visit_photo: tinyPngBase64,
      outcome: 'Visited clinic and discussed products',
    } as any);
    expect(completed.task.status).toBe('COMPLETED');

    // Rejected Tour Plan resubmission >24h later must reset submitted_at
    const staleDate = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    db.monthlyTourPlans.push({
      id: 'tp-rejected-resubmit-1',
      mr_id: 'usr-mr-01',
      mr_name: 'Amar Dwivedi',
      hq_id: 'HQ-KOT-001',
      hq_name: 'Kotma',
      month: '2026-11',
      status: 'REJECTED',
      entries: [],
      submitted_at: staleDate,
    } as any);

    const resubmitted = await tourPlansService.submitMonthlyTourPlan('usr-mr-01', {
      month: '2026-11',
      entries: [
        {
          date: '2026-11-28',
          hq_id: 'HQ-KOT-001',
          hq_name: 'Kotma',
          planned_area: 'Kotma Central',
          work_type: 'FIELD WORK',
        },
      ],
    });
    expect(resubmitted.status).toBe('SUBMITTED');
    expect(new Date(resubmitted.submitted_at!).getTime()).toBeGreaterThan(new Date(staleDate).getTime());
  });

  it('deduplicates FCM tokens across account switches, clears on logout, and stops fallback MR misrouting', async () => {
    // Reject placeholder non-FCM tokens
    const ignored = await notificationsService.registerDevice('usr-mr-01', 'DEVICE_usr-mr-01_android');
    expect(ignored.registered).toBe(false);
    expect(db.fcmTokens.has('usr-mr-01')).toBe(false);

    // User B registers a native FCM token, then User C logs in on the same phone and registers same token
    await notificationsService.registerDevice('usr-mr-01', 'native-fcm-token-abc123');
    expect(db.fcmTokens.get('usr-mr-01')).toBe('native-fcm-token-abc123');
    await notificationsService.registerDevice('usr-mr-02', 'native-fcm-token-abc123');
    expect(db.fcmTokens.has('usr-mr-01')).toBe(false);
    expect(db.fcmTokens.get('usr-mr-02')).toBe('native-fcm-token-abc123');

    // Logout removes user C's token
    await authService.logout(undefined, 'usr-mr-02');
    expect(db.fcmTokens.has('usr-mr-02')).toBe(false);

    // Invalid assigned_mr_id in createTask must throw NotFoundException instead of notifying an unrelated MR
    await expect(
      tasksService.createTask(
        {
          title: 'Misrouted Task',
          assigned_mr_id: 'usr-nonexistent-999',
          date: '2026-12-18',
          time: '10:00:00',
          latitude: 23.2,
          longitude: 81.9,
        } as any,
        'usr-admin-01',
      ),
    ).rejects.toThrow(NotFoundException);

    // Task reassignment via updateTask sends notification to the newly assigned MR
    const notifSpy = jest.spyOn(notificationsService, 'sendPushNotification');
    db.tasks.push({
      id: 'task-reassign-1',
      title: 'Reassign Test',
      assigned_mr_id: 'usr-mr-01',
      date: '2026-12-18',
      status: 'ASSIGNED',
      latitude: 23.2,
      longitude: 81.9,
      created_at: new Date().toISOString(),
    } as any);
    await tasksService.updateTask('task-reassign-1', { assigned_mr_id: 'usr-mr-02' });
    expect(notifSpy).toHaveBeenCalledWith(
      'usr-mr-02',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ taskId: 'task-reassign-1', type: 'TASK_ASSIGNED' }),
    );
  });
});
