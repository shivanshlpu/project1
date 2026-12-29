import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiConfig } from './apiConfig';

export const BACKGROUND_SYNC_TASK_NAME = 'AHTRI_BACKGROUND_SYNC_TASK';
const MAX_FALLBACK_NOTIFICATION_AGE_MS = 10 * 60 * 1000;

// Define the background task at the module level (required by expo-task-manager)
TaskManager.defineTask(BACKGROUND_SYNC_TASK_NAME, async () => {
  try {
    const user = await ApiConfig.getUser();
    const userId = user?.id;
    if (!userId) {
      return BackgroundFetch.BackgroundFetchResult.NoData;
    }

    const headers = await ApiConfig.getAuthHeaders();
    const authHeader = (headers as Record<string, string>)?.Authorization || (headers as Record<string, string>)?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return BackgroundFetch.BackgroundFetchResult.NoData;
    }

    let foundNewData = false;

    // Fallback sync for unread server notifications that were NOT already delivered by Firebase FCM.
    // Never duplicate FCM pushes, never re-fire seen dedupeKeys, and never pop stale (>10m) alerts.
    try {
      const notifsRes = await ApiConfig.authorizedFetch('/notifications/my?unread=true', { method: 'GET' }, {
        overrideUserId: userId,
      });
      if (notifsRes.ok) {
        const notifs = await notifsRes.json();
        if (Array.isArray(notifs) && notifs.length > 0) {
          const rawSeen = await AsyncStorage.getItem(`@ahtri_seen_notif_ids_${userId}`);
          let parsedSeen: string[] = [];
          try {
            const arr = rawSeen ? JSON.parse(rawSeen) : [];
            if (Array.isArray(arr)) parsedSeen = arr;
          } catch {}
          const seenIds = new Set<string>(parsedSeen);
          const nowMs = Date.now();
          let seenChanged = false;

          for (const notif of notifs) {
            if (!notif?.id) continue;
            const dedupeKey = notif.data_json?.dedupeKey || notif.data_json?.scheduleKey || '';
            const seenById = seenIds.has(notif.id);
            const seenByKey = Boolean(dedupeKey && seenIds.has(`key:${dedupeKey}`));
            const isFcmInFlight =
              notif.data_json?.fcm_dispatching === true && notif.data_json?.fcm_sent !== true;
            if (isFcmInFlight) {
              // FCM send is still in flight; leave unread & unseen so the next poll handles settled state.
              continue;
            }
            const alreadySentViaFcm = notif.data_json?.fcm_sent === true;
            const createdMs = notif.created_at ? Date.parse(notif.created_at) : Number.NaN;
            const isStale = Number.isFinite(createdMs) && nowMs - createdMs > MAX_FALLBACK_NOTIFICATION_AGE_MS;

            if (!seenById && !seenByKey) {
              seenIds.add(notif.id);
              if (dedupeKey) {
                seenIds.add(`key:${dedupeKey}`);
              }
              seenChanged = true;

              if (!alreadySentViaFcm && !isStale) {
                foundNewData = true;
                const channelId =
                  notif.data_json?.channelId ||
                  (notif.type === 'STOCK_REMINDER' || notif.type === 'STOCKAGE_PERMISSION_GRANTED'
                    ? 'ahtri_stock'
                    : notif.type === 'APP_UPDATE'
                    ? 'ahtri_updates'
                    : notif.type === 'LEAVE_DECISION' || notif.type === 'APPROVAL_DECISION'
                    ? 'ahtri_approvals'
                    : 'ahtri_tasks');

                await Notifications.scheduleNotificationAsync({
                  content: {
                    title: notif.title || 'AHTRI Notification',
                    body: notif.body || '',
                    sound: 'default',
                    priority: Notifications.AndroidNotificationPriority.MAX,
                    ...(Platform.OS === 'android' ? { channelId } : {}),
                    data: {
                      ...(notif.data_json || {}),
                      type: notif.type,
                      id: notif.id,
                      notificationId: notif.id,
                      channelId,
                    },
                  },
                  trigger: null,
                });
              }

              // Mark as read on server so it is never re-fetched on app open or next sync
              ApiConfig.authorizedFetch(`/notifications/read/${encodeURIComponent(notif.id)}`, {
                method: 'PATCH',
              }, { overrideUserId: userId }).catch(() => {});
            }
          }

          if (seenChanged) {
            await AsyncStorage.setItem(
              `@ahtri_seen_notif_ids_${userId}`,
              JSON.stringify(Array.from(seenIds).slice(-300)),
            );
          }
        }
      }
    } catch (err: any) {
      console.warn('[BackgroundSync] Error syncing notifications:', err?.message);
    }

    return foundNewData
      ? BackgroundFetch.BackgroundFetchResult.NewData
      : BackgroundFetch.BackgroundFetchResult.NoData;
  } catch {
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

/**
 * Register background fetch task with Android WorkManager / iOS BackgroundFetch
 */
export async function registerBackgroundSyncAsync(): Promise<void> {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK_NAME);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK_NAME, {
        minimumInterval: 60 * 15, // 15 minutes minimum per Android WorkManager spec
        stopOnTerminate: false, // Resume even if app process terminates
        startOnBoot: true, // Resume on device boot
      });
      console.log('[BackgroundSync] Background sync task registered successfully');
    }
  } catch (err: any) {
    console.warn('[BackgroundSync] Could not register background fetch task:', err?.message);
  }
}

/**
 * Unregister background fetch task (e.g. on user logout)
 */
export async function unregisterBackgroundSyncAsync(): Promise<void> {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK_NAME);
    if (isRegistered) {
      await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK_NAME);
      console.log('[BackgroundSync] Background sync task unregistered');
    }
  } catch (err: any) {
    console.warn('[BackgroundSync] Error unregistering background task:', err?.message);
  }
}
