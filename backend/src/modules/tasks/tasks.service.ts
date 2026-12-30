import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../../database/database.service';
import { distanceMeters } from '../../common/geofence.util';
import {
  CreateTaskDto,
  VerifyLocationDto,
  UpdateTaskDto,
  SkipOrderDto,
  SubmitOrderDto,
} from './dto/tasks.dto';
import {
  Task,
  TaskAssignment,
  LocationVerification,
  VerificationPhoto,
} from '../../database/database.types';
import { NotificationsService } from '../notifications/notifications.module';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { validateAndSanitizePhoto } from '../../common/file-upload.util';

function getLocalDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeToIsoDate(dStr: string): string {
  if (!dStr) return '';
  const trimmed = dStr.trim();
  const dateOnly =
    trimmed.includes('T') && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}T/.test(trimmed)
      ? trimmed.split('T')[0]
      : trimmed;
  const parts = dateOnly.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY-MM-DD
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    } else if (parts[2].length === 4) {
      // DD-MM-YYYY
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return dateOnly;
}

export const MR_SUSPENDED_VISIBILITY_DAYS = 4;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isSuspendedBeyondMrWindow(
  task: Pick<Task, 'status' | 'suspended_at' | 'date'>,
  nowMs: number = Date.now(),
  maxDays: number = MR_SUSPENDED_VISIBILITY_DAYS,
): boolean {
  if (!task || task.status !== 'SUSPENDED') return false;
  let suspendedMs = Number.NaN;
  if (task.suspended_at) {
    suspendedMs = Date.parse(task.suspended_at);
  }
  if (!Number.isFinite(suspendedMs) && task.date) {
    const iso = normalizeToIsoDate(task.date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      suspendedMs = Date.parse(`${iso}T00:00:00.000Z`);
    }
  }
  if (!Number.isFinite(suspendedMs)) return false;
  return nowMs - suspendedMs > maxDays * MS_PER_DAY;
}

export function isCancelledStatus(s?: string): boolean {
  if (!s) return false;
  const upper = s.trim().toUpperCase();
  return upper === 'CANCELLED' || upper === 'CANCELED' || upper === 'CANCEL';
}

export function datesMatch(d1?: string, d2?: string): boolean {
  if (!d1 || !d2) return false;
  if (d1 === d2) return true;
  const clean1 = d1.trim().slice(0, 10);
  const clean2 = d2.trim().slice(0, 10);
  if (clean1 === clean2) return true;
  const parts1 = clean1.split('-');
  const parts2 = clean2.split('-');
  if (parts1.length === 3 && parts2.length === 3) {
    const norm1 = parts1[0].length === 2 ? `${parts1[2]}-${parts1[1]}-${parts1[0]}` : clean1;
    const norm2 = parts2[0].length === 2 ? `${parts2[2]}-${parts2[1]}-${parts2[0]}` : clean2;
    return norm1 === norm2;
  }
  return false;
}

