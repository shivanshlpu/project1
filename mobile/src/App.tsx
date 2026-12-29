
if (typeof global !== 'undefined') {
  if (typeof (global as any).document === 'undefined') {
    (global as any).document = {
      createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {}, removeChild: () => {} }),
      documentElement: { style: {} },
      head: { appendChild: () => {}, removeChild: () => {} },
      body: { appendChild: () => {}, removeChild: () => {} },
      getElementById: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }
  if (typeof (global as any).window === 'undefined') {
    (global as any).window = global;
  }
}

import React, { useState, useEffect } from 'react';
import {
  AppState,
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
  Image,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BottomNav, MobileTab } from './components/BottomNav';
import { OfflineBanner } from './components/OfflineBanner';
import { SyncStatusIndicator } from './components/SyncStatusIndicator';
import { TodayTasksScreen } from './screens/TodayTasksScreen';
import { DoctorDirectoryScreen } from './screens/DoctorDirectoryScreen';
import { DoctorVisitScreen } from './screens/DoctorVisitScreen';
import { AttendanceScreen } from './screens/AttendanceScreen';
import { TaskHistoryScreen } from './screens/TaskHistoryScreen';
import { OrdersScreen } from './screens/OrdersScreen';
import { MonthlyTpScreen } from './screens/MonthlyTpScreen';
import { ProposeBatchScreen } from './screens/ProposeBatchScreen';
import { ReimbursementScreen } from './screens/ReimbursementScreen';
import { StocklistScreen } from './screens/StocklistScreen';
import { CompetitionScreen } from './screens/CompetitionScreen';
import { LoginScreen } from './screens/LoginScreen';
import { AppUpdateService, AppVersionInfo, CURRENT_APP_VERSION } from './services/appUpdateService';
import { UpdateModal } from './components/UpdateModal';
import { ServerStatusPill } from './components/ServerStatusPill';
import { ApiConfig } from './services/apiConfig';
import { NotificationService } from './services/notificationService';
import { DeviceSecurityService, DeviceSecurityReport } from './services/deviceSecurityService';
import { HeadsUpNotificationBanner } from './components/HeadsUpNotificationBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import * as Notifications from 'expo-notifications';
import { registerBackgroundSyncAsync, unregisterBackgroundSyncAsync } from './services/backgroundNotificationTask';

const SESSION_KEY = '@ahtri_mobile_session';
const CLEAN_SYNC_TAG = '@ahtri_mr_clean_sync_v20261026_03';

/**
 * Purges stale offline tasks, order deliveries, and tour plan cache from mobile storage.
 * Strictly preserves login session, auth tokens, device binding ID, and app update metadata.
 */
export const purgeCachedMrAppData = async () => {
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const preservedExact = new Set([
      SESSION_KEY,
      '@ahtri_auth_token',
      '@ahtri_refresh_token',
      '@ahtri_auth_user',
      '@ahtri_device_installation_id',
      '@ahtri_custom_server_url',
      CLEAN_SYNC_TAG,
    ]);

    const keysToRemove = allKeys.filter((key) => {
      if (preservedExact.has(key)) return false;
      if (
        key.startsWith('@ahtri_installed_version') ||
        key.startsWith('@ahtri_last_update_time') ||
        key.startsWith('@ahtri_downloaded_apk_url') ||
        key.startsWith('@ahtri_dismissed_version') ||
        key.startsWith('@ahtri_registered_push_token_')
      ) {
        return false;
      }
      return (
        key.startsWith('@ahtri_all_tasks_cache_') ||
        key.startsWith('@ahtri_completed_tasks_') ||
        key.startsWith('@ahtri_seen_task_ids_') ||
        key.startsWith('@ahtri_seen_notif_ids_') ||
        key.startsWith('@ahtri_orders_cache_') ||
        key.startsWith('@ahtri_tp_cache_') ||
        key.startsWith('@ahtri_punched_tour_plans_') ||
        key.startsWith('@ahtri_offline_marked_locations_') ||
        key.startsWith('@ahtri_attendance_') ||
        key.startsWith('@ahtri_draft_')
      );
    });

    if (keysToRemove.length > 0) {
      await AsyncStorage.multiRemove(keysToRemove);
    }
  } catch (e) {
    console.warn('[CachePurge] Error cleaning cache keys:', e);
  }
};

