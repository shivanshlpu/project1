import { Injectable, Controller, Post, Get, Patch, Body, Param, Query, UseGuards, Module } from '@nestjs/common';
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
export class NotificationsService {
  private firebaseWarnedMissing = false;

  constructor(private readonly db: DatabaseService) {}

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
    return { success: true, timestamp: now };
  }

  async sendPushNotification(userId: string, title: string, body: string, data?: any) {
    // 1. Authoritative in-database record (persisted across reboots)
    const notif: Notification = {
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      user_id: userId,
      type: data?.type || 'GENERAL',
      title,
      body,
      data_json: data || {},
      created_at: new Date().toISOString(),
    };
    this.db.notifications.unshift(notif);
    if (this.db.notifications.length > 500) {
      this.db.notifications.pop();
    }
    this.db.persistToDisk();

    // 2. Resolve appropriate Android Notification Channel
    const channelId =
      data?.channelId ||
      (data?.type === 'STOCK_REMINDER'
        ? 'ahtri_stock'
        : data?.type === 'APP_UPDATE'
        ? 'ahtri_updates'
        : data?.type === 'LEAVE_DECISION'
        ? 'ahtri_approvals'
        : 'ahtri_tasks');

    // 3. Dispatch directly via Firebase Cloud Messaging (FCM v1)
    const token = this.db.fcmTokens.get(userId);
    if (!token || token.startsWith('DEVICE_') || token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken[')) {
      console.log(`[Push] No valid native FCM token registered for user ${userId}; notification stored in database.`);
      return notif;
    }

    const messaging = this.getFirebaseMessaging();
    if (!messaging) {
      return notif;
    }

    try {
      const stringData: Record<string, string> = {
        channelId: String(channelId),
        notificationId: String(notif.id),
      };
      if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined && v !== null) {
            stringData[k] = typeof v === 'string' ? v : JSON.stringify(v);
          }
        }
      }

      const messageId = await messaging.send({
        token,
        notification: {
          title,
          body,
        },
        android: {
          priority: 'high',
          notification: {
            channelId,
            sound: 'default',
          },
        },
        data: stringData,
      });
      console.log(`[Push] Dispatched direct FCM push to ${userId} [channel: ${channelId}]: ${messageId}`);
    } catch (err: any) {
      console.warn(`[Push] Error dispatching FCM push to ${userId}:`, err?.code || err?.message);
      if (
        err?.code === 'messaging/registration-token-not-registered' ||
        err?.code === 'messaging/invalid-registration-token'
      ) {
        this.db.fcmTokens.delete(userId);
        this.db.persistToDisk();
      }
    }

    return notif;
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

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
