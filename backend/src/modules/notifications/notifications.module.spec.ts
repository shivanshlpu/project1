import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.module';
import { DatabaseModule } from '../../database/database.module';
import { DatabaseService } from '../../database/database.service';

describe('NotificationsService FCM Scheduler & Broadcast Verification', () => {
  let service: NotificationsService;
  let db: DatabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [NotificationsService],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
    db = module.get<DatabaseService>(DatabaseService);
    await db.onModuleInit();
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('dispatches morning 10:00 AM IST stock reminder via sendPushNotification once per day per MR', async () => {
    const spy = jest.spyOn(service, 'sendPushNotification');
    // 10:05 AM IST = 04:35 AM UTC
    const morningIstUtc = new Date('2026-12-18T04:35:00.000Z');

    const sentFirst = await service.checkScheduledStockReminders(morningIstUtc);
    expect(sentFirst).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      '📦 Daily Stock Check Reminder',
      expect.stringContaining('Good morning'),
      expect.objectContaining({
        type: 'STOCK_REMINDER',
        channelId: 'ahtri_stock',
        scheduleKey: 'STOCK_MORNING_2026-12-18',
      }),
    );

    // Re-running in the same window must not duplicate notifications
    const sentSecond = await service.checkScheduledStockReminders(morningIstUtc);
    expect(sentSecond).toBe(0);
  });

  it('dispatches evening 5:30 PM IST stock reminder once per day per MR', async () => {
    const spy = jest.spyOn(service, 'sendPushNotification');
    // 17:35 IST = 12:05 UTC
    const eveningIstUtc = new Date('2026-12-18T12:05:00.000Z');

    const sentFirst = await service.checkScheduledStockReminders(eveningIstUtc);
    expect(sentFirst).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      '📋 Evening Closing Stock Reminder',
      expect.stringContaining('Field duties closing'),
      expect.objectContaining({
        type: 'STOCK_REMINDER',
        channelId: 'ahtri_stock',
        scheduleKey: 'STOCK_EVENING_2026-12-18',
      }),
    );

    const sentSecond = await service.checkScheduledStockReminders(eveningIstUtc);
    expect(sentSecond).toBe(0);
  });

  it('broadcasts APP_UPDATE notification once per version across MRs', async () => {
    const spy = jest.spyOn(service, 'sendPushNotification');
    const firstCount = await service.broadcastAppUpdate('1.0.66', 'https://github.com/shivanshlpu/project1/releases/download/v1.0.66/ahtri-ffa-mobile.apk');
    expect(firstCount).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      '🚀 New Update Available (v1.0.66)',
      expect.stringContaining('v1.0.66'),
      expect.objectContaining({
        type: 'APP_UPDATE',
        channelId: 'ahtri_updates',
        version: '1.0.66',
      }),
    );

    const secondCount = await service.broadcastAppUpdate('1.0.66', 'https://github.com/shivanshlpu/project1/releases/download/v1.0.66/ahtri-ffa-mobile.apk');
    expect(secondCount).toBe(0);
  });

  it('prevents duplicate reminder dispatches across concurrent calls and after notification array pruning', async () => {
    const spy = jest.spyOn(service, 'sendPushNotification');
    const morningIstUtc = new Date('2026-12-26T04:35:00.000Z');

    const [first, second] = await Promise.all([
      service.checkScheduledStockReminders(morningIstUtc),
      service.checkScheduledStockReminders(morningIstUtc),
    ]);
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);

    // Simulate the in-memory notifications cap pruning older records
    db.notifications = [];
    const sentAfterPrune = await service.checkScheduledStockReminders(morningIstUtc);
    expect(sentAfterPrune).toBe(0);

    // Simulate a remote Supabase dedupe hit after a fresh restart
    const freshModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [NotificationsService],
    }).compile();
    const freshService = freshModule.get<NotificationsService>(NotificationsService);
    const freshDb = freshModule.get<DatabaseService>(DatabaseService);
    await freshDb.onModuleInit();
    jest.spyOn(freshDb, 'checkNotificationDedupeKey').mockResolvedValue({ found: true, error: false });
    const freshSent = await freshService.checkScheduledStockReminders(morningIstUtc);
    expect(freshSent).toBe(0);
    freshService.onModuleDestroy();
    expect(spy).toHaveBeenCalledTimes(first);
  });

  it('suppresses duplicate direct sendPushNotification calls for tasks, approvals, and manual stock reminders', async () => {
    const userId = db.users.find((u) => u.role === 'MR' && !u.deleted_at)?.id || 'usr-mr-01';
    const beforeCount = db.notifications.length;

    // 1. Task assignment repeated within 5 minutes
    const t1 = await service.sendPushNotification(
      userId,
      '📋 New Task Assigned',
      'New visit: City Clinic scheduled at 10:00 AM',
      { taskId: 'task-dedupe-1', type: 'TASK_ASSIGNED' },
    );
    const t2 = await service.sendPushNotification(
      userId,
      '📋 New Task Assigned',
      'New visit: City Clinic scheduled at 10:00 AM',
      { taskId: 'task-dedupe-1', type: 'TASK_ASSIGNED' },
    );
    expect(t1?.id).toBeDefined();
    expect(t2?.id).toBe(t1?.id);

    // 2. Leave decision with explicit dedupeKey repeated (even after pruning in-memory notifications)
    const l1 = await service.sendPushNotification(
      userId,
      'Leave APPROVED',
      'Your leave request was approved.',
      { type: 'LEAVE_DECISION', leaveId: 'lv-1', status: 'APPROVED', dedupeKey: 'LEAVE_DECISION_lv-1_APPROVED' },
    );
    const l2 = await service.sendPushNotification(
      userId,
      'Leave APPROVED',
      'Your leave request was approved.',
      { type: 'LEAVE_DECISION', leaveId: 'lv-1', status: 'APPROVED', dedupeKey: 'LEAVE_DECISION_lv-1_APPROVED' },
    );
    expect(l1?.id).toBeDefined();
    expect(l2?.id).toBe(l1?.id);

    // 3. Manual stock reminder double-clicked within 2 minutes
    const s1 = await service.sendPushNotification(
      userId,
      '📦 Stock Update Reminder',
      'Please verify and update stock levels today.',
      { type: 'STOCK_REMINDER', sent_by: 'Admin' },
    );
    const s2 = await service.sendPushNotification(
      userId,
      '📦 Stock Update Reminder',
      'Please verify and update stock levels today.',
      { type: 'STOCK_REMINDER', sent_by: 'Admin' },
    );
    expect(s1?.id).toBeDefined();
    expect(s2?.id).toBe(s1?.id);

    expect(db.notifications.length - beforeCount).toBe(3);
  });

  it('fails closed on broadcastToRoles before Supabase initial sync completes or on transient lookup error', async () => {
    const mockSupabase = { isConnected: true };
    (db as any).supabase = mockSupabase;

    // Case A: Initial Supabase sync still in progress
    db.initialSupabaseSyncComplete = false;
    db.notificationsSyncedFromSupabase = false;
    const sentBeforeSync = await service.broadcastToRoles(
      ['MR'],
      '📦 Daily Stock Check Reminder',
      'Good morning!',
      { type: 'STOCK_REMINDER', scheduleKey: 'STOCK_MORNING_2099-01-01' },
      'STOCK_MORNING_2099-01-01',
    );
    expect(sentBeforeSync).toBe(0);

    // Case B: onModuleInit finished, but notifications sync failed (not confirmed synced)
    db.initialSupabaseSyncComplete = true;
    db.notificationsSyncedFromSupabase = false;
    const sentWithoutNotifSync = await service.broadcastToRoles(
      ['MR'],
      '📦 Daily Stock Check Reminder',
      'Good morning!',
      { type: 'STOCK_REMINDER', scheduleKey: 'STOCK_MORNING_2099-01-01' },
      'STOCK_MORNING_2099-01-01',
    );
    expect(sentWithoutNotifSync).toBe(0);

    // Case C: Sync complete, but remote dedupe lookup hits a transient error
    db.notificationsSyncedFromSupabase = true;
    jest.spyOn(db, 'checkNotificationDedupeKey').mockResolvedValue({ found: false, error: true });
    const sentOnError = await service.broadcastToRoles(
      ['MR'],
      '📦 Daily Stock Check Reminder',
      'Good morning!',
      { type: 'STOCK_REMINDER', scheduleKey: 'STOCK_MORNING_2099-01-01' },
      'STOCK_MORNING_2099-01-01',
    );
    expect(sentOnError).toBe(0);

    // Restore clean state — next tick must succeed once transient error clears
    jest.spyOn(db, 'checkNotificationDedupeKey').mockResolvedValue({ found: false, error: false });
    const sentAfterRecovery = await service.broadcastToRoles(
      ['MR'],
      '📦 Daily Stock Check Reminder',
      'Good morning!',
      { type: 'STOCK_REMINDER', scheduleKey: 'STOCK_MORNING_2099-01-01' },
      'STOCK_MORNING_2099-01-01',
    );
    expect(sentAfterRecovery).toBeGreaterThan(0);
  });

  it('rejects PostgREST filter-breaking characters in checkNotificationDedupeKey and handles concurrent checks safely', async () => {
    (db as any).supabase = { isConnected: true, getClient: () => null };
    const injected = await db.checkNotificationDedupeKey('usr-mr-01', 'APP_UPDATE_1.0,user_id.neq.x)');
    expect(injected).toEqual({ found: false, error: true });

    db.initialSupabaseSyncComplete = true;
    db.notificationsSyncedFromSupabase = true;
    const userIds = db.users.filter((u) => u.role === 'MR' && !u.deleted_at).map((u) => u.id);
    expect(userIds.length).toBeGreaterThanOrEqual(2);
    const [u1, u2] = userIds;

    // Concurrent calls: u1 hits transient error, u2 succeeds — neither corrupts the other
    jest.spyOn(db, 'checkNotificationDedupeKey').mockImplementation(async (uid) => {
      if (uid === u1) {
        await new Promise((r) => setTimeout(r, 20));
        return { found: false, error: true };
      }
      await new Promise((r) => setTimeout(r, 5));
      return { found: false, error: false };
    });

    const [r1, r2] = await Promise.all([
      service.sendPushNotification(u1, 'Test Alert', 'Body', {
        type: 'APPROVAL_DECISION',
        dedupeKey: 'CONCURRENT_TEST_KEY',
      }),
      service.sendPushNotification(u2, 'Test Alert', 'Body', {
        type: 'APPROVAL_DECISION',
        dedupeKey: 'CONCURRENT_TEST_KEY',
      }),
    ]);
    expect(r1).toBeNull();
    expect(r2?.user_id).toBe(u2);
  });

  it('allows notification for resubmitted decision cycle with different submitted_at/prevStatus dedupeKey', async () => {
    const userId = db.users.find((u) => u.role === 'MR' && !u.deleted_at)?.id || 'usr-mr-01';
    const d1 = await service.sendPushNotification(
      userId,
      '❌ Tour Plan Rejected',
      'First rejection',
      { type: 'TP_STATUS', planId: 'mtp-cycle-1', dedupeKey: 'TP_STATUS_mtp-cycle-1_1000_SUBMITTED_to_REJECTED' },
    );
    const d2 = await service.sendPushNotification(
      userId,
      '❌ Tour Plan Rejected',
      'Second rejection after resubmission',
      { type: 'TP_STATUS', planId: 'mtp-cycle-1', dedupeKey: 'TP_STATUS_mtp-cycle-1_2000_SUBMITTED_to_REJECTED' },
    );
    expect(d1?.id).toBeDefined();
    expect(d2?.id).toBeDefined();
    expect(d2?.id).not.toBe(d1?.id);
  });

  it('sets Android collapseKey/tag and persists fcm_sent=true exactly once when FCM succeeds', async () => {
    const userId = db.users.find((u) => u.role === 'MR' && !u.deleted_at)?.id || 'usr-mr-01';
    db.fcmTokens.set(userId, 'fake-native-fcm-token-123456789');
    const mockSend = jest.fn().mockResolvedValue('projects/ahtri/messages/msg-1');
    jest.spyOn(service as any, 'getFirebaseMessaging').mockReturnValue({ send: mockSend });
    const persistSpy = jest.spyOn(db, 'persistNotification').mockResolvedValue();

    const notif = await service.sendPushNotification(
      userId,
      '📋 New Task Assigned',
      'New visit: Apex Clinic',
      { type: 'TASK_ASSIGNED', taskId: 'task-fcm-tag-1' },
    );

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        android: expect.objectContaining({
          collapseKey: 'TASK_ASSIGNED_task-fcm-tag-1',
          notification: expect.objectContaining({
            tag: 'TASK_ASSIGNED_task-fcm-tag-1',
            channelId: 'ahtri_tasks',
          }),
        }),
      }),
    );
    expect(persistSpy).toHaveBeenCalledTimes(1);
    expect(notif?.data_json?.fcm_sent).toBe(true);
    expect(notif?.data_json?.fcm_dispatching).toBeUndefined();
    expect(notif?.data_json?.fcm_message_id).toBe('projects/ahtri/messages/msg-1');
  });
});