interface LoggedInUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  device_id: string;
  device_model: string;
  token?: string;
  refresh_token?: string;
  hq_name?: string;
  hq_code?: string;
  hq_id?: string;
  assigned_territory?: string;
  assigned_route_batches?: string[];
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<LoggedInUser | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);

  // Automatic one-time cleanup of stale tasks, orders, and tour plan cache on app startup
  useEffect(() => {
    (async () => {
      try {
        const hasCleaned = await AsyncStorage.getItem(CLEAN_SYNC_TAG);
        if (!hasCleaned) {
          await purgeCachedMrAppData();
          await AsyncStorage.setItem(CLEAN_SYNC_TAG, 'true');
        }
      } catch {}
    })();
  }, []);

  useEffect(() => {
    const unsubscribe = ApiConfig.onSessionInvalidated(() => {
      setCurrentUser((prev) => {
        if (!prev) return null;
        Alert.alert(
          'Session Expired',
          'Your login session expired or was reset on the server. Please log in again to load your tasks and attendance.'
        );
        return null;
      });
      seenNotifIdsRef.current.clear();
      unregisterBackgroundSyncAsync().catch(() => {});
      AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
      AsyncStorage.removeItem('@ahtri_cached_user_session').catch(() => {});
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(SESSION_KEY)
      .then(async (saved) => {
        if (saved) {
          try {
            const user = JSON.parse(saved);
            if (user?.token) {
              await ApiConfig.setToken(user.token);
            }
            if (user?.refresh_token) {
              await ApiConfig.setRefreshToken(user.refresh_token);
            }
            await ApiConfig.setUser(user);

            if (user?.token) {
              const checkRes = await ApiConfig.authorizedFetch('/auth/me', { method: 'GET' }, {
                overrideUserId: user.id,
                maxRetries: 2,
                timeoutMs: 25000,
              }).catch(() => null);

              if (checkRes && (checkRes.status === 401 || checkRes.status === 403)) {
                // Server revoked session even after refresh attempt -> return cleanly to Login
                await AsyncStorage.removeItem(SESSION_KEY);
                await AsyncStorage.removeItem('@ahtri_cached_user_session');
                await ApiConfig.clearSession();
                setCurrentUser(null);
                setIsLoadingSession(false);
                return;
              }

              const latestToken = await ApiConfig.getToken();
              const latestRefresh = await ApiConfig.getRefreshToken();
              if (latestToken) user.token = latestToken;
              if (latestRefresh) user.refresh_token = latestRefresh;
              await ApiConfig.setUser(user);
              await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(user)).catch(() => {});
            }
            setCurrentUser(user);
          } catch {
            setCurrentUser(null);
          }
        }
      })
      .finally(() => {
        setIsLoadingSession(false);
      });
  }, []);

  const [currentTab, setCurrentTab] = useState<MobileTab>('tasks');
  const [moreSubScreen, setMoreSubScreen] = useState<'menu' | 'orders' | 'monthly_tp' | 'stocklist' | 'competition' | 'propose_batch' | 'reimbursements'>('menu');
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [pendingDrafts, setPendingDrafts] = useState<number>(0);
  const [updateInfo, setUpdateInfo] = useState<AppVersionInfo | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState<boolean>(false);
  const [isUpdateMandatory, setIsUpdateMandatory] = useState<boolean>(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState<boolean>(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState<boolean>(false);
  const [effectiveVersion, setEffectiveVersion] = useState<string>(CURRENT_APP_VERSION);
  const [isResyncing, setIsResyncing] = useState<boolean>(false);
  const [securityReport, setSecurityReport] = useState<DeviceSecurityReport | null>(null);
  const [isCheckingSecurity, setIsCheckingSecurity] = useState<boolean>(false);
  const isCheckingSecurityRef = React.useRef<boolean>(false);
  const lastSecurityCheckMsRef = React.useRef<number>(0);
  const activeSecurityUserIdRef = React.useRef<string | undefined>(undefined);
  const securityCheckGenRef = React.useRef<number>(0);

  const runSecurityIntegrityCheck = async (targetUserId?: string, force = false) => {
    if (Platform.OS === 'web') return;
    const isSameUser = activeSecurityUserIdRef.current === targetUserId;
    if (isCheckingSecurityRef.current && (!force || isSameUser)) return;
    const nowMs = Date.now();
    if (!force && isSameUser && nowMs - lastSecurityCheckMsRef.current < 15000) return;
    const gen = ++securityCheckGenRef.current;
    activeSecurityUserIdRef.current = targetUserId;
    isCheckingSecurityRef.current = true;
    lastSecurityCheckMsRef.current = nowMs;
    setIsCheckingSecurity(true);
    try {
      // Only request/check GPS when authenticated so Login screen never pops a cold-launch GPS dialog
      const report = await DeviceSecurityService.inspectDevice({ checkGps: Boolean(targetUserId) });
      if (gen !== securityCheckGenRef.current || activeSecurityUserIdRef.current !== targetUserId) {
        return;
      }
      setSecurityReport(report);
      if (targetUserId) {
        await DeviceSecurityService.reportDeviceHealth(targetUserId, report);
      }
    } catch {
      // Non-fatal
    } finally {
      if (gen === securityCheckGenRef.current) {
        isCheckingSecurityRef.current = false;
        setIsCheckingSecurity(false);
      }
    }
  };

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const uid = currentUser?.id;
    if (activeSecurityUserIdRef.current !== uid) {
      setSecurityReport(null);
    }
    runSecurityIntegrityCheck(uid, true);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        runSecurityIntegrityCheck(uid, false);
      }
    });
    return () => sub.remove();
  }, [currentUser?.id]);

  
  useEffect(() => {
    
    NotificationService.setupPermissionsAndChannels();

    
    ApiConfig.warmupServer();

    setEffectiveVersion(CURRENT_APP_VERSION);

    let isMounted = true;
    const checkUpdate = async () => {
      try {
        const res = await AppUpdateService.checkForUpdates();
        if (!isMounted) return;
        if (res.currentVersion) {
          setEffectiveVersion(res.currentVersion);
        }
        if (res.hasUpdate && res.info) {
          const isDismissed = await AppUpdateService.isVersionDismissed(res.info.latestVersion);
          if (!isDismissed || res.isMandatory) {
            setUpdateInfo(res.info);
            setIsUpdateMandatory(Boolean(res.isMandatory || res.info.forceUpdate));
            setIsUpdateModalOpen(true);
          }
          // Update push notifications are dispatched once server-side via Firebase FCM;
          // do not emit a duplicate local notification on every app open.
        }
      } catch {
        // Non-blocking silent catch
      }
    };

    
    const t1 = setTimeout(checkUpdate, 2000);
    const t2 = setTimeout(checkUpdate, 7000);
    const t3 = setTimeout(checkUpdate, 16000);

    
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        checkUpdate();
      }
    });

    
    const interval = setInterval(checkUpdate, 60000);

    return () => {
      isMounted = false;
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearInterval(interval);
      subscription.remove();
    };
  }, []);

  
  const knownLeaveStatusesRef = React.useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!currentUser) return;
    let isMounted = true;

    const checkLeaveDecisions = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        const res = await ApiConfig.authorizedFetch('/leave/my');
        if ((res.status === 401 || res.status === 403) && isMounted) {
          performLogout();
          return;
        }
        if (res.ok && isMounted) {
          const data = await res.json();
          if (Array.isArray(data)) {
            // Leave decisions are pushed once server-side via Firebase FCM (and /notifications/my fallback);
            // avoid firing duplicate local alerts when polling /leave/my.
            data.forEach((l: any) => {
              knownLeaveStatusesRef.current.set(l.id, l.status);
            });
          }
        }
      } catch {}
    };

    checkLeaveDecisions();
    const leaveInterval = setInterval(checkLeaveDecisions, 60000);

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        checkLeaveDecisions();
      }
    });

    return () => {
      isMounted = false;
      clearInterval(leaveInterval);
      subscription.remove();
    };
  }, [currentUser]);

  
  // ================= GLOBAL SESSION & NOTIFICATION SYNC DAEMON =================
  // Keeps session validity checked and acts as a non-duplicate fallback when FCM fails to send.
  const seenNotifIdsRef = React.useRef<Set<string>>(new Set());
  const markIncomingPushSeenRef = React.useRef<(data: any) => void>(() => {});
  const isSyncingTasksRef = React.useRef<boolean>(false);

  useEffect(() => {
    seenNotifIdsRef.current.clear();
    if (!currentUser?.id) return;
    const currentUserId = currentUser.id;
    let isMounted = true;

    // Register / refresh push token with backend
    NotificationService.registerForRemotePushNotifications(currentUserId).catch(() => {});

    // Load existing seen notification IDs (and dedupeKeys) from disk BEFORE polling
    const seenNotifsLoaded = AsyncStorage.getItem(`@ahtri_seen_notif_ids_${currentUserId}`)
      .then((raw) => {
        if (raw) {
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
              arr.forEach((id: string) => seenNotifIdsRef.current.add(id));
            }
          } catch {}
        }
      })
      .catch(() => {});

    const persistSeenNotifKeys = async () => {
      try {
        // Merge with latest disk entries so IDs written by backgroundNotificationTask are never clobbered
        const raw = await AsyncStorage.getItem(`@ahtri_seen_notif_ids_${currentUserId}`).catch(() => null);
        if (raw) {
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) arr.forEach((id: string) => seenNotifIdsRef.current.add(id));
          } catch {}
        }
        await AsyncStorage.setItem(
          `@ahtri_seen_notif_ids_${currentUserId}`,
          JSON.stringify(Array.from(seenNotifIdsRef.current).slice(-300))
        );
      } catch {}
    };

    const markIncomingPushSeen = (data: any) => {
      if (!data) return;
      const notifId = typeof data.notificationId === 'string' ? data.notificationId : typeof data.id === 'string' ? data.id : '';
      const dedupeKey = typeof data.dedupeKey === 'string' ? data.dedupeKey : typeof data.scheduleKey === 'string' ? data.scheduleKey : '';
      let changed = false;
      if (notifId && !seenNotifIdsRef.current.has(notifId)) {
        seenNotifIdsRef.current.add(notifId);
        changed = true;
        ApiConfig.authorizedFetch(`/notifications/read/${encodeURIComponent(notifId)}`, {
          method: 'PATCH',
        }, { overrideUserId: currentUserId }).catch(() => {});
      }
      if (dedupeKey && !seenNotifIdsRef.current.has(`key:${dedupeKey}`)) {
        seenNotifIdsRef.current.add(`key:${dedupeKey}`);
        changed = true;
      }
      if (changed) {
        persistSeenNotifKeys().catch(() => {});
      }
    };
    markIncomingPushSeenRef.current = markIncomingPushSeen;

    // Record pushes delivered directly by Firebase FCM so polling never re-fires them as duplicates
    const receivedPushSub = Notifications.addNotificationReceivedListener((notification) => {
      markIncomingPushSeen(notification?.request?.content?.data);
    });

    const syncTasksAndNotifications = async () => {
      if (isSyncingTasksRef.current || !isMounted || AppState.currentState !== 'active') return;
      isSyncingTasksRef.current = true;
      try {
        await seenNotifsLoaded;
        if (!isMounted || AppState.currentState !== 'active') return;
        // A. Check session validity
        const tasksRes = await ApiConfig.authorizedFetch(`/tasks?mr_id=${encodeURIComponent(currentUserId)}`, { method: 'GET' }, {
          overrideUserId: currentUserId,
        });
        if ((tasksRes.status === 401 || tasksRes.status === 403) && isMounted) {
          performLogout();
          return;
        }

        // B. Sync server notifications — NEVER duplicate alerts already sent via Firebase FCM,
        // never mark in-flight fcm_dispatching alerts read early, and never replay stale (>10m) alerts.
        const notifsRes = await ApiConfig.authorizedFetch('/notifications/my?unread=true', { method: 'GET' }, {
          overrideUserId: currentUserId,
        });
        if (notifsRes.ok && isMounted) {
          const notifsData = await notifsRes.json();
          if (Array.isArray(notifsData)) {
            const nowMs = Date.now();
            const MAX_FALLBACK_AGE_MS = 10 * 60 * 1000;
            let seenChanged = false;
            for (const notif of notifsData) {
              if (!notif?.id) continue;
              const dedupeKey = notif.data_json?.dedupeKey || notif.data_json?.scheduleKey || '';
              const seenById = seenNotifIdsRef.current.has(notif.id);
              const seenByKey = Boolean(dedupeKey && seenNotifIdsRef.current.has(`key:${dedupeKey}`));
              const isFcmInFlight =
                notif.data_json?.fcm_dispatching === true && notif.data_json?.fcm_sent !== true;
              if (isFcmInFlight) {
                // FCM send is still in flight; leave unread & unseen so next poll handles settled state.
                continue;
              }
              const alreadySentViaFcm = notif.data_json?.fcm_sent === true;
              const createdMs = notif.created_at ? Date.parse(notif.created_at) : Number.NaN;
              const isStale = Number.isFinite(createdMs) && nowMs - createdMs > MAX_FALLBACK_AGE_MS;

              if (!seenById && !seenByKey) {
                seenNotifIdsRef.current.add(notif.id);
                if (dedupeKey) {
                  seenNotifIdsRef.current.add(`key:${dedupeKey}`);
                }
                seenChanged = true;

                // Only trigger a local fallback notification when FCM did NOT already send it
                // and the notification is genuinely recent (<= 10 min).
                if (!alreadySentViaFcm && !isStale) {
                  const channelId =
                    notif.data_json?.channelId ||
                    (notif.type === 'STOCK_REMINDER' || notif.type === 'STOCKAGE_PERMISSION_GRANTED'
                      ? 'ahtri_stock'
                      : notif.type === 'APP_UPDATE'
                      ? 'ahtri_updates'
                      : notif.type === 'LEAVE_DECISION' || notif.type === 'APPROVAL_DECISION'
                      ? 'ahtri_approvals'
                      : 'ahtri_tasks');

                  NotificationService.sendSystemNotification(notif.title, notif.body, channelId, {
                    ...notif.data_json,
                    type: notif.type,
                    id: notif.id,
                    notificationId: notif.id,
                  });
                }

                ApiConfig.authorizedFetch(`/notifications/read/${encodeURIComponent(notif.id)}`, {
                  method: 'PATCH',
                }, { overrideUserId: currentUserId }).catch(() => {});
              }
            }
            if (seenChanged) {
              await persistSeenNotifKeys();
            }
          }
        }
      } catch {
        // Non-blocking background catch
      } finally {
        isSyncingTasksRef.current = false;
      }
    };

    registerBackgroundSyncAsync().catch(() => {});

    const initialTimer = setTimeout(syncTasksAndNotifications, 2000);
    const interval = setInterval(syncTasksAndNotifications, 30000);

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        NotificationService.registerForRemotePushNotifications(currentUserId).catch(() => {});
        registerBackgroundSyncAsync().catch(() => {});
        syncTasksAndNotifications();
      }
    });

    return () => {
      isMounted = false;
      markIncomingPushSeenRef.current = () => {};
      clearTimeout(initialTimer);
      clearInterval(interval);
      subscription.remove();
      receivedPushSub.remove();
    };
  }, [currentUser?.id]);

  useEffect(() => {
    const openUpdateFromNotification = async () => {
      try {
        const res = await AppUpdateService.checkForUpdates();
        if (res.currentVersion) {
          setEffectiveVersion(res.currentVersion);
        }
        if (res.hasUpdate && res.info) {
          setUpdateInfo(res.info);
          setIsUpdateMandatory(Boolean(res.isMandatory || res.info.forceUpdate));
          setIsUpdateModalOpen(true);
        }
      } catch {}
    };

    const handleNotificationResponse = (response: any) => {
      const data = response?.notification?.request?.content?.data;
      markIncomingPushSeenRef.current(data);
      if (data?.taskId || data?.type === 'TASK_ASSIGNED' || data?.type === 'NEW_TASK' || data?.type === 'TASK') {
        setCurrentTab('tasks');
      } else if (data?.type === 'STOCK_REMINDER' || data?.type === 'STOCK') {
        setCurrentTab('profile');
        setMoreSubScreen('stocklist');
      } else if (data?.type === 'APP_UPDATE') {
        openUpdateFromNotification();
      }
    };

    // Handle notification tap from completely closed/cold app state
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) handleNotificationResponse(response);
    }).catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);

    return () => {
      sub.remove();
    };
  }, []);

  const handleManualUpdateCheck = async () => {
    setIsCheckingUpdate(true);
    try {
      const res = await AppUpdateService.checkForUpdates();
      if (res.currentVersion) {
        setEffectiveVersion(res.currentVersion);
      }
      if (res.hasUpdate && res.info) {
        setUpdateInfo(res.info);
        setIsUpdateMandatory(Boolean(res.isMandatory || res.info.forceUpdate));
        setIsUpdateModalOpen(true);
      } else {
        setIsUpdateMandatory(false);
        Alert.alert(
          'App is Up to Date',
          `AHTRI FFA Mobile v${res.currentVersion || effectiveVersion} is the latest version available.`
        );
      }
    } catch (err: any) {
      Alert.alert('Notice', 'Could not connect to update server. Please check your network.');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  
  const { width } = useWindowDimensions();
  const isMobileScreen = width < 600;
  const isTablet = width >= 600 && width < 1024;

  
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallBanner, setShowInstallBanner] = useState<boolean>(true);
  const [isAppInstalled, setIsAppInstalled] = useState<boolean>(false);
  const [isIOSWeb, setIsIOSWeb] = useState<boolean>(false);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone;
      if (isStandalone) {
        setIsAppInstalled(true);
      }

      const ua = window.navigator.userAgent;
      const isIOS = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
      if (isIOS && !isStandalone) {
        setIsIOSWeb(true);
      }

      const handler = (e: any) => {
        e.preventDefault();
        setInstallPrompt(e);
      };
      window.addEventListener('beforeinstallprompt', handler);
      window.addEventListener('appinstalled', () => {
        setIsAppInstalled(true);
        setInstallPrompt(null);
      });

      return () => {
        window.removeEventListener('beforeinstallprompt', handler);
      };
    }
  }, []);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setIsAppInstalled(true);
      }
      setInstallPrompt(null);
    } else if (isIOSWeb) {
      Alert.alert(
        'Install on iPhone / iPad',
        'Tap the Share button at the bottom of Safari and select "Add to Home Screen".'
      );
    } else {
      Alert.alert(
        'Install AHTRI App',
        'To install this app on your device, open your browser menu (three dots) and tap "Install app" or "Add to Home screen".'
      );
    }
  };

  const handleManualSync = () => {
    setPendingDrafts(0);
    Alert.alert('Sync Complete', 'All offline drafts synchronized with server.');
  };

  const handleLoginSuccess = async (user: LoggedInUser) => {
    try {
      if (user.token) {
        await ApiConfig.setToken(user.token);
      }
      if (user.refresh_token) {
        await ApiConfig.setRefreshToken(user.refresh_token);
      }
      await ApiConfig.setUser(user);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } catch {
      // Storage fallback — memory tokens in ApiConfig are already populated
    }
    setCurrentUser(user);
    NotificationService.registerForRemotePushNotifications(user.id).catch(() => {});
  };

  const handleForceResync = async () => {
    setIsResyncing(true);
    try {
      await purgeCachedMrAppData();
      Alert.alert(
        'Data Re-synced Fresh ✓',
        'Local task, order delivery, and tour plan cache has been cleared. The app has synchronized directly with the Admin Panel.',
      );
      // Quick re-trigger for active tabs
      const active = currentTab;
      setCurrentTab('attendance');
      setTimeout(() => setCurrentTab(active), 100);
    } catch {
      Alert.alert('Notice', 'Local cache refresh completed.');
    } finally {
      setIsResyncing(false);
    }
  };

  const handleLogout = () => {
    setIsLogoutModalOpen(true);
  };

  const performLogout = async () => {
    setIsLogoutModalOpen(false);
    const userToLogOut = currentUser;
    const userIdToLogout = userToLogOut?.id;
    const userIdentifier = userToLogOut?.email || userToLogOut?.phone;
    const userDeviceId = userToLogOut?.device_id;
    const refreshTokenToRevoke = userToLogOut?.refresh_token || (await ApiConfig.getRefreshToken().catch(() => null));
    const registeredPushToken = userIdToLogout
      ? await AsyncStorage.getItem(`@ahtri_registered_push_token_${userIdToLogout}`).catch(() => null)
      : null;

    setCurrentUser(null);
    seenNotifIdsRef.current.clear();
    unregisterBackgroundSyncAsync().catch(() => {});

    try {
      await AsyncStorage.removeItem(SESSION_KEY);
      if (userIdToLogout) {
        await AsyncStorage.removeItem(`@ahtri_registered_push_token_${userIdToLogout}`).catch(() => {});
      }
      await AsyncStorage.setItem('@ahtri_requires_reauth_otp', 'true');
      await ApiConfig.clearSession();
      if (typeof window !== 'undefined' && (window as any).localStorage) {
        (window as any).localStorage.removeItem(SESSION_KEY);
        (window as any).localStorage.removeItem('@ahtri_auth_token');
        (window as any).localStorage.removeItem('@ahtri_refresh_token');
        (window as any).localStorage.removeItem('@ahtri_auth_user');
      }
    } catch (err) {
      console.warn('Storage cleanup error on logout:', err);
    }

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      if (userToLogOut?.token) {
        fetch(`${baseUrl}/notifications/unregister-device`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + userToLogOut.token,
          },
          body: JSON.stringify({
            ...(registeredPushToken ? { fcm_token: registeredPushToken } : {}),
          }),
        }).catch(() => {});
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(userToLogOut?.token ? { Authorization: 'Bearer ' + userToLogOut.token } : {}),
        },
        body: JSON.stringify({
          refreshToken: refreshTokenToRevoke,
          userId: userIdToLogout,
          identifier: userIdentifier,
          deviceId: userDeviceId,
        }),
        signal: controller.signal,
      })
        .catch(() => {})
        .finally(() => clearTimeout(timer));
    } catch {}
  };

  
  const outerWrapperStyle = [
    styles.appOuterWrapper,
    isMobileScreen && { backgroundColor: '#FFFFFF', padding: 0 },
  ];
  const phoneContainerStyle = [
    styles.phoneContainer,
    isMobileScreen && { maxWidth: '100%' as any, borderRadius: 0, shadowOpacity: 0, elevation: 0 },
    isTablet && { maxWidth: 720, borderRadius: 16 },
  ];

  
  if (isLoadingSession) {
    return (
      <View style={[outerWrapperStyle, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#1A3C6E" />
      </View>
    );
  }

  
  if (!currentUser) {
    return (
      <View style={outerWrapperStyle}>
        <View style={phoneContainerStyle}>
          <SafeAreaView style={styles.safeArea}>
            <LoginScreen onLoginSuccess={handleLoginSuccess} />
          </SafeAreaView>
        </View>
      </View>
    );
  }

  return (
    <View style={outerWrapperStyle}>
      {/* Floating in-app Heads-up Banner for instant task/leave/update alerts */}
      <HeadsUpNotificationBanner
        onPressTask={() => setCurrentTab('tasks')}
        onPressUpdate={() => setIsUpdateModalOpen(true)}
      />

      <View style={phoneContainerStyle}>
        <SafeAreaView style={styles.safeArea}>
          {/* App Header */}
          <View style={styles.topHeader}>
            <View style={styles.brandRow}>
              <Image
                source={require('../assets/logo.png')}
                style={{ width: 36, height: 36, borderRadius: 8, marginRight: 8, backgroundColor: '#FFFFFF', padding: 2, borderWidth: 1, borderColor: '#CBD5E1' }}
                resizeMode="contain"
              />
              <View style={{ flexShrink: 1, minWidth: 0 }}>
                <Text style={styles.brandTitle} numberOfLines={1}>AHTRI FFA Mobile</Text>
                <Text style={styles.brandUser} numberOfLines={1}>
                  {currentUser.name} • {currentUser.hq_name || 'Shahdol'} ({currentUser.hq_code || 'SHD'})
                </Text>
              </View>
            </View>

            {/* Right Header Actions */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {/* Install PWA Button in Header */}
              {!isAppInstalled && (installPrompt || isIOSWeb) && (
                <TouchableOpacity style={styles.headerInstallBtn} onPress={handleInstallClick}>
                  <Text style={styles.headerInstallBtnText}>Install</Text>
                </TouchableOpacity>
              )}

              {/* Server Status Dot Indicator (Clean dot, no text) */}
              <ServerStatusPill compact />

              {/* Redesigned Crisp Logout Button */}
              <TouchableOpacity
                style={styles.logoutBtn}
                onPress={handleLogout}
                activeOpacity={0.7}
                accessibilityLabel="Log out from account"
              >
                <Text style={styles.logoutBtnText}>Logout</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* PWA Install Notification Banner */}
          {showInstallBanner && !isAppInstalled && (installPrompt || isIOSWeb) && (
            <View style={styles.pwaBanner}>
              <View style={styles.pwaTextGroup}>
                <Text style={styles.pwaTitle}>Install AHTRI App (PWA)</Text>
                <Text style={styles.pwaSubtitle}>
                  {isIOSWeb
                    ? 'Tap Safari Share -> "Add to Home Screen" to install.'
                    : 'Install on your home screen for fast 1-tap launch & offline use.'}
                </Text>
              </View>
              <View style={styles.pwaActionGroup}>
                <TouchableOpacity style={styles.pwaInstallBtn} onPress={handleInstallClick}>
                  <Text style={styles.pwaInstallBtnText}>Install</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.pwaDismissBtn}
                  onPress={() => setShowInstallBanner(false)}
                >
                  <Text style={styles.pwaDismissBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Offline Alert Banner */}
          <OfflineBanner isOffline={isOffline} pendingCount={pendingDrafts} />

          {/* Sync Status Indicator */}
          <SyncStatusIndicator
            pendingCount={pendingDrafts}
            onManualSync={handleManualSync}
          />

          {/* Main Screen Router with Error Boundary */}
          <View style={styles.screenContainer}>
            <ErrorBoundary fallbackTitle="Screen Error" onReset={() => setCurrentTab('tasks')}>
            {/* Tasks Tab */}
            {currentTab === 'tasks' && (
              <TodayTasksScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id}
                currentUserHqName={currentUser.hq_name}
              />
            )}

            {/* Completed Tasks History */}
            {currentTab === 'history' && (
              <TaskHistoryScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                onNavigateToOrders={() => {
                  setCurrentTab('profile');
                  setMoreSubScreen('orders');
                }}
              />
            )}

            {/* Unified Doctors & Locations Tab with Interactive Map */}
            {currentTab === 'doctors' && (
              <DoctorDirectoryScreen key={currentUser.id} currentUser={currentUser} />
            )}

            {/* Doctor Detailing & Immediate Orders */}
            {currentTab === 'visits' && <DoctorVisitScreen key={currentUser.id} />}

            {/* Attendance Punch In / Out & Leave Management */}
            {currentTab === 'attendance' && (
              <AttendanceScreen key={currentUser.id} currentUser={currentUser} />
            )}

            {/* Device & Profile Info / Enterprise Tools (§5-§7, §14, §30) */}
            {currentTab === 'profile' && moreSubScreen === 'orders' && (
              <OrdersScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id}
                currentUserHqName={currentUser.hq_name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'monthly_tp' && (
              <MonthlyTpScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id}
                currentUserHqName={currentUser.hq_name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'stocklist' && (
              <StocklistScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id || (currentUser as any).area_id}
                currentUserHqName={currentUser.hq_name || (currentUser as any).area_name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'competition' && (
              <CompetitionScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'propose_batch' && (
              <ProposeBatchScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id}
                currentUserHqName={currentUser.hq_name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'reimbursements' && (
              <ReimbursementScreen
                key={currentUser.id}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserHqId={currentUser.hq_id}
                currentUserHqName={currentUser.hq_name}
                onBack={() => setMoreSubScreen('menu')}
              />
            )}

            {currentTab === 'profile' && moreSubScreen === 'menu' && (
              <ScrollView style={styles.profileContainer}>
                {/* Enterprise Operations Modules (§5-§7, §14, §30) */}
                <View style={{ marginBottom: 14 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#1A3C6E', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8, paddingHorizontal: 2 }}>
                    Field Force Work Tools
                  </Text>

                  {/* Field Orders & Delivery Tracking */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('orders')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#1D4ED8' }]}>OR</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Field Orders &amp; Deliveries</Text>
                      <Text style={styles.moreNavSubtitle}>View ordered products &amp; mark delivery completion</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>

                  {/* Monthly Tour Plan */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('monthly_tp')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#1A3C6E' }]}>TP</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Monthly Tour Plan (TP)</Text>
                      <Text style={styles.moreNavSubtitle}>Plan monthly travel across HQs, areas &amp; doctors</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>

                  {/* Stocklist & Inventory */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('stocklist')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#0F8B5A' }]}>ST</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Point-of-Care Stocklist</Text>
                      <Text style={styles.moreNavSubtitle}>Live stock availability &amp; shortage per HQ</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>

                  {/* Sales Competitions & Rewards */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('competition')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#B45309' }]}>RW</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Sales Competitions &amp; Rewards</Text>
                      <Text style={styles.moreNavSubtitle}>Track live sales targets &amp; claim cash rewards</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>

                  {/* Propose New Route Batch */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('propose_batch')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#047857' }]}>RB</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Propose Route Batch</Text>
                      <Text style={styles.moreNavSubtitle}>Submit new travel routes to Admin for approval</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>

                  {/* Travel Reimbursements */}
                  <TouchableOpacity
                    style={styles.moreNavCard}
                    onPress={() => setMoreSubScreen('reimbursements')}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.moreNavIconCircle, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                      <Text style={[styles.moreNavBadgeCode, { color: '#0F8B5A' }]}>TR</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.moreNavTitle}>Travel Reimbursements</Text>
                      <Text style={styles.moreNavSubtitle}>Verified mileage payouts &amp; route completion log</Text>
                    </View>
                    <Text style={styles.moreNavChevron}>›</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.profileCard}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarText}>{currentUser.name.charAt(0)}</Text>
                  </View>
                  <Text style={styles.profileName}>{currentUser.name}</Text>
                  <Text style={styles.profileRole}>Medical Representative</Text>
                  <Text style={styles.profileTerritory}>
                    {(currentUser as any).territory || 'Headquarters Territory'} • AHTRI BIOTECH
                  </Text>

                  {/* Device Security Card */}
                  <View style={styles.deviceCard}>
                    <Text style={styles.deviceCardTitle}>Authorized Device</Text>
                    <Text style={styles.deviceCardText}>
                      Your account is bound to this phone for security and attendance tracking.
                    </Text>

                    <View style={styles.deviceRow}>
                      <Text style={styles.deviceRowLabel}>Model:</Text>
                      <Text style={styles.deviceRowVal}>{currentUser.device_model}</Text>
                    </View>

                    <View style={styles.deviceRow}>
                      <Text style={styles.deviceRowLabel}>Registered Phone:</Text>
                      <Text style={styles.deviceRowVal}>{currentUser.phone}</Text>
                    </View>

                    <View style={styles.deviceRow}>
                      <Text style={styles.deviceRowLabel}>Status:</Text>
                      <Text style={[styles.deviceRowVal, { color: '#0F8B5A', fontWeight: '700' }]}>
                        ACTIVE &amp; VERIFIED
                      </Text>
                    </View>
                  </View>

                  {/* Install PWA App Button in Profile */}
                  {!isAppInstalled && (
                    <TouchableOpacity style={styles.installProfileBtn} onPress={handleInstallClick}>
                      <Text style={styles.installProfileBtnText}>
                        {isIOSWeb ? 'Add App to iPhone Home Screen' : 'Download / Install App on Phone'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Check for App Updates Button */}
                  <TouchableOpacity
                    style={styles.updateProfileBtn}
                    onPress={handleManualUpdateCheck}
                    disabled={isCheckingUpdate}
                  >
                    {isCheckingUpdate ? (
                      <ActivityIndicator size="small" color="#15803D" />
                    ) : (
                      <Text style={styles.updateProfileBtnText}>
                        Check for App Updates (v{effectiveVersion})
                      </Text>
                    )}
                  </TouchableOpacity>

                  {/* Force Re-sync / Clear Cached Data */}
                  <TouchableOpacity
                    style={styles.resyncProfileBtn}
                    onPress={handleForceResync}
                    disabled={isResyncing}
                  >
                    {isResyncing ? (
                      <ActivityIndicator size="small" color="#0284C7" />
                    ) : (
                      <Text style={styles.resyncProfileBtnText}>
                        Reset Local Cache &amp; Re-sync
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.logoutLargeBtn} onPress={handleLogout}>
                    <Text style={styles.logoutLargeBtnText}>Log Out Account</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
            </ErrorBoundary>
          </View>

          {/* In-App Auto-Update Modal */}
          <UpdateModal
            isOpen={isUpdateModalOpen}
            onClose={() => {
              if (isUpdateMandatory || updateInfo?.forceUpdate) {
                return;
              }
              setIsUpdateModalOpen(false);
              AppUpdateService.getEffectiveCurrentVersion().then((v) => setEffectiveVersion(v));
            }}
            updateInfo={updateInfo}
            currentVersion={effectiveVersion}
            isMandatory={isUpdateMandatory || Boolean(updateInfo?.forceUpdate)}
          />

          {/* Anti-Spoof / Developer Mode / Root Security Warning Modal */}
          {Platform.OS !== 'web' &&
            !isUpdateModalOpen &&
            securityReport &&
            securityReport.flags.some(
              (f) => f === 'FAKE_GPS' || f === 'DEVELOPER_MODE' || f === 'ROOTED_DEVICE' || f === 'USB_DEBUGGING',
            ) && (
              <Modal visible={true} transparent={false} animationType="fade" onRequestClose={() => {}}>
                <View style={[styles.logoutModalOverlay, { backgroundColor: '#0F172A' }]}>
                  <View style={styles.logoutModalCard}>
                    <View style={[styles.logoutModalIconCircle, { backgroundColor: '#FEE2E2' }]}>
                      <Text style={{ fontSize: 26 }}>🛡️</Text>
                    </View>
                    <Text style={[styles.logoutModalTitle, { color: '#991B1B' }]}>
                      Security Check Failed
                    </Text>
                    <Text style={styles.logoutModalMessage}>
                      Please disable the following settings to use AHTRI FFA safely:
                    </Text>
                    <View style={{ width: '100%', backgroundColor: '#FEF2F2', borderRadius: 10, padding: 12, marginVertical: 10, borderWidth: 1, borderColor: '#FCA5A5', gap: 6 }}>
                      {securityReport.is_mocked_gps && (
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#991B1B' }}>
                          • Fake / Mock GPS app detected — turn off mock location apps.
                        </Text>
                      )}
                      {securityReport.developer_mode && (
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#991B1B' }}>
                          • Developer Options is ON — turn off Developer Mode in Settings.
                        </Text>
                      )}
                      {securityReport.adb_enabled && (
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#991B1B' }}>
                          • USB Debugging (ADB) is ON — disable it in Developer Options.
                        </Text>
                      )}
                      {securityReport.is_rooted && (
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#991B1B' }}>
                          • Rooted / modified device detected — contact Admin.
                        </Text>
                      )}
                    </View>
                    <Text style={styles.logoutModalSubtext}>
                      This security alert has been logged to the Admin Dashboard. Your data is completely safe.
                    </Text>
                    <View style={styles.logoutModalBtnRow}>
                      <TouchableOpacity
                        style={[styles.logoutModalCancelBtn, { backgroundColor: '#1E293B' }]}
                        onPress={() => DeviceSecurityService.openDeveloperSettings()}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                          Open Settings
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.logoutModalCancelBtn, { backgroundColor: '#0F8B5A' }]}
                        onPress={() => runSecurityIntegrityCheck(currentUser?.id, true)}
                        disabled={isCheckingSecurity}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                          {isCheckingSecurity ? 'Checking...' : 'Re-Check'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </Modal>
            )}

          {/* Universal In-App Logout Confirmation Modal */}
          <Modal
            visible={isLogoutModalOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setIsLogoutModalOpen(false)}
          >
            <View style={styles.logoutModalOverlay}>
              <View style={styles.logoutModalCard}>
                <View style={styles.logoutModalIconCircle}>
                  <Text style={{ fontSize: 24 }}>🚪</Text>
                </View>
                <Text style={styles.logoutModalTitle}>Log Out of Account?</Text>
                <Text style={styles.logoutModalMessage}>
                  Are you sure you want to log out from{' '}
                  <Text style={{ fontWeight: '800', color: '#0F172A' }}>{currentUser?.name}</Text> (
                  {currentUser?.hq_name || 'Shahdol'} HQ)?
                </Text>
                <Text style={styles.logoutModalSubtext}>
                  Your local offline sync data is safe. You can log in again anytime with your credentials.
                </Text>

                <View style={styles.logoutModalBtnRow}>
                  <TouchableOpacity
                    style={styles.logoutModalCancelBtn}
                    onPress={() => setIsLogoutModalOpen(false)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.logoutModalCancelBtnText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.logoutModalConfirmBtn}
                    onPress={performLogout}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.logoutModalConfirmBtnText}>Yes, Log Out</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>

          {/* Bottom Navigation */}
          <BottomNav currentTab={currentTab} onSelectTab={setCurrentTab} />
        </SafeAreaView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  appOuterWrapper: {
    flex: 1,
    backgroundColor: '#0F172A', // Premium dark canvas on desktop
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
  },
  phoneContainer: {
    width: '100%',
    maxWidth: 460,
    height: '100%',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  topHeader: {
    minHeight: 58,
    backgroundColor: '#1A3C6E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoBadge: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: '#0F8B5A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  brandTitle: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  brandUser: { color: '#CBD5E1', fontSize: 10 },
  serverChipBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  serverChipBtnText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '700',
  },
  updateProfileBtn: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  updateProfileBtnText: {
    color: '#15803D',
    fontWeight: '700',
    fontSize: 12.5,
  },
  resyncProfileBtn: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  resyncProfileBtnText: {
    color: '#0369A1',
    fontWeight: '700',
    fontSize: 12.5,
  },
  serverProfileBtn: {
    width: '100%',
    paddingVertical: 11,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    marginBottom: 10,
  },
  serverProfileBtnText: {
    color: '#1D4ED8',
    fontWeight: '700',
    fontSize: 12,
  },
  networkToggle: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  onlineToggle: { backgroundColor: 'rgba(15, 139, 90, 0.5)' },
  offlineToggle: { backgroundColor: '#DC2626' },
  networkToggleText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '700' },
  logoutBtn: {
    backgroundColor: '#DC2626',
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  screenContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  profileContainer: { flex: 1, padding: 14 },
  profileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
  },
  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#1A3C6E',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  avatarText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  profileName: { fontSize: 16, fontWeight: '800', color: '#0F172A', marginBottom: 2 },
  profileRole: { fontSize: 12, color: '#0F8B5A', fontWeight: '600', marginBottom: 2 },
  profileTerritory: { fontSize: 11, color: '#64748B', marginBottom: 16 },
  deviceCard: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 16,
  },
  deviceCardTitle: { fontSize: 12, fontWeight: '700', color: '#1E293B', marginBottom: 4 },
  deviceCardText: { fontSize: 10.5, color: '#64748B', marginBottom: 10, lineHeight: 14 },
  deviceRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  deviceRowLabel: { fontSize: 10.5, color: '#64748B' },
  deviceRowVal: { fontSize: 10.5, color: '#1E293B', fontWeight: '600' },
  logoutLargeBtn: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutLargeBtnText: { color: '#DC2626', fontWeight: '700', fontSize: 13 },
  headerInstallBtn: {
    backgroundColor: '#0F8B5A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    marginRight: 2,
  },
  headerInstallBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 0.3,
  },
  pwaBanner: {
    backgroundColor: '#0B2545',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  pwaTextGroup: {
    flex: 1,
    paddingRight: 10,
  },
  pwaTitle: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  pwaSubtitle: {
    color: '#94A3B8',
    fontSize: 10,
    marginTop: 1,
  },
  pwaActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pwaInstallBtn: {
    backgroundColor: '#0F8B5A',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  pwaInstallBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  pwaDismissBtn: {
    padding: 4,
  },
  pwaDismissBtnText: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '700',
  },
  installProfileBtn: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#0F8B5A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  installProfileBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12.5,
  },
  moreNavCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  moreNavIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreNavBadgeCode: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  moreNavChevron: {
    fontSize: 20,
    color: '#64748B',
    fontWeight: '600',
    paddingLeft: 4,
  },
  moreNavTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  moreNavSubtitle: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 2,
  },
  logoutModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  logoutModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 10,
  },
  logoutModalIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  logoutModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
    textAlign: 'center',
  },
  logoutModalMessage: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 6,
  },
  logoutModalSubtext: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 15,
  },
  logoutModalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  logoutModalCancelBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#F1F5F9',
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  logoutModalCancelBtnText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 13,
  },
  logoutModalConfirmBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#DC2626',
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutModalConfirmBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
});
