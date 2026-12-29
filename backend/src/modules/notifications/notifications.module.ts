import {
  Injectable,
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Module,
  Global,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, Messaging } from 'firebase-admin/messaging';
import { DatabaseService } from '../../database/database.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/current-user.decorator';
import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { Notification } from '../../database/database.types';

export class RegisterDeviceDto {
  @IsString()
  @IsNotEmpty()
  fcm_token: string;
}

export class UnregisterDeviceDto {
  @IsOptional()
  @IsString()
  fcm_token?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private firebaseWarnedMissing = false;
  private reminderInterval: NodeJS.Timeout | null = null;
  private initialTimer: NodeJS.Timeout | null = null;
  private isCheckingReminders = false;
  private readonly dispatchedDedupeKeys = new Set<string>();
  private readonly inFlightDedupeKeys = new Set<string>();
  private readonly recentSendFingerprints = new Map<string, number>();

  private extractEntityId(data: Record<string, any> | undefined): string {
    if (!data || typeof data !== 'object') return '';
    const candidate =
      data.dedupeKey ??
      data.scheduleKey ??
      data.taskId ??
      data.task_id ??
      data.orderId ??
      data.leaveId ??
      data.approvalId ??
      data.entityId ??
      data.submissionId ??
      data.permissionId ??
      data.requestId ??
      data.planId ??
      data.entryId ??
      data.batchId ??
      data.claimId ??
      data.competitionId ??
      data.location_id ??
      data.medicineId ??
      data.version ??
      '';
    return candidate ? String(candidate) : '';
  }

  private buildAndroidTag(data: Record<string, any> | undefined, notifType: string, fallbackId: string): string {
    const raw =
      data?.dedupeKey ||
      data?.scheduleKey ||
      (this.extractEntityId(data) ? `${notifType}_${this.extractEntityId(data)}` : '') ||
      fallbackId;
    const sanitized = String(raw || fallbackId)
      .replace(/[^a-zA-Z0-9_.-]/g, '_')
      .slice(0, 64);
    return sanitized || fallbackId.slice(0, 64);
  }

  private pruneDedupeCaches(nowMs: number) {
    if (this.dispatchedDedupeKeys.size > 5000) {
      const iter = this.dispatchedDedupeKeys.values();
      for (let i = 0; i < 1000; i++) {
        const next = iter.next();
        if (next.done) break;
        this.dispatchedDedupeKeys.delete(next.value);
      }
    }
    if (this.recentSendFingerprints.size > 2000) {
      for (const [k, ts] of this.recentSendFingerprints.entries()) {
        if (nowMs - ts > 10 * 60 * 1000) {
          this.recentSendFingerprints.delete(k);
        }
      }
      if (this.recentSendFingerprints.size > 2000) {
        const iter = this.recentSendFingerprints.keys();
        for (let i = 0; i < 500; i++) {
          const next = iter.next();
          if (next.done) break;
          this.recentSendFingerprints.delete(next.value);
        }
      }
    }
  }

  constructor(private readonly db: DatabaseService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.initialTimer = setTimeout(() => {
      this.checkScheduledStockReminders().catch(() => {});
    }, 15000);
    if (typeof this.initialTimer.unref === 'function') this.initialTimer.unref();

    this.reminderInterval = setInterval(() => {
      this.checkScheduledStockReminders().catch(() => {});
    }, 60000);
    if (typeof this.reminderInterval.unref === 'function') this.reminderInterval.unref();
  }

