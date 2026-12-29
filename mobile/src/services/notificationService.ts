import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiConfig } from './apiConfig';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export interface InAppAlertPayload {
  id: string;
  title: string;
  body: string;
  type: 'TASK' | 'LEAVE' | 'UPDATE' | 'STOCK' | 'INFO';
  timestamp: string;
}

type InAppAlertListener = (alert: InAppAlertPayload) => void;
const listeners: Set<InAppAlertListener> = new Set();
const recentLocalNotifKeys = new Map<string, number>();
const LOCAL_DEDUPE_TTL_MS = 60 * 1000;

export const NotificationService = {
  subscribe(listener: InAppAlertListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  broadcastInAppAlert(alert: InAppAlertPayload): void {
    listeners.forEach((fn) => {
      try {
        fn(alert);
      } catch {}
    });
  },

  async setupPermissionsAndChannels(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        // 1. High-priority Task Assignments Channel
        await Notifications.setNotificationChannelAsync('ahtri_tasks', {
          name: 'Task Assignments & Field Visits',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#0F8B5A',
          sound: 'default',
          enableVibrate: true,
          showBadge: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          bypassDnd: false,
        });

        // 2. High-priority Stock Reminders Channel
        await Notifications.setNotificationChannelAsync('ahtri_stock', {
          name: 'Stock Updates & Inventory Reminders',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 300, 200, 300],
          lightColor: '#F59E0B',
          sound: 'default',
          enableVibrate: true,
          showBadge: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          bypassDnd: false,
        });

        // 3. App Updates & Release Channel
        await Notifications.setNotificationChannelAsync('ahtri_updates', {
          name: 'App Updates & Releases',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 200, 200, 200],
          lightColor: '#38BDF8',
          sound: 'default',
          enableVibrate: true,
          showBadge: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });

        // 4. Approvals & Decisions Channel
        await Notifications.setNotificationChannelAsync('ahtri_approvals', {
          name: 'Leave Approvals & Admin Decisions',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 200, 250],
          lightColor: '#22C55E',
          sound: 'default',
          enableVibrate: true,
          showBadge: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });
      }

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
      }

      // Schedule background recurring daily alarms for stock checking
      this.scheduleDailyStockReminders().catch(() => {});

      return finalStatus === 'granted';
    } catch {
      return false;
    }
  },

  async sendSystemNotification(
    title: string,
    body: string,
    channelId = 'ahtri_tasks',
    data: Record<string, any> = {}
  ): Promise<void> {
    const key = String(
      data?.dedupeKey ||
        data?.scheduleKey ||
        data?.notificationId ||
        data?.id ||
        `${data?.type || 'GEN'}::${data?.taskId || data?.leaveId || data?.version || ''}::${title}::${body}`
    );
    const nowMs = Date.now();
    const prevMs = recentLocalNotifKeys.get(key);
    if (prevMs && nowMs - prevMs < LOCAL_DEDUPE_TTL_MS) {
      return;
    }
    recentLocalNotifKeys.set(key, nowMs);
    if (recentLocalNotifKeys.size > 300) {
      for (const [k, ts] of recentLocalNotifKeys.entries()) {
        if (nowMs - ts > LOCAL_DEDUPE_TTL_MS) recentLocalNotifKeys.delete(k);
      }
    }

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: 'default',
          data,
          priority: Notifications.AndroidNotificationPriority.MAX,
          ...(Platform.OS === 'android' ? { channelId } : {}),
        },
        trigger: null, // null = immediate
      });

      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(title, {
            body,
            icon: '/assets/logo.png',
          });
        }
      }

      const typeKey: 'TASK' | 'LEAVE' | 'UPDATE' | 'STOCK' | 'INFO' = channelId.includes('stock')
        ? 'STOCK'
        : channelId.includes('update')
        ? 'UPDATE'
        : channelId.includes('approval')
        ? 'LEAVE'
        : 'TASK';

      this.broadcastInAppAlert({
        id: `alert-${Date.now()}`,
        title,
        body,
        type: typeKey,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch {
      this.broadcastInAppAlert({
        id: `alert-${Date.now()}`,
        title,
        body,
        type: 'INFO',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }
  },

  async notifyTaskAssigned(task: {
    id: string;
    title: string;
    location_name?: string;
    address?: string;
    time?: string;
    priority?: string;
  }): Promise<void> {
    const loc = task.location_name || task.address || 'Designated Clinic';
    const timeStr = task.time ? `Scheduled at ${task.time}` : 'Scheduled for today';
    const title = `📋 New Task Assigned: ${task.title}`;
    const body = `📍 ${loc} • ${timeStr}\nTap to open your call agenda.`;

    await this.sendSystemNotification(title, body, 'ahtri_tasks', {
      type: 'TASK_ASSIGNED',
      taskId: task.id,
      channelId: 'ahtri_tasks',
    });
  },

  async notifyStockReminder(
    title = '📦 Stock Update Reminder',
    body = 'Please verify and update stock levels for your assigned headquarters/stockers.',
    data: Record<string, any> = {}
  ): Promise<void> {
    await this.sendSystemNotification(title, body, 'ahtri_stock', {
      type: 'STOCK_REMINDER',
      channelId: 'ahtri_stock',
      ...data,
    });
  },

  async scheduleDailyStockReminders(): Promise<void> {
    try {
      if (Platform.OS === 'web') return;

      // Daily Morning (10:00 AM IST) & Evening (5:30 PM IST) stock reminders are now dispatched
      // server-side via Firebase FCM so they arrive reliably even when the app is closed.
      // Clear any stale local scheduled alarms so users never receive duplicate notifications.
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const notif of scheduled) {
        if (notif.content?.data?.type === 'STOCK_REMINDER') {
          await Notifications.cancelScheduledNotificationAsync(notif.identifier);
        }
      }
    } catch (err: any) {
      console.warn('[NotificationService] Failed to clear legacy local stock reminders:', err?.message);
    }
  },

  async notifyLeaveDecision(leave: {
    id: string;
    status: 'APPROVED' | 'REJECTED' | string;
    start_date: string;
    end_date: string;
    leave_type?: string;
    admin_comment?: string;
  }): Promise<void> {
    const isApproved = leave.status === 'APPROVED';
    const title = isApproved ? '🎉 Leave Request Approved!' : '⚠️ Leave Request Update';
    const body = isApproved
      ? `Your ${leave.leave_type || 'Leave'} from ${leave.start_date} to ${leave.end_date} has been Approved by Management.`
      : `Your leave request for ${leave.start_date} was not approved.${leave.admin_comment ? ` Reason: "${leave.admin_comment}"` : ''}`;

    await this.sendSystemNotification(title, body, 'ahtri_approvals', {
      type: 'LEAVE_DECISION',
      leaveId: leave.id,
      status: leave.status,
      channelId: 'ahtri_approvals',
    });
  },

  async notifyAppUpdateAvailable(version: string, downloadUrl?: string): Promise<void> {
    const title = `🚀 New Update Available (v${version})`;
    const body = `A new version of AHTRI FFA Mobile is ready. Tap to download and install now!`;

    await this.sendSystemNotification(title, body, 'ahtri_updates', {
      type: 'APP_UPDATE',
      version,
      downloadUrl,
      channelId: 'ahtri_updates',
    });
  },

  async registerForRemotePushNotifications(userId: string): Promise<string | null> {
    try {
      if (Platform.OS === 'web') return null;

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') {
        console.log('[NotificationService] Notification permission not granted');
        return null;
      }

      let pushToken = '';
      try {
        const deviceToken = await Notifications.getDevicePushTokenAsync();
        if (typeof deviceToken?.data === 'string' && deviceToken.data.trim().length > 0) {
          pushToken = deviceToken.data.trim();
        }
      } catch (fcmTokenErr: any) {
        console.warn('[NotificationService] Native FCM device token unavailable:', fcmTokenErr?.message);
        return null;
      }

      if (!pushToken) {
        console.warn('[NotificationService] Empty native FCM token returned; skipping registration.');
        return null;
      }

      const res = await ApiConfig.authorizedFetch(
        '/notifications/register-device',
        {
          method: 'POST',
          body: JSON.stringify({ fcm_token: pushToken }),
        },
        { overrideUserId: userId },
      );

      if (res.ok) {
        await AsyncStorage.setItem(`@ahtri_registered_push_token_${userId}`, pushToken).catch(() => {});
      }

      return pushToken;
    } catch (err: any) {
      console.warn('[NotificationService] Push registration notice:', err?.message);
      return null;
    }
  },
};