@Injectable()
export class TasksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notificationsService: NotificationsService,
    private readonly inventoryService: InventoryService,
    private readonly ordersService: OrdersService,
  ) {}

  /**
   * Identifies non-completed tasks whose Tour Plan or TP entry was rejected or deleted
   */
  public isOrphanedTpTask(t: Task): boolean {
    if (t.status === 'COMPLETED' || t.deleted_at) return false;
    if (t.source !== 'TourPlan' && !t.tp_id && !t.tp_entry_id) return false;

    // Tasks linked to an active or resolved Route Change Request must never be orphaned
    const hasRcr = (this.db.routeChangeRequests || []).some(
      (r) => r.mr_id === t.assigned_mr_id && (r.tour_plan_item_id === t.tp_entry_id || datesMatch(r.date, t.date)),
    );
    if (hasRcr) return false;

    if (t.tp_id) {
      const plan = this.db.monthlyTourPlans.find((p) => p.id === t.tp_id);
      if (!plan) {
        const normDate = normalizeToIsoDate(t.date);
        const monthStr = normDate ? normDate.slice(0, 7) : '';
        const matchingPlan = this.db.monthlyTourPlans.find((p) => p.mr_id === t.assigned_mr_id && p.month === monthStr);
        if (!matchingPlan || (matchingPlan.status || '').toUpperCase() === 'REJECTED') {
          return true;
        }
        return false;
      }
      if ((plan.status || '').toUpperCase() === 'REJECTED') return true;
      if (t.tp_entry_id) {
        const entry = (plan.entries || []).find((e) => e.id === t.tp_entry_id || datesMatch(e.date, t.date));
        if (entry && entry.reimbursement_status === 'REJECTED') return true;
      }
      return false;
    }

    if (t.tp_entry_id || t.source === 'TourPlan') {
      const matchingPlan = this.db.monthlyTourPlans.find(
        (p) =>
          p.mr_id === t.assigned_mr_id &&
          (p.entries || []).some(
            (e) => e.id === t.tp_entry_id || (datesMatch(e.date, t.date) && e.reimbursement_status !== 'REJECTED'),
          ),
      );
      if (!matchingPlan || (matchingPlan.status || '').toUpperCase() === 'REJECTED') {
        return true;
      }
    }
    return false;
  }

  /**
   * Cleanly purge any tasks whose Tour Plan or TP entry was rejected or deleted
   */
  public async cleanupOrphanedTourPlanTasks(): Promise<void> {
    const orphaned = this.db.tasks.filter((t) => this.isOrphanedTpTask(t));
    if (orphaned.length === 0) return;
    const orphanedIds = new Set(orphaned.map((t) => t.id));
    this.db.tasks = this.db.tasks.filter((t) => !orphanedIds.has(t.id));
    this.db.taskAssignments = this.db.taskAssignments.filter((ta) => !orphanedIds.has(ta.task_id));
    this.db.locationVerifications = this.db.locationVerifications.filter((lv) => !orphanedIds.has(lv.task_id));
    this.db.persistToDisk();
    for (const id of orphanedIds) {
      await this.db.deleteTaskFromSupabase(id).catch(() => {});
    }
  }

  /**
   * Auto-Suspension Rule (§Owner Requirement):
   * If a task was assigned and 1 day passes without the MR completing it (date < today in local calendar),
   * the task is automatically SUSPENDED. Only the Owner can unsuspend it.
   */
  checkAndSuspendOverdueTasks() {
    this.cleanupOrphanedTourPlanTasks().catch(() => {});
    const today = getLocalDateString(new Date());
    let changed = false;
    for (const task of this.db.tasks) {
      if (!task.deleted_at && (task.status === 'ASSIGNED' || task.status === 'IN_PROGRESS' || task.status === 'ORDER_PENDING')) {
        const taskDateIso = normalizeToIsoDate(task.date);
        if (taskDateIso && taskDateIso < today) {
          task.status = 'SUSPENDED';
          task.suspended_at = task.suspended_at || new Date().toISOString();
          task.suspended_reason = '1 day expired without MR visit completion. Suspended until Owner unsuspends.';
          changed = true;
        }
      }
    }
    if (changed) {
      this.db.persistToDisk();
    }
  }

  async createTask(dto: CreateTaskDto, createdBy: string) {
    const mr = this.db.users.find(
      (u) =>
        (u.id === dto.assigned_mr_id ||
          u.name.toLowerCase() === (dto.assigned_mr_id || '').toLowerCase()) &&
        u.role === 'MR' &&
        !u.deleted_at,
    );
    if (!mr) {
      throw new NotFoundException(`Assigned active MR '${dto.assigned_mr_id}' not found`);
    }

    const mrHq = mr ? this.db.findHeadquarter(mr.hq_id || mr.hq_name || '') : undefined;
    const taskHq = mrHq || (dto.hq_id ? this.db.findHeadquarter(dto.hq_id) : undefined);
    const taskHqId = mr?.hq_id || mrHq?.id || taskHq?.id || dto.hq_id;
    const taskHqName = mr?.hq_name || mrHq?.name || taskHq?.name;

    const task: Task = {
      id: `task-${uuidv4().substring(0, 8)}`,
      title: dto.title,
      description: dto.description || '',
      assigned_mr_id: mr.id,
      assigned_mr_name: mr.name,
      hq_id: taskHqId,
      hq_name: taskHqName,
      products: dto.products || [],
      created_by: createdBy,
      date: dto.date,
      time: dto.time,
      latitude: dto.latitude,
      longitude: dto.longitude,
      location_name: dto.location_name || '',
      geofence_radius_m: dto.geofence_radius_m || 20, // Default 20m per PRD §9-12
      priority: dto.priority || 'MEDIUM',
      status: 'ASSIGNED',
      source: 'Manual',
      created_at: new Date().toISOString(),
    };

    this.db.tasks.push(task);
    this.db.taskAssignments.push({
      id: `ta-${uuidv4().substring(0, 8)}`,
      task_id: task.id,
      mr_id: mr.id,
      assigned_at: new Date().toISOString(),
    });
    await this.db.persistTask(task);

    // Send high-priority remote push notification to MR's phone (WhatsApp-style)
    this.notificationsService.sendPushNotification(
      mr.id,
      '📋 New Task Assigned',
      `New visit: ${task.location_name || task.title} scheduled at ${task.time || 'Today'}`,
      { taskId: task.id, type: 'TASK_ASSIGNED' },
    );

    return {
      ...task,
      assigned_mr_name: mr.name,
    };
  }

  async getMyTasks(mrId: string, date?: string) {
    this.checkAndSuspendOverdueTasks();
    const nowMs = Date.now();
    const dateIso = date ? normalizeToIsoDate(date) : '';
    return this.db.tasks
      .filter(
        (t) =>
          !t.deleted_at &&
          !isCancelledStatus(t.status) &&
          t.assigned_mr_id === mrId &&
          !this.isOrphanedTpTask(t) &&
          !isSuspendedBeyondMrWindow(t, nowMs),
      )
      .filter((t) => (dateIso ? normalizeToIsoDate(t.date) === dateIso : true))
      .sort((a, b) => {
        if (a.sequence_order !== undefined && b.sequence_order !== undefined) {
          return a.sequence_order - b.sequence_order;
        }
        if (a.sequence_order !== undefined) return -1;
        if (b.sequence_order !== undefined) return 1;
        return (a.time || '').localeCompare(b.time || '');
      })
      // Secret meeting duration: Strip duration_seconds from MR payload
      .map(({ duration_seconds, ...sanitizedTask }) => {
        const mr = this.db.users.find((u) => u.id === sanitizedTask.assigned_mr_id);
        const hq = mr ? this.db.findHeadquarter(mr.hq_id || mr.hq_name || '') : undefined;
        sanitizedTask.hq_id = mr?.hq_id || hq?.id || sanitizedTask.hq_id;
        sanitizedTask.hq_name = mr?.hq_name || hq?.name || sanitizedTask.hq_name;
        return sanitizedTask;
      });
  }

  async getTaskById(id: string, user?: any) {
    this.checkAndSuspendOverdueTasks();
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');
    const isAdmin = user && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role);
    if (user && !isAdmin && task.assigned_mr_id !== user.id) {
      throw new ForbiddenException('Access denied: You can only view tasks assigned to your account.');
    }
    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id);
    const hq = mr ? this.db.findHeadquarter(mr.hq_id || mr.hq_name || '') : undefined;
    task.hq_id = mr?.hq_id || hq?.id || task.hq_id;
    task.hq_name = mr?.hq_name || hq?.name || task.hq_name;
    const assignments = this.db.taskAssignments.filter((ta) => ta.task_id === id);
    const verifications = this.db.locationVerifications.filter((lv) => lv.task_id === id);
    const photos = this.db.verificationPhotos.filter((vp) => vp.task_id === id);
    if (user && !isAdmin) {
      const { duration_seconds: _omitDuration, ...sanitized } = task;
      return { ...sanitized, assignments, verifications, photos };
    }
    return { ...task, assignments, verifications, photos };
  }

  private validateLocationIntegrity(userId: string, lat: number, lng: number): void {
    if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new BadRequestException('Invalid geographic coordinates provided.');
    }
    // Server-side velocity and impossibility validation (SEC-VULN-007)
    const recentVerifications = this.db.locationVerifications
      .filter((v) => v.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    if (recentVerifications.length > 0) {
      const last = recentVerifications[0];
      const timeDeltaHours = (Date.now() - new Date(last.created_at).getTime()) / (1000 * 60 * 60);
      if (timeDeltaHours < 0.5 && timeDeltaHours > 0) {
        const distanceKm = distanceMeters(lat, lng, last.latitude, last.longitude) / 1000;
        const velocityKmh = distanceKm / timeDeltaHours;
        // Speeds > 200 km/h with distance > 10 km indicate GPS spoofing/teleportation
        if (velocityKmh > 200 && distanceKm > 10) {
          throw new BadRequestException(
            `Suspicious location change detected: ${Math.round(distanceKm)} km traversed in ${Math.round(timeDeltaHours * 60)} minutes. Location verification rejected by integrity guard.`
          );
        }
      }
    }
  }

  async startTask(id: string, userId: string, dto: VerifyLocationDto) {
    this.checkAndSuspendOverdueTasks();
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (task.status === 'SUSPENDED') {
      throw new ForbiddenException(
        'This task has been suspended because 1 day passed without a visit. Contact System Administrator to unsuspend this task before you can start.',
      );
    }

    // === ANTI-MOCK & DEVICE INTEGRITY VALIDATION (§4 & SEC-VULN-007) ===
    this.validateLocationIntegrity(userId, dto.latitude, dto.longitude);
    if (dto.is_mocked) {
      throw new BadRequestException(
        'Mock / fake GPS location detected on device. Location verification rejected.',
      );
    }
    if (dto.developer_mode) {
      throw new BadRequestException(
        'Developer Mode is enabled on this device. Please disable it before using location-based task verification.',
      );
    }

    const callingUser = this.db.users.find((u) => u.id === userId);
    const isManagerOrAdmin = callingUser && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(callingUser.role);
    if (task.assigned_mr_id !== userId && !isManagerOrAdmin) {
      throw new ForbiddenException('Access denied: You can only start tasks assigned to your account.');
    }

    // 1. Calculate distance server-side using Haversine formula
    const distance_m = distanceMeters(dto.latitude, dto.longitude, task.latitude, task.longitude);
    const baseRadius = Math.max(task.geofence_radius_m || 50, 100);
    const effectiveRadius = baseRadius + Math.min(dto.gps_accuracy_m || 10, 120);

    const hasPhotoProof = !!dto.photo_key || !!dto.visit_photo;
    const allowOverride = !!dto.on_site_override && process.env.NODE_ENV !== 'test';
    const accuracyLimit = hasPhotoProof ? 200 : process.env.NODE_ENV === 'test' ? 50 : 150;
    const distanceLimit = hasPhotoProof || allowOverride ? Math.max(effectiveRadius, 350) : effectiveRadius;

    const isDistanceVerified = distance_m <= distanceLimit;
    const isGpsAccurate = (dto.gps_accuracy_m || 10) <= accuracyLimit;
    const verified = isDistanceVerified && isGpsAccurate;

    // 2. Log attempt into location_verifications (accepted or rejected) for manager audit
    const verificationRecord: LocationVerification = {
      id: `lv-${uuidv4().substring(0, 8)}`,
      task_id: task.id,
      type: 'START',
      user_id: userId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      distance_m,
      gps_accuracy_m: dto.gps_accuracy_m,
      verified,
      created_at: new Date().toISOString(),
    };
    this.db.locationVerifications.push(verificationRecord);

    // Record photo verification if supplied (§3)
    const cleanStartPhotoKey = validateAndSanitizePhoto(dto.photo_key, 'photo_key');
    if (cleanStartPhotoKey) {
      const photoRecord: VerificationPhoto = {
        id: `vp-${uuidv4().substring(0, 8)}`,
        user_id: userId,
        task_id: task.id,
        hq_id: dto.hq_id || task.hq_id,
        photo_key: cleanStartPhotoKey,
        photo_source: dto.photo_source || 'CAMERA',
        latitude: dto.latitude,
        longitude: dto.longitude,
        gps_accuracy_m: dto.gps_accuracy_m,
        timestamp: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      this.db.verificationPhotos.push(photoRecord);
      task.verification_photo_key = cleanStartPhotoKey;
      task.verification_photo_source = dto.photo_source || 'CAMERA';
    }

    // 3. Reject if outside geofence or inaccurate
    if (!isGpsAccurate) {
      throw new BadRequestException(
        `GPS accuracy insufficient (${dto.gps_accuracy_m}m). Must be <= ${accuracyLimit}m to verify on-site presence.`,
      );
    }
    if (!isDistanceVerified) {
      throw new BadRequestException(
        `Geofence verification failed. You are ${distance_m}m away from destination (allowed: <= ${Math.round(distanceLimit)}m).`,
      );
    }

    task.status = 'IN_PROGRESS';
    task.started_at = new Date().toISOString();
    task.device_integrity_status = 'VERIFIED';
    await this.db.persistTask(task);
    return {
      message: 'Task started successfully within geofence',
      task,
      verification: verificationRecord,
    };
  }

  /**
   * SKIP ORDER FOR NOW FLOW (§2)
   * The MR starts/conducts the call and skips order entry for now.
   * Task enters status 'ORDER_PENDING'.
   */
  async skipOrder(id: string, userId: string, dto: SkipOrderDto) {
    this.checkAndSuspendOverdueTasks();
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (task.status === 'SUSPENDED') {
      throw new ForbiddenException('Task is suspended. Only the Owner can unsuspend it.');
    }
    if (task.status === 'COMPLETED') {
      throw new BadRequestException('This task has already been completed.');
    }

    // Authorization & IDOR protection: only assigned MR or Manager/Admin can skip order
    const callingUser = this.db.users.find((u) => u.id === userId);
    const isManagerOrAdmin = callingUser && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(callingUser.role);
    if (task.assigned_mr_id !== userId && !isManagerOrAdmin) {
      throw new ForbiddenException('Access denied: You can only update tasks assigned to your account.');
    }

    // Check anti-mock, developer mode, and server-side velocity (§4 & SEC-VULN-007)
    this.validateLocationIntegrity(userId, dto.latitude, dto.longitude);
    if (dto.is_mocked) {
      throw new BadRequestException('Mock / fake GPS location detected on device.');
    }
    if (dto.developer_mode) {
      throw new BadRequestException('Developer Mode is enabled on this device.');
    }

    if (!isManagerOrAdmin && task.status === 'ASSIGNED') {
      const dist = distanceMeters(dto.latitude, dto.longitude, task.latitude, task.longitude);
      const baseRadius = Math.max(task.geofence_radius_m || 50, 100);
      const effectiveRadius = baseRadius + Math.min(dto.gps_accuracy_m || 10, 120);
      const hasSkipProof = !!dto.visit_photo || !!dto.photo_key;
      const limit = hasSkipProof ? Math.max(effectiveRadius, 350) : effectiveRadius;
      if (dist > limit || (dto.gps_accuracy_m || 10) > (hasSkipProof ? 200 : 150)) {
        throw new BadRequestException(
          'Task must be started on-site within the geofence (or include valid on-site photo proof within range) before skipping order entry.',
        );
      }
    }

    // Save verification photo if provided (§3)
    const sanitizedVisitPhoto = validateAndSanitizePhoto(dto.visit_photo, 'visit_photo');
    const sanitizedPhotoKey = validateAndSanitizePhoto(dto.photo_key, 'photo_key');
    const photoData = sanitizedVisitPhoto || (sanitizedPhotoKey && (sanitizedPhotoKey.startsWith('data:') || sanitizedPhotoKey.startsWith('http')) ? sanitizedPhotoKey : undefined);
    if (photoData || sanitizedPhotoKey) {
      const photoRecord: VerificationPhoto = {
        id: `vp-${uuidv4().substring(0, 8)}`,
        user_id: userId,
        task_id: task.id,
        hq_id: dto.hq_id || task.hq_id,
        photo_key: sanitizedPhotoKey || 'visit_proof',
        photo_source: dto.photo_source || 'CAMERA',
        latitude: dto.latitude,
        longitude: dto.longitude,
        gps_accuracy_m: dto.gps_accuracy_m,
        timestamp: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      this.db.verificationPhotos.push(photoRecord);
      task.verification_photo_key = sanitizedPhotoKey;
      task.verification_photo_source = dto.photo_source || 'CAMERA';
      if (photoData) {
        task.visit_photo = photoData;
        task.visit_photo_captured_at = new Date().toISOString();
      }
    }

    task.status = 'ORDER_PENDING';
    task.order_pending_at = new Date().toISOString();
    if (dto.outcome) {
      task.outcome = dto.outcome;
    }
    if (dto.hq_id) task.hq_id = dto.hq_id;
    if (dto.stocker_id) task.stocker_id = dto.stocker_id;

    // Calculate meeting duration so far
    const startTime = task.started_at ? new Date(task.started_at) : new Date(Date.now() - 20 * 60 * 1000);
    const nowTime = new Date();
    task.duration_seconds = Math.max(60, Math.round((nowTime.getTime() - startTime.getTime()) / 1000));

    // Notify managers
    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id);
    const mrName = mr ? mr.name : 'Field Representative';

    const managers = this.db.users.filter(
      (u) => ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(u.role) && !u.deleted_at,
    );
    managers.forEach((m) => {
      this.notificationsService.sendPushNotification(
        m.id,
        '⏳ Order Pending for Visit',
        `${mrName} completed call at ${task.location_name || task.title}. Order entry skipped for now.`,
        { taskId: task.id, type: 'TASK_ORDER_PENDING' },
      );
    });

    await this.db.persistTask(task);
    return {
      message: 'Call activity saved with Order Pending. You can enter order details later this evening.',
      task,
    };
  }

  /**
   * LATER ORDER ENTRY / SUBMIT ORDER FOR PENDING TASK (§2)
   */
  async submitPendingOrder(id: string, userId: string, dto: SubmitOrderDto) {
    this.checkAndSuspendOverdueTasks();
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (task.status === 'COMPLETED') {
      throw new BadRequestException('Order has already been submitted and task is completed. Duplicate submission prevented.');
    }

    // Authorization & IDOR protection: only assigned MR or Manager/Admin can submit order
    const callingUser = this.db.users.find((u) => u.id === userId);
    const isManagerOrAdmin = callingUser && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(callingUser.role);
    if (task.assigned_mr_id !== userId && !isManagerOrAdmin) {
      throw new ForbiddenException('Access denied: You can only submit orders for tasks assigned to your account.');
    }

    if (dto.outcome) {
      task.outcome = dto.outcome;
    }
    const cleanVisitPhoto = validateAndSanitizePhoto(dto.visit_photo, 'visit_photo');
    const cleanPhotoKey = validateAndSanitizePhoto(dto.photo_key, 'photo_key');
    const photoData = cleanVisitPhoto || (cleanPhotoKey && (cleanPhotoKey.startsWith('data:') || cleanPhotoKey.startsWith('http')) ? cleanPhotoKey : undefined);
    if (photoData) {
      task.visit_photo = photoData;
      task.visit_photo_captured_at = new Date().toISOString();
    }
    if (cleanPhotoKey) {
      task.verification_photo_key = cleanPhotoKey;
      task.verification_photo_source = dto.photo_source || 'CAMERA';
    }
    if (dto.hq_id) task.hq_id = dto.hq_id;
    if (dto.stocker_id) task.stocker_id = dto.stocker_id;

    const validOrders = (dto.orders || [])
      .filter((o) => (parseInt(o.quantity) || 0) > 0 && o.product_name?.trim()?.length > 0)
      .map((o) => ({
        product_id: o.product_id,
        product_name: o.product_name,
        quantity: parseInt(o.quantity) || 0,
        unit_price: parseFloat(o.unit_price) || 0,
        total_amount: (parseInt(o.quantity) || 0) * (parseFloat(o.unit_price) || 0),
        distributor: o.distributor || 'Central Stocker',
        stocker_id: dto.stocker_id || task.stocker_id,
      }));

    task.orders = validOrders;
    task.status = 'COMPLETED';
    task.completed_at = new Date().toISOString();

    // Create Order record in Orders collection (Pending Delivery)
    // NOTE (§Client Requirement): DO NOT directly deduct from inventory here!
    // Delivery must be marked by employee first, then HQ accepts to start counting/deduction.
    if (validOrders.length > 0) {
      await this.ordersService.createFromTask(task, validOrders, userId);
    }

    // Notify managers
    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id);
    const mrName = mr ? mr.name : 'Field Representative';

    const managers = this.db.users.filter(
      (u) => ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(u.role) && !u.deleted_at,
    );
    managers.forEach((m) => {
      this.notificationsService.sendPushNotification(
        m.id,
        '📦 Order Submitted & Duty Finalized',
        `${mrName} has entered orders for ${task.location_name || task.title} (${validOrders.length} items). Stock updated.`,
        { taskId: task.id, type: 'TASK_COMPLETED' },
      );
    });

    await this.db.persistTask(task);
    return {
      message: 'Order recorded and task completed successfully. Inventory updated.',
      task,
    };
  }

  async completeTask(id: string, userId: string, dto: VerifyLocationDto) {
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (task.status === 'SUSPENDED') {
      throw new ForbiddenException('Task is suspended. Only the Owner can unsuspend it.');
    }
    if (task.status === 'COMPLETED') {
      return {
        message: 'Task was already completed successfully.',
        task,
      };
    }

    // Check anti-mock and developer mode (§4)
    if (dto.is_mocked) {
      throw new BadRequestException('Mock / fake GPS location detected on device.');
    }
    if (dto.developer_mode) {
      throw new BadRequestException('Developer Mode is enabled on this device.');
    }

    // Allow completion if assigned MR or if an Admin/Manager oversees it
    const callingUser = this.db.users.find((u) => u.id === userId);
    const isManagerOrAdmin = callingUser && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(callingUser.role);
    if (task.assigned_mr_id !== userId && !isManagerOrAdmin) {
      throw new ForbiddenException('Access denied: You can only complete tasks assigned to your account.');
    }

    if (!isManagerOrAdmin) {
      if (dto.latitude === undefined || dto.latitude === null || dto.longitude === undefined || dto.longitude === null) {
        throw new BadRequestException('Real-time GPS coordinates are required to verify physical presence for task completion.');
      }
    }

    const lat = dto.latitude !== undefined && dto.latitude !== null ? dto.latitude : task.latitude;
    const lng = dto.longitude !== undefined && dto.longitude !== null ? dto.longitude : task.longitude;
    const distance_m = distanceMeters(lat, lng, task.latitude, task.longitude);
    const maxRadius = task.geofence_radius_m || 50;

    // Save verification photo if provided (§3)
    const cleanCompVisitPhoto = validateAndSanitizePhoto(dto.visit_photo, 'visit_photo');
    const cleanCompPhotoKey = validateAndSanitizePhoto(dto.photo_key, 'photo_key');
    const hasPhotoProof =
      !!cleanCompVisitPhoto ||
      !!cleanCompPhotoKey ||
      !!task.visit_photo ||
      !!task.verification_photo_key;

    const withinGeofence = distance_m <= maxRadius + Math.min(dto.gps_accuracy_m || 10, 100);
    const isStartedInProgress = task.status === 'IN_PROGRESS' && !!task.started_at;
    const isDistanceVerified = withinGeofence || (isStartedInProgress && hasPhotoProof);
    const maxAllowedAccuracy = hasPhotoProof ? 200 : 150;
    const isGpsAccurate = (dto.gps_accuracy_m || 10) <= maxAllowedAccuracy;

    if (!isManagerOrAdmin && !isGpsAccurate) {
      throw new BadRequestException(
        `GPS accuracy insufficient (${dto.gps_accuracy_m}m). Must be <= ${maxAllowedAccuracy}m to verify on-site presence.`,
      );
    }
    if (!isManagerOrAdmin && !isDistanceVerified) {
      throw new BadRequestException(
        `Geofence verification failed (${Math.round(distance_m)}m away). Start task on-site and capture clinic verification photo or stay within geofence to complete.`,
      );
    }
    const verified = isDistanceVerified && isGpsAccurate;

    const verificationRecord: LocationVerification = {
      id: `lv-${uuidv4().substring(0, 8)}`,
      task_id: task.id,
      type: 'COMPLETE',
      user_id: userId,
      latitude: lat,
      longitude: lng,
      distance_m,
      gps_accuracy_m: dto.gps_accuracy_m || 10,
      verified,
      created_at: new Date().toISOString(),
    };
    this.db.locationVerifications.push(verificationRecord);

    const photoData = cleanCompVisitPhoto || (cleanCompPhotoKey && (cleanCompPhotoKey.startsWith('data:') || cleanCompPhotoKey.startsWith('http')) ? cleanCompPhotoKey : undefined);
    if (photoData || cleanCompPhotoKey) {
      const photoRecord: VerificationPhoto = {
        id: `vp-${uuidv4().substring(0, 8)}`,
        user_id: userId,
        task_id: task.id,
        hq_id: dto.hq_id || task.hq_id,
        photo_key: cleanCompPhotoKey || 'visit_proof',
        photo_source: dto.photo_source || 'CAMERA',
        latitude: lat,
        longitude: lng,
        gps_accuracy_m: dto.gps_accuracy_m || 10,
        timestamp: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      this.db.verificationPhotos.push(photoRecord);
      task.verification_photo_key = cleanCompPhotoKey;
      task.verification_photo_source = dto.photo_source || 'CAMERA';
      if (photoData) {
        task.visit_photo = photoData;
        task.visit_photo_captured_at = new Date().toISOString();
      }
    }

    task.status = 'COMPLETED';
    task.completed_at = new Date().toISOString();

    // Calculate duration spent on-site / in meeting (in seconds)
    const startTime = task.started_at ? new Date(task.started_at) : new Date(Date.now() - 25 * 60 * 1000);
    const endTime = new Date(task.completed_at);
    task.duration_seconds = Math.max(60, Math.round((endTime.getTime() - startTime.getTime()) / 1000));

    if (dto.outcome) {
      task.outcome = dto.outcome;
    }
    if (dto.hq_id) task.hq_id = dto.hq_id;
    if (dto.stocker_id) task.stocker_id = dto.stocker_id;

    if (dto.orders && Array.isArray(dto.orders)) {
      task.orders = dto.orders;

      // Create Order record in Orders collection (Pending Delivery)
      // NOTE (§Client Requirement): DO NOT directly deduct from inventory here!
      // Delivery must be marked by employee first, then HQ accepts to start counting/deduction.
      if (dto.orders.length > 0) {
        await this.ordersService.createFromTask(task, dto.orders, userId);
      }
    }

    // Trigger immediate manager / owner notifications
    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id);
    const mrName = mr ? mr.name : 'Field Representative';

    const managers = this.db.users.filter(
      (u) => ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(u.role) && !u.deleted_at,
    );
    const targetManagers = managers.length > 0 ? managers : [{ id: 'usr-admin-01' }];

    targetManagers.forEach((m) => {
      this.notificationsService.sendPushNotification(
        m.id,
        `Duty Completed: ${task.location_name || task.title}`,
        `${mrName} has completed the call at ${task.location_name || 'Designated Location'}.${dto.outcome ? ` Feedback: "${dto.outcome.slice(0, 70)}"` : ''}`,
        {
          type: 'TASK_COMPLETED',
          channelId: 'ahtri_tasks',
          task_id: task.id,
          task_title: task.title,
          mr_name: mrName,
          location_name: task.location_name,
          outcome: dto.outcome || '',
          orders_count: dto.orders?.length || 0,
          completed_at: task.completed_at,
        },
      );
    });

    await this.db.persistTask(task);
    return {
      message: 'Task completed successfully',
      task,
      verification: verificationRecord,
    };
  }


  async getRecentCompletions(limit = 10, user?: any) {
    const isAdmin = user && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role);
    return this.db.tasks
      .filter((t) => !t.deleted_at && t.status === 'COMPLETED')
      .filter((t) => (user && !isAdmin ? t.assigned_mr_id === user.id : true))
      .sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
      .slice(0, limit)
      .map((t) => {
        const mr = this.db.users.find((u) => u.id === t.assigned_mr_id);
        if (user && !isAdmin) {
          const { duration_seconds: _omitDuration, ...sanitized } = t;
          return {
            ...sanitized,
            assigned_mr_name: mr ? mr.name : 'Representative',
          };
        }
        return {
          ...t,
          assigned_mr_name: mr ? mr.name : 'Representative',
        };
      });
  }

  async updateTask(id: string, dto: UpdateTaskDto) {
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (dto.title) task.title = dto.title;
    if (dto.description !== undefined) task.description = dto.description;
    if (dto.date) task.date = dto.date;
    if (dto.time) task.time = dto.time;
    if (dto.status) task.status = dto.status;
    if (dto.location_name) task.location_name = dto.location_name;
    if (dto.latitude !== undefined) task.latitude = dto.latitude;
    if (dto.longitude !== undefined) task.longitude = dto.longitude;
    if (dto.geofence_radius_m !== undefined) task.geofence_radius_m = dto.geofence_radius_m;
    if (dto.priority) task.priority = dto.priority;

    if (dto.assigned_mr_id && dto.assigned_mr_id !== task.assigned_mr_id) {
      task.assigned_mr_id = dto.assigned_mr_id;
      const mr = this.db.users.find((u) => u.id === dto.assigned_mr_id && !u.deleted_at);
      task.assigned_mr_name = mr ? mr.name : dto.assigned_mr_name || task.assigned_mr_name;
      this.db.taskAssignments.push({
        id: `ta-${uuidv4().substring(0, 8)}`,
        task_id: task.id,
        mr_id: dto.assigned_mr_id,
        assigned_at: new Date().toISOString(),
      });
      if (mr) {
        this.notificationsService.sendPushNotification(
          mr.id,
          '📋 New Task Assigned',
          `New visit: ${task.location_name || task.title} scheduled at ${task.time || 'Today'}`,
          { taskId: task.id, type: 'TASK_ASSIGNED' },
        );
      }
    } else if (dto.assigned_mr_name) {
      task.assigned_mr_name = dto.assigned_mr_name;
    }

    if (dto.products !== undefined) task.products = dto.products;
    if (dto.hq_id !== undefined) {
      task.hq_id = dto.hq_id;
      const hq = this.db.findHeadquarter(dto.hq_id);
      if (hq) task.hq_name = hq.name;
    }

    this.db.persistToDisk();
    return task;
  }

  async unsuspendTask(id: string, userId: string, newDate?: string) {
    const task = this.db.tasks.find((t) => t.id === id && !t.deleted_at);
    if (!task) throw new NotFoundException('Task not found');

    if (task.status !== 'SUSPENDED') {
      throw new BadRequestException('Task is not currently suspended');
    }

    const today = getLocalDateString(new Date());
    task.status = 'ASSIGNED';
    task.date = newDate || today;
    task.unsuspended_at = new Date().toISOString();
    task.unsuspended_by = userId;

    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id);

    await this.db.persistTask(task);
    return {
      message: 'Task successfully unsuspended by Owner. Representative can now execute the call.',
      task: {
        ...task,
        assigned_mr_name: mr ? mr.name : 'Representative',
      },
    };
  }

  async getAdminTasks(
    filter: { mr_id?: string; status?: string; startDate?: string; endDate?: string },
    options?: { excludeStaleSuspended?: boolean; includeSuspendedAt?: boolean },
  ) {
    this.checkAndSuspendOverdueTasks();
    const nowMs = Date.now();
    const excludeStale = Boolean(options?.excludeStaleSuspended);
    const includeSuspendedAt = Boolean(options?.includeSuspendedAt);
    const mrIdFilter = filter.mr_id?.trim();
    const statusFilter = filter.status?.trim();
    const startIso = filter.startDate ? normalizeToIsoDate(filter.startDate) : '';
    const endIso = filter.endDate ? normalizeToIsoDate(filter.endDate) : '';

    const inIsoRange = (isoDate: string): boolean => {
      if (!isoDate) return false;
      if (startIso && isoDate < startIso) return false;
      if (endIso && isoDate > endIso) return false;
      return true;
    };

    return this.db.tasks
      .filter(
        (t) =>
          !t.deleted_at &&
          (statusFilter === 'CANCELLED' || !isCancelledStatus(t.status)) &&
          !this.isOrphanedTpTask(t),
      )
      .filter((t) => (excludeStale ? !isSuspendedBeyondMrWindow(t, nowMs) : true))
      .filter((t) => (mrIdFilter && mrIdFilter !== 'ALL' ? t.assigned_mr_id === mrIdFilter : true))
      .filter((t) => (statusFilter && statusFilter !== 'ALL' ? t.status === statusFilter : true))
      .filter((t) => {
        if (!startIso && !endIso) return true;
        const taskDateIso = normalizeToIsoDate(t.date);
        if (includeSuspendedAt && t.status === 'SUSPENDED' && t.suspended_at) {
          const suspendedParsed = new Date(t.suspended_at);
          const suspendedDateIso = !Number.isNaN(suspendedParsed.getTime())
            ? getLocalDateString(suspendedParsed)
            : normalizeToIsoDate(t.suspended_at);
          return inIsoRange(taskDateIso) || inIsoRange(suspendedDateIso);
        }
        return inIsoRange(taskDateIso);
      })
      .map((t) => {
        const mr = this.db.users.find((u) => u.id === t.assigned_mr_id);
        const hq = mr ? this.db.findHeadquarter(mr.hq_id || mr.hq_name || '') : undefined;
        return {
          ...t,
          assigned_mr_name: mr ? mr.name : 'Unknown',
          hq_id: mr?.hq_id || hq?.id || t.hq_id,
          hq_name: mr?.hq_name || hq?.name || t.hq_name,
        };
      });
  }

  async deleteTask(id: string): Promise<{ success: boolean; message: string }> {
    this.db.deletedTaskIds.add(id);
    const idx = this.db.tasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      this.db.tasks.splice(idx, 1);
    }
    this.db.taskAssignments = this.db.taskAssignments.filter((ta) => ta.task_id !== id);
    this.db.locationVerifications = this.db.locationVerifications.filter((lv) => lv.task_id !== id);
    this.db.persistToDisk();
    await this.db.deleteTaskFromSupabase(id).catch(() => {});
    return { success: true, message: 'Task deleted successfully' };
  }

  async clearAllTasks(): Promise<{ success: boolean; count: number; message: string }> {
    const count = this.db.tasks.length;
    this.db.tasks.forEach((t) => this.db.deletedTaskIds.add(t.id));
    this.db.tasks = [];
    this.db.taskAssignments = [];
    this.db.locationVerifications = [];
    this.db.persistToDisk();
    await this.db.clearAllTasksFromSupabase().catch(() => {});
    return { success: true, count, message: `Successfully cleared all ${count} tasks` };
  }

  async purgeSuspendedTasks(): Promise<{ success: boolean; count: number; message: string }> {
    const suspendedIds = this.db.tasks.filter((t) => t.status === 'SUSPENDED').map((t) => t.id);
    suspendedIds.forEach((id) => this.db.deletedTaskIds.add(id));
    const before = this.db.tasks.length;
    this.db.tasks = this.db.tasks.filter((t) => t.status !== 'SUSPENDED');
    const removed = before - this.db.tasks.length;
    this.db.persistToDisk();
    await this.db.purgeSuspendedTasksFromSupabase(suspendedIds).catch(() => {});
    return { success: true, count: removed, message: `Purged ${removed} suspended tasks` };
  }

  async deleteTasksByLocation(locationQuery: string): Promise<{ success: boolean; count: number }> {
    const q = locationQuery.toLowerCase().trim();
    const toDelete = this.db.tasks.filter((t) => {
      const locName = (t.location_name || '').toLowerCase();
      const title = (t.title || '').toLowerCase();
      return locName.includes(q) || title.includes(q);
    });
    toDelete.forEach((t) => this.db.deletedTaskIds.add(t.id));
    const before = this.db.tasks.length;
    this.db.tasks = this.db.tasks.filter((t) => !this.db.deletedTaskIds.has(t.id));
    const count = before - this.db.tasks.length;
    this.db.persistToDisk();
    for (const t of toDelete) {
      await this.db.deleteTaskFromSupabase(t.id).catch(() => {});
    }
    return { success: true, count };
  }
}
