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
    jest.spyOn(freshDb, 'hasNotificationWithDedupeKey').mockResolvedValue(true);
    const freshSent = await freshService.checkScheduledStockReminders(morningIstUtc);
    expect(freshSent).toBe(0);
    freshService.onModuleDestroy();
    expect(spy).toHaveBeenCalledTimes(first);
  });
});