  onModuleDestroy() {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.reminderInterval) {
      clearInterval(this.reminderInterval);
      this.reminderInterval = null;
    }
  }

  private getIstNowParts(now: Date = new Date()): { dateStr: string; hour: number; minute: number } {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const parts = formatter.formatToParts(now);
      const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
      const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
      const hour = parseInt(get('hour'), 10) || 0;
      const minute = parseInt(get('minute'), 10) || 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return { dateStr, hour: hour === 24 ? 0 : hour, minute };
      }
    } catch {}
    const ist = new Date(now.getTime() + 330 * 60 * 1000);
    return {
      dateStr: ist.toISOString().split('T')[0],
      hour: ist.getUTCHours(),
      minute: ist.getUTCMinutes(),
    };
  }

  public async checkScheduledStockReminders(now: Date = new Date()): Promise<number> {
    if (this.isCheckingReminders) {
      return 0;
    }
    this.isCheckingReminders = true;
    try {
      const { dateStr, hour, minute } = this.getIstNowParts(now);
      const totalMinutes = hour * 60 + minute;

      let scheduleKey = '';
      let title = '';
      let body = '';

      // Morning Field & Stock Reminder window: 10:00 AM - 10:30 AM IST
      if (totalMinutes >= 10 * 60 && totalMinutes <= 10 * 60 + 30) {
        scheduleKey = `STOCK_MORNING_${dateStr}`;
        title = '📦 Daily Stock Check Reminder';
        body = 'Good morning! Start your field duties and verify stock levels for your assigned headquarters.';
      } else if (totalMinutes >= 17 * 60 + 30 && totalMinutes <= 18 * 60) {
        // Evening Closing Stock Reminder window: 5:30 PM - 6:00 PM IST
        scheduleKey = `STOCK_EVENING_${dateStr}`;
        title = '📋 Evening Closing Stock Reminder';
        body = 'Field duties closing: Please review today’s orders and submit pending stock updates.';
      } else {
        return 0;
      }

      return await this.broadcastToRoles(
        ['MR'],
        title,
        body,
        { type: 'STOCK_REMINDER', channelId: 'ahtri_stock', scheduleKey },
        scheduleKey,
      );
    } finally {
      this.isCheckingReminders = false;
    }
  }

  public async broadcastAppUpdate(version: string, downloadUrl?: string): Promise<number> {
    const cleanVer = String(version || '').trim();
    if (!cleanVer) return 0;
    const dedupeKey = `APP_UPDATE_${cleanVer}`;
    return this.broadcastToRoles(
      ['MR'],
      `🚀 New Update Available (v${cleanVer})`,
      `A new version of AHTRI FFA Mobile (v${cleanVer}) is ready. Tap to download and install now!`,
      {
        type: 'APP_UPDATE',
        channelId: 'ahtri_updates',
        version: cleanVer,
        ...(downloadUrl ? { downloadUrl } : {}),
        scheduleKey: dedupeKey,
      },
      dedupeKey,
    );
  }

  public async broadcastToRoles(
    roles: string[],
    title: string,
    body: string,
    data: Record<string, any> = {},
    dedupeKey?: string,
  ): Promise<number> {
    if (
      dedupeKey &&
      this.db.supabase?.isConnected &&
      (this.db.initialSupabaseSyncComplete === false || this.db.notificationsSyncedFromSupabase === false)
    ) {
      return 0;
    }
    const roleSet = new Set(roles);
    const recipients = this.db.users.filter(
      (u) => roleSet.has(u.role) && u.status === 'ACTIVE' && !u.deleted_at,
    );
    let sentCount = 0;
    for (const user of recipients) {
      const userDedupeKey = dedupeKey ? `${user.id}::${dedupeKey}` : '';
      if (dedupeKey) {
        if (
          this.dispatchedDedupeKeys.has(userDedupeKey) ||
          this.inFlightDedupeKeys.has(userDedupeKey)
        ) {
          continue;
        }
        const alreadySentLocal = this.db.notifications.some(
          (n) =>
            n.user_id === user.id &&
            (n.data_json?.scheduleKey === dedupeKey || n.data_json?.dedupeKey === dedupeKey),
        );
        if (alreadySentLocal) {
          this.dispatchedDedupeKeys.add(userDedupeKey);
          continue;
        }
        const remoteCheck = await this.db.checkNotificationDedupeKey(user.id, dedupeKey);
        if (remoteCheck.error) {
          // Fail closed on transient Supabase lookup failure; retry on next tick without caching
          continue;
        }
        if (remoteCheck.found) {
          this.dispatchedDedupeKeys.add(userDedupeKey);
          continue;
        }
        this.inFlightDedupeKeys.add(userDedupeKey);
      }
      try {
        await this.sendPushNotification(user.id, title, body, {
          ...data,
          ...(dedupeKey ? { dedupeKey } : {}),
          _skipDedupeKeyCheck: Boolean(dedupeKey),
        });
        if (dedupeKey) {
          this.dispatchedDedupeKeys.add(userDedupeKey);
        }
        sentCount++;
      } finally {
        if (dedupeKey) {
          this.inFlightDedupeKeys.delete(userDedupeKey);
        }
      }
    }
    this.pruneDedupeCaches(Date.now());
    return sentCount;
  }

  private getFirebaseMessaging(): Messaging | null {
    try {
      if (getApps().length > 0) {
        return getMessaging(getApps()[0]);
      }
      const rawCred =
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
        process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
      if (!rawCred) {
        if (!this.firebaseWarnedMissing && process.env.NODE_ENV !== 'test') {
          this.firebaseWarnedMissing = true;
          console.warn(
            '[Push] FIREBASE_SERVICE_ACCOUNT_JSON not configured; background FCM pushes disabled (DB notifications still active).',
          );
        }
        return null;
      }

      const jsonText = rawCred.startsWith('{')
        ? rawCred
        : Buffer.from(rawCred, 'base64').toString('utf8');
      const serviceAccount = JSON.parse(jsonText);
      const app = initializeApp({
        credential: cert(serviceAccount),
      });
      return getMessaging(app);
    } catch (err: any) {
      console.warn('[Push] Failed to initialize Firebase Admin SDK:', err?.message);
      return null;
    }
  }

  async registerDevice(userId: string, token: string) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken || !userId) return { message: 'Invalid token or user id', registered: false };
    if (cleanToken.startsWith('DEVICE_') || cleanToken.startsWith('ExponentPushToken[') || cleanToken.startsWith('ExpoPushToken[')) {
      console.warn(`[Push] Ignoring non-FCM token for user ${userId}: ${cleanToken.substring(0, 20)}...`);
      return { message: 'Only native Android FCM tokens are accepted', registered: false };
    }

    // Deduplicate: ensure a shared/reassigned phone token belongs only to the active signed-in user
    for (const [existingUserId, existingToken] of this.db.fcmTokens.entries()) {
      if (existingUserId !== userId && existingToken === cleanToken) {
        this.db.fcmTokens.delete(existingUserId);
      }
    }

    this.db.fcmTokens.set(userId, cleanToken);
    this.db.persistToDisk();
    this.db.persistFcmToken(userId, cleanToken).catch(() => {});
    console.log(`[Push] Native FCM token registered for user ${userId}: ${cleanToken.substring(0, 16)}...`);
    return { message: 'FCM device token registered successfully', registered: true };
  }

  async unregisterDevice(userId: string, token?: string) {
    const cleanToken = String(token || '').trim();
    let removed = false;
    if (cleanToken) {
      for (const [uid, existingToken] of this.db.fcmTokens.entries()) {
        if (uid === userId || existingToken === cleanToken) {
          this.db.fcmTokens.delete(uid);
          removed = true;
        }
      }
    } else if (this.db.fcmTokens.has(userId)) {
      this.db.fcmTokens.delete(userId);
      removed = true;
    }
    if (removed) {
      this.db.persistToDisk();
      this.db.deleteFcmToken(userId, cleanToken || undefined).catch(() => {});
    }
    return { message: 'Device token unregistered', unregistered: removed };
  }

  async getMyNotifications(userId: string, unreadOnly = false) {
    let list = this.db.notifications
      .filter((n) => n.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    if (unreadOnly) {
      list = list.filter((n) => !n.read_at);
    }

    return list.slice(0, 100);
  }

  async markAsRead(userId: string, notifId?: string) {
    const now = new Date().toISOString();
    if (notifId && notifId !== 'all') {
      const n = this.db.notifications.find((item) => item.id === notifId && item.user_id === userId);
      if (n) {
        n.read_at = now;
      }
    } else {
      this.db.notifications
        .filter((item) => item.user_id === userId && !item.read_at)
        .forEach((n) => {
          n.read_at = now;
        });
    }
    this.db.persistToDisk();
    this.db.markNotificationReadInSupabase(userId, now, notifId).catch(() => {});
    return { success: true, timestamp: now };
  }

  async sendPushNotification(userId: string, title: string, body: string, data?: any) {
    const skipDedupeKeyCheck = Boolean(data?._skipDedupeKeyCheck);
    const cleanData: Record<string, any> =
      data && typeof data === 'object' ? { ...data } : {};
    delete cleanData._skipDedupeKeyCheck;

    const notifType = String(cleanData.type || 'GENERAL');
    const dedupeKey = String(cleanData.dedupeKey || cleanData.scheduleKey || '').trim();
    const nowMs = Date.now();

    // 0a. Persistent dedupeKey / scheduleKey check (protects direct callers & cross-restart sends)
    const userDedupeKey = dedupeKey ? `${userId}::${dedupeKey}` : '';
    let ownsInFlightKey = false;
    if (!skipDedupeKeyCheck && dedupeKey) {
      if (
        this.db.supabase?.isConnected &&
        (this.db.initialSupabaseSyncComplete === false || this.db.notificationsSyncedFromSupabase === false)
      ) {
        return null;
      }
      if (
        this.dispatchedDedupeKeys.has(userDedupeKey) ||
        this.inFlightDedupeKeys.has(userDedupeKey)
      ) {
        return (
          this.db.notifications.find(
            (n) =>
              n.user_id === userId &&
              (n.data_json?.dedupeKey === dedupeKey || n.data_json?.scheduleKey === dedupeKey),
          ) || null
        );
      }
      const existingLocal = this.db.notifications.find(
        (n) =>
          n.user_id === userId &&
          (n.data_json?.dedupeKey === dedupeKey || n.data_json?.scheduleKey === dedupeKey),
      );
      if (existingLocal) {
        this.dispatchedDedupeKeys.add(userDedupeKey);
        return existingLocal;
      }
      const remoteCheck = await this.db.checkNotificationDedupeKey(userId, dedupeKey);
      if (remoteCheck.error) {
        // Fail closed on transient lookup error so we never send a duplicate
        return null;
      }
      if (remoteCheck.found) {
        this.dispatchedDedupeKeys.add(userDedupeKey);
        return null;
      }
      this.inFlightDedupeKeys.add(userDedupeKey);
      ownsInFlightKey = true;
    }

    try {
      // 0b. Short-window content/entity fingerprint dedupe (stops double-taps, retries, rapid re-saves)
      const entityId = this.extractEntityId(cleanData);
      const fingerprintKey = `${userId}::${notifType}::${entityId}::${title}::${body}`;
      const ttlMs = notifType === 'TASK_ASSIGNED' && entityId ? 5 * 60 * 1000 : 2 * 60 * 1000;
      const prevSentAt = this.recentSendFingerprints.get(fingerprintKey);
      if (prevSentAt && nowMs - prevSentAt < ttlMs) {
        if (ownsInFlightKey) this.dispatchedDedupeKeys.add(userDedupeKey);
        return (
          this.db.notifications.find(
            (n) =>
              n.user_id === userId &&
              n.type === notifType &&
              n.title === title &&
              n.body === body &&
              this.extractEntityId(n.data_json) === entityId,
          ) || null
        );
      }
      const recentDbDup = this.db.notifications.find((n) => {
        if (n.user_id !== userId || n.type !== notifType || n.title !== title || n.body !== body) {
          return false;
        }
        if (this.extractEntityId(n.data_json) !== entityId) return false;
        const createdMs = n.created_at ? Date.parse(n.created_at) : Number.NaN;
        return Number.isFinite(createdMs) && nowMs - createdMs < ttlMs;
      });
      if (recentDbDup) {
        this.recentSendFingerprints.set(fingerprintKey, nowMs);
        if (ownsInFlightKey) this.dispatchedDedupeKeys.add(userDedupeKey);
        return recentDbDup;
      }
      this.recentSendFingerprints.set(fingerprintKey, nowMs);
      this.pruneDedupeCaches(nowMs);

      // 1. Resolve channel & FCM availability before persisting so polling never races an in-flight push
      const channelId =
        cleanData.channelId ||
        (notifType === 'STOCK_REMINDER'
          ? 'ahtri_stock'
          : notifType === 'APP_UPDATE'
          ? 'ahtri_updates'
          : notifType === 'LEAVE_DECISION' || notifType === 'APPROVAL_DECISION'
          ? 'ahtri_approvals'
          : 'ahtri_tasks');

      const token = this.db.fcmTokens.get(userId);
      const hasValidToken = Boolean(
        token &&
          !token.startsWith('DEVICE_') &&
          !token.startsWith('ExponentPushToken[') &&
          !token.startsWith('ExpoPushToken['),
      );
      const messaging = hasValidToken ? this.getFirebaseMessaging() : null;

      // 2. Authoritative in-database record (mark fcm_dispatching while FCM send is in-flight)
      const notif: Notification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        user_id: userId,
        type: notifType,
        title,
        body,
        data_json: {
          ...cleanData,
          channelId,
          ...(messaging ? { fcm_dispatching: true } : {}),
        },
        created_at: new Date().toISOString(),
      };
      this.db.notifications.unshift(notif);
      if (this.db.notifications.length > 500) {
        this.db.notifications.pop();
      }

      // 3. Dispatch directly via Firebase Cloud Messaging (FCM v1) with Android tag collapse
      if (!hasValidToken) {
        console.log(`[Push] No valid native FCM token registered for user ${userId}; notification stored in database.`);
        this.db.persistToDisk();
        this.db.persistNotification(notif).catch(() => {});
        if (ownsInFlightKey) this.dispatchedDedupeKeys.add(userDedupeKey);
        return notif;
      }

      if (!messaging) {
        this.db.persistToDisk();
        this.db.persistNotification(notif).catch(() => {});
        if (ownsInFlightKey) this.dispatchedDedupeKeys.add(userDedupeKey);
        return notif;
      }

      try {
        const stringData: Record<string, string> = {
          channelId: String(channelId),
          notificationId: String(notif.id),
        };
        for (const [k, v] of Object.entries(cleanData)) {
          if (v !== undefined && v !== null) {
            stringData[k] = typeof v === 'string' ? v : JSON.stringify(v);
          }
        }

        const collapseTag = this.buildAndroidTag(cleanData, notifType, notif.id);
        const messageId = await messaging.send({
          token: token!,
          notification: {
            title,
            body,
          },
          android: {
            priority: 'high',
            collapseKey: collapseTag,
            notification: {
              channelId,
              sound: 'default',
              tag: collapseTag,
            },
          },
          data: stringData,
        });
        const updatedData = { ...(notif.data_json || {}) };
        delete updatedData.fcm_dispatching;
        notif.data_json = {
          ...updatedData,
          fcm_sent: true,
          fcm_sent_at: new Date().toISOString(),
          fcm_message_id: messageId,
        };
        console.log(`[Push] Dispatched direct FCM push to ${userId} [channel: ${channelId}, tag: ${collapseTag}]: ${messageId}`);
      } catch (err: any) {
        const updatedData = { ...(notif.data_json || {}) };
        delete updatedData.fcm_dispatching;
        notif.data_json = {
          ...updatedData,
          fcm_sent: false,
        };
        console.warn(`[Push] Error dispatching FCM push to ${userId}:`, err?.code || err?.message);
        if (
          err?.code === 'messaging/registration-token-not-registered' ||
          err?.code === 'messaging/invalid-registration-token'
        ) {
          this.db.fcmTokens.delete(userId);
          this.db.deleteFcmToken(userId).catch(() => {});
        }
      }

      // Persist once after FCM attempt settles so Supabase always has the final fcm_sent flag
      // and never overwrites read_at with an earlier intermediate upsert.
      this.db.persistToDisk();
      this.db.persistNotification(notif).catch(() => {});
      if (ownsInFlightKey) this.dispatchedDedupeKeys.add(userDedupeKey);
      return notif;
    } finally {
      if (ownsInFlightKey) {
        this.inFlightDedupeKeys.delete(userDedupeKey);
      }
    }
  }
}

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('register-device')
  async registerDevice(@CurrentUser() user: any, @Body() dto: RegisterDeviceDto) {
    return this.notificationsService.registerDevice(user.id, dto.fcm_token);
  }

  @Post('unregister-device')
  async unregisterDevice(@CurrentUser() user: any, @Body() dto: UnregisterDeviceDto) {
    return this.notificationsService.unregisterDevice(user.id, dto?.fcm_token);
  }

  @Get('my')
  async getMyNotifications(@CurrentUser() user: any, @Query('unread') unread?: string) {
    return this.notificationsService.getMyNotifications(user.id, unread === 'true');
  }

  @Patch('read/:id')
  async markRead(@CurrentUser() user: any, @Param('id') id: string) {
    return this.notificationsService.markAsRead(user.id, id);
  }

  @Post('read-all')
  async markAllRead(@CurrentUser() user: any) {
    return this.notificationsService.markAsRead(user.id, 'all');
  }
}

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
