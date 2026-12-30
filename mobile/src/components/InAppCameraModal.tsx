import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Camera, CameraType, FlashMode } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { captureRef } from 'react-native-view-shot';
import { CameraService, PhotoResult } from '../services/cameraService';
import { DeviceSecurityService } from '../services/deviceSecurityService';
import { LocationCoords, LocationService } from '../services/locationService';
import {
  canProceedWithGps,
  createRequestGuard,
  formatIstStamp,
  getStampBadgeLabel,
  hasValidGpsFix,
} from './inAppCameraUtils';

export interface CapturedGeoPhoto extends PhotoResult {
  latitude?: number;
  longitude?: number;
  accuracy?: number | null;
  is_mocked?: boolean;
  captured_at: string;
  location_label?: string;
  photo_source: 'LIVE_IN_APP_CAMERA';
  stamped?: boolean;
}

interface InAppCameraModalProps {
  visible: boolean;
  onClose: () => void;
  onCapture: (photo: CapturedGeoPhoto) => void;
  initialFacing?: 'front' | 'back';
  title?: string;
  subtitle?: string;
  userId?: string;
  userName?: string;
  locationHint?: string;
  targetWidth?: number;
  requireGps?: boolean;
}

export const InAppCameraModal: React.FC<InAppCameraModalProps> = ({
  visible,
  onClose,
  onCapture,
  initialFacing = 'front',
  title = 'Live Geotagged Camera',
  subtitle,
  userId,
  userName,
  locationHint,
  targetWidth = 540,
  requireGps = true,
}) => {
  const cameraRef = useRef<Camera | null>(null);
  const stampRef = useRef<View | null>(null);
  const mountedRef = useRef(true);
  const sessionGuardRef = useRef(createRequestGuard());
  const gpsGuardRef = useRef(createRequestGuard());

  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [permissionStatusText, setPermissionStatusText] = useState<string>('checking');
  const [errorStage, setErrorStage] = useState<string | null>(null);
  const userIdRef = useRef<string | undefined>(userId);
  const permissionStatusRef = useRef<string>('checking');
  const permissionBlockedRef = useRef<boolean>(false);
  const reportedErrorClearedRef = useRef<boolean>(false);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const updatePermissionMeta = (statusText: string, blocked: boolean) => {
    permissionStatusRef.current = statusText;
    permissionBlockedRef.current = blocked;
    setPermissionStatusText(statusText);
    setPermissionBlocked(blocked);
  };
  const [facing, setFacing] = useState<CameraType>(
    initialFacing === 'back' ? CameraType.back : CameraType.front,
  );
  const [flash, setFlash] = useState<FlashMode>(FlashMode.off);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraKey, setCameraKey] = useState(0);

  const [isCapturing, setIsCapturing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<Date | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);

  const [gpsCoords, setGpsCoords] = useState<LocationCoords | null>(null);
  const gpsCoordsRef = useRef<LocationCoords | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [addressLabel, setAddressLabel] = useState<string>('');
  const addressLabelRef = useRef<string>('');
  const geocodedKeyRef = useRef<string>('');

  const updateGpsCoords = (coords: LocationCoords | null) => {
    gpsCoordsRef.current = coords;
    setGpsCoords(coords);
  };

  const resolveAddressInBackground = (
    coords: LocationCoords,
    activeSessionId: number,
    reqId?: number,
  ) => {
    if (Platform.OS === 'web') return;
    const coordKey = `${activeSessionId}:${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`;
    if (geocodedKeyRef.current === coordKey && addressLabelRef.current) {
      return;
    }
    geocodedKeyRef.current = coordKey;
    Location.reverseGeocodeAsync({
      latitude: coords.latitude,
      longitude: coords.longitude,
    })
      .then((results) => {
        if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
          return;
        }
        if (reqId !== undefined && !gpsGuardRef.current.isCurrent(reqId)) {
          return;
        }
        if (Array.isArray(results) && results.length > 0) {
          const r = results[0];
          const parts = [r.name, r.street, r.district || r.subregion, r.city || r.region]
            .filter((p): p is string => Boolean(p && p.trim()))
            .filter((val, idx, arr) => arr.indexOf(val) === idx);
          if (parts.length > 0) {
            const label = parts.slice(0, 3).join(', ').slice(0, 255);
            addressLabelRef.current = label;
            setAddressLabel(label);
          }
        }
      })
      .catch(() => {
        // Offline or geocoder unavailable — fall back cleanly to coordinates
      });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionGuardRef.current.invalidate();
      gpsGuardRef.current.invalidate();
    };
  }, []);

  const fetchLiveGpsAndAddress = async (
    sessionId = sessionGuardRef.current.next(),
    options?: { forceFresh?: boolean },
  ) => {
    // Keep sessionId consistent with the caller when invoked from an active session
    const activeSessionId = sessionId;
    const reqId = gpsGuardRef.current.next();
    if (mountedRef.current && sessionGuardRef.current.isCurrent(activeSessionId)) {
      setGpsLoading(true);
    }
    try {
      const coords = await LocationService.getCurrentLocation({
        timeoutMs: 8000,
        targetAccuracy: 25,
        ...(options?.forceFresh ? { maxAgeMs: 0, forceFresh: true } : {}),
      });
      if (
        !mountedRef.current ||
        !sessionGuardRef.current.isCurrent(activeSessionId) ||
        !gpsGuardRef.current.isCurrent(reqId)
      ) {
        return;
      }
      if (hasValidGpsFix(coords) && coords) {
        updateGpsCoords(coords);
        setGpsLoading(false);
        resolveAddressInBackground(coords, activeSessionId, reqId);
      }
    } catch {
      // Handled by UI state
    } finally {
      if (
        mountedRef.current &&
        sessionGuardRef.current.isCurrent(activeSessionId) &&
        gpsGuardRef.current.isCurrent(reqId)
      ) {
        setGpsLoading(false);
      }
    }
  };

  const activeSessionRef = useRef(0);

  const refreshGpsForCurrentSession = () => {
    fetchLiveGpsAndAddress(activeSessionRef.current, { forceFresh: true });
  };

  useEffect(() => {
    const newSessionId = sessionGuardRef.current.next();
    activeSessionRef.current = newSessionId;
    gpsGuardRef.current.invalidate();

    // Always clear previous session GPS/photo state so stale fixes cannot bleed across opens
    updateGpsCoords(null);
    addressLabelRef.current = '';
    geocodedKeyRef.current = '';
    setAddressLabel('');
    setGpsLoading(false);
    setCapturedUri(null);
    setCapturedAt(null);
    setPreviewLoaded(false);
    setCameraError(null);
    setErrorStage(null);
    setCameraReady(false);
    setHasPermission(null);
    updatePermissionMeta('checking', false);
    reportedErrorClearedRef.current = false;
    setIsCapturing(false);
    setIsSaving(false);

    if (!visible) {
      return;
    }

    setFacing(initialFacing === 'back' ? CameraType.back : CameraType.front);
    setFlash(FlashMode.off);

    let watchActive = true;
    let unsubscribeWatch: (() => void) | null = null;
    LocationService.startWatching((watchCoords) => {
      if (
        !watchActive ||
        !mountedRef.current ||
        !sessionGuardRef.current.isCurrent(newSessionId) ||
        !hasValidGpsFix(watchCoords)
      ) {
        return;
      }
      const ageMs = watchCoords.timestamp ? Date.now() - watchCoords.timestamp : 0;
      if (ageMs >= 30000) return;

      const current = gpsCoordsRef.current;
      const shouldUpdate =
        !current ||
        Boolean(watchCoords.is_mocked) !== Boolean(current.is_mocked) ||
        (watchCoords.accuracy ?? 999) <= (current.accuracy ?? 999) ||
        (watchCoords.timestamp ?? 0) > (current.timestamp ?? 0);

      if (shouldUpdate) {
        updateGpsCoords(watchCoords);
        setGpsLoading(false);
        if (!addressLabelRef.current) {
          resolveAddressInBackground(watchCoords, newSessionId);
        }
      }
    })
      .then((unsub) => {
        if (watchActive && mountedRef.current && sessionGuardRef.current.isCurrent(newSessionId)) {
          unsubscribeWatch = unsub;
        } else {
          unsub();
        }
      })
      .catch(() => {});

    if (Platform.OS === 'web') {
      fetchLiveGpsAndAddress(newSessionId);
      return () => {
        watchActive = false;
        if (unsubscribeWatch) {
          unsubscribeWatch();
          unsubscribeWatch = null;
        }
      };
    }

    const reportDiagnostic = (
      stage: string,
      message: string,
      permStatus: string,
      canAskAgain: boolean,
    ) => {
      DeviceSecurityService.reportCameraError(userIdRef.current, {
        stage,
        message,
        facing: initialFacing,
        permissionStatus: permStatus,
        canAskAgain,
      }).catch(() => {});
    };

    // Only timeout the non-interactive permission status check (NOT the user-facing Allow/Deny prompt)
    let getPermTimedOut = false;
    const getPermTimeout = setTimeout(() => {
      getPermTimedOut = true;
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(newSessionId)) return;
      const msg = 'Unable to read camera permission state on this device.';
      setErrorStage('PERMISSION_TIMEOUT');
      setCameraError(msg);
      updatePermissionMeta('timeout', false);
      setHasPermission(false);
      reportDiagnostic('PERMISSION_TIMEOUT', msg, 'timeout', true);
    }, 6000);

    (async () => {
      try {
        const existing = await Camera.getCameraPermissionsAsync();
        clearTimeout(getPermTimeout);
        if (getPermTimedOut || !mountedRef.current || !sessionGuardRef.current.isCurrent(newSessionId)) {
          return;
        }
        if (existing.status === 'granted') {
          updatePermissionMeta('granted', false);
          setCameraError(null);
          setErrorStage(null);
          setHasPermission(true);
          return;
        }
        // Prompt the user interactively with NO artificial timeout while they read the OS dialog
        const perm = await Camera.requestCameraPermissionsAsync();
        if (!mountedRef.current || !sessionGuardRef.current.isCurrent(newSessionId)) {
          return;
        }
        const statusStr = String(perm.status || 'unknown');
        const blocked = perm.status !== 'granted' && !perm.canAskAgain;
        updatePermissionMeta(statusStr, blocked);
        if (perm.status === 'granted') {
          setCameraError(null);
          setErrorStage(null);
          setHasPermission(true);
        } else {
          setHasPermission(false);
          reportDiagnostic(
            perm.canAskAgain ? 'PERMISSION_DENIED' : 'PERMISSION_BLOCKED',
            `Camera permission status: ${statusStr} (canAskAgain: ${perm.canAskAgain})`,
            statusStr,
            Boolean(perm.canAskAgain),
          );
        }
      } catch (err: any) {
        clearTimeout(getPermTimeout);
        if (!mountedRef.current || !sessionGuardRef.current.isCurrent(newSessionId)) {
          return;
        }
        const msg = err?.message || 'Unable to check camera permission.';
        updatePermissionMeta('error', false);
        setHasPermission(false);
        setErrorStage('PERMISSION_ERROR');
        setCameraError(msg);
        reportDiagnostic('PERMISSION_ERROR', msg, 'error', true);
      }
    })();

    fetchLiveGpsAndAddress(newSessionId);

    return () => {
      watchActive = false;
      if (unsubscribeWatch) {
        unsubscribeWatch();
        unsubscribeWatch = null;
      }
      clearTimeout(getPermTimeout);
    };
  }, [visible, initialFacing]);

  // Watchdog for silent expo-camera hangs (only runs while app is in foreground)
  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;
    if (hasPermission !== true || cameraReady || cameraError || capturedUri) return;
    const activeSessionId = activeSessionRef.current;
    let mountTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (mountTimer) {
        clearTimeout(mountTimer);
        mountTimer = null;
      }
    };

    const startTimer = () => {
      clearTimer();
      if (AppState.currentState !== 'active') return;
      mountTimer = setTimeout(() => {
        if (
          AppState.currentState !== 'active' ||
          !mountedRef.current ||
          !sessionGuardRef.current.isCurrent(activeSessionId)
        ) {
          return;
        }
        const summary = DeviceSecurityService.getDeviceSummary();
        const msg = `In-app camera did not start within 7s on ${summary.device_model} (${summary.os_version}). Tap "Try Back Camera" or "Use Phone Camera" below.`;
        setErrorStage('CAMERA_START_TIMEOUT');
        setCameraError(msg);
        DeviceSecurityService.reportCameraError(userIdRef.current, {
          stage: 'CAMERA_START_TIMEOUT',
          message: 'onCameraReady did not fire within 7s (silent hardware/OEM hang)',
          facing: facing === CameraType.back ? 'back' : 'front',
          permissionStatus: permissionStatusRef.current,
          canAskAgain: !permissionBlockedRef.current,
        }).catch(() => {});
      }, 7000);
    };

    startTimer();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        startTimer();
      } else {
        clearTimer();
      }
    });

    return () => {
      clearTimer();
      sub.remove();
    };
  }, [visible, hasPermission, cameraReady, cameraError, capturedUri, cameraKey, facing]);

  const handleClose = () => {
    if (isSaving) {
      return;
    }
    sessionGuardRef.current.invalidate();
    gpsGuardRef.current.invalidate();
    onClose();
  };

  const handleWebLaunchCamera = () => {
    if (isCapturing || isSaving) return;
    const activeSessionId = activeSessionRef.current;
    const gateBefore = canProceedWithGps(false, gpsCoords);
    if (!gateBefore.ok) {
      Alert.alert(gateBefore.title || 'GPS Location Required', gateBefore.message || 'Please check GPS settings.');
      return;
    }

    // Call captureLivePhoto synchronously from the tap handler so browser user activation stays intact
    setIsCapturing(true);
    CameraService.captureLivePhoto({
      aspect: initialFacing === 'front' ? [4, 4] : [4, 3],
      quality: 0.5,
      allowsEditing: false,
      facingMode: initialFacing === 'back' ? 'environment' : 'user',
    })
      .then(async (photo) => {
        if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
          return;
        }
        if (!photo) {
          return;
        }
        let latestCoords = gpsCoordsRef.current;
        if (!hasValidGpsFix(latestCoords)) {
          latestCoords = await LocationService.getCurrentLocation({
            timeoutMs: 4000,
            targetAccuracy: 50,
          }).catch(() => null);
          if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
            return;
          }
          if (hasValidGpsFix(latestCoords) && latestCoords) {
            updateGpsCoords(latestCoords);
          }
        }
        const gateAfter = canProceedWithGps(requireGps, latestCoords);
        if (!gateAfter.ok) {
          Alert.alert(gateAfter.title || 'GPS Location Required', gateAfter.message || 'Please check GPS settings.');
          return;
        }
        onCapture({
          ...photo,
          latitude: latestCoords?.latitude,
          longitude: latestCoords?.longitude,
          accuracy: latestCoords?.accuracy ?? null,
          is_mocked: Boolean(latestCoords?.is_mocked),
          captured_at: new Date().toISOString(),
          location_label: locationHint ? locationHint.slice(0, 255) : undefined,
          photo_source: 'LIVE_IN_APP_CAMERA',
          stamped: false,
        });
        onClose();
      })
      .finally(() => {
        if (mountedRef.current && sessionGuardRef.current.isCurrent(activeSessionId)) {
          setIsCapturing(false);
        }
      });
  };

  if (!visible) {
    return null;
  }

  const gpsReady = hasValidGpsFix(gpsCoords);
  const gpsBlocked = Boolean(gpsCoords?.is_mocked) || (requireGps && !gpsReady);

  if (Platform.OS === 'web') {
    return (
      <Modal visible={visible} animationType="fade" transparent onRequestClose={handleClose}>
        <SafeAreaView style={styles.webOverlay}>
          <View style={styles.webCard}>
            <Text style={styles.webTitle}>{title}</Text>
            {subtitle ? <Text style={styles.webSubtitle}>{subtitle}</Text> : null}
            <View
              style={[
                styles.gpsStrip,
                styles.webGpsStrip,
                gpsCoords?.is_mocked
                  ? styles.gpsStripDanger
                  : gpsReady
                  ? styles.gpsStripReady
                  : styles.gpsStripPending,
              ]}
            >
              <Text style={styles.gpsStripText} numberOfLines={1}>
                {gpsCoords?.is_mocked
                  ? 'Mock / Fake GPS Detected — Disable to continue'
                  : gpsReady
                  ? `GPS Verified • ±${Math.round(gpsCoords?.accuracy || 10)}m`
                  : gpsLoading
                  ? 'Acquiring live GPS...'
                  : requireGps
                  ? 'Waiting for GPS signal'
                  : 'GPS Optional'}
              </Text>
              <TouchableOpacity
                onPress={refreshGpsForCurrentSession}
                disabled={gpsLoading}
                style={styles.gpsRefreshBtn}
              >
                <Text style={styles.gpsRefreshText}>{gpsLoading ? '...' : 'Refresh'}</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.primaryActionBtn, { width: '100%', alignItems: 'center' }, isCapturing && styles.disabledBtn]}
              onPress={handleWebLaunchCamera}
              disabled={isCapturing}
            >
              {isCapturing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryActionText}>
                  {initialFacing === 'back' ? 'Open Back Camera' : 'Open Camera'}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.retakeBtn, { flex: 0, width: '100%', marginTop: 10 }]}
              onPress={handleClose}
              disabled={isCapturing}
            >
              <Text style={styles.retakeBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  const handleRequestPermissionAgain = async () => {
    const activeSessionId = activeSessionRef.current;
    try {
      const perm = await Camera.requestCameraPermissionsAsync();
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }
      const statusStr = String(perm.status || 'unknown');
      const blocked = perm.status !== 'granted' && !perm.canAskAgain;
      updatePermissionMeta(statusStr, blocked);
      if (perm.status === 'granted') {
        setCameraError(null);
        setErrorStage(null);
        setCameraReady(false);
        setHasPermission(true);
      } else {
        setHasPermission(false);
      }
    } catch (err: any) {
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }
      updatePermissionMeta('error', false);
      setErrorStage('PERMISSION_ERROR');
      setCameraError(err?.message || 'Unable to request camera permission.');
    }
  };

  const handleRetryCamera = () => {
    reportedErrorClearedRef.current = false;
    setCameraError(null);
    setErrorStage(null);
    setCameraReady(false);
    setCameraKey((k) => k + 1);
  };

  const handleTryOtherCamera = () => {
    reportedErrorClearedRef.current = false;
    setFacing((cur) => (cur === CameraType.front ? CameraType.back : CameraType.front));
    setFlash(FlashMode.off);
    setCameraError(null);
    setErrorStage(null);
    setCameraReady(false);
    setCameraKey((k) => k + 1);
  };

  const handleSystemCameraFallback = async () => {
    const activeSessionId = activeSessionRef.current;
    const gate = canProceedWithGps(requireGps, gpsCoordsRef.current);
    if (!gate.ok) {
      Alert.alert(
        gate.title || 'GPS Location Required',
        gate.message || 'Please enable GPS and tap Refresh before taking a fallback photo.',
      );
      return;
    }
    try {
      const photo = await CameraService.captureLivePhoto({
        aspect: facing === CameraType.front ? [4, 4] : [4, 3],
        quality: 0.45,
        allowsEditing: false,
        facingMode: facing === CameraType.back ? 'environment' : 'user',
      });
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId) || !photo) {
        return;
      }
      const latest = gpsCoordsRef.current;
      onCapture({
        ...photo,
        latitude: latest?.latitude,
        longitude: latest?.longitude,
        accuracy: latest?.accuracy ?? null,
        is_mocked: Boolean(latest?.is_mocked),
        captured_at: new Date().toISOString(),
        location_label: (addressLabel || locationHint || '').slice(0, 255) || undefined,
        photo_source: 'LIVE_IN_APP_CAMERA',
        stamped: false,
      });
      onClose();
    } catch (err: any) {
      Alert.alert('System Camera Error', err?.message || 'Unable to launch phone camera app.');
    }
  };

  const handleTakePicture = async () => {
    if (!cameraRef.current || isCapturing) return;
    const gate = canProceedWithGps(requireGps, gpsCoords);
    if (!gate.ok) {
      Alert.alert(gate.title || 'GPS Location Required', gate.message || 'Please check GPS settings.');
      return;
    }

    const activeSessionId = activeSessionRef.current;
    setIsCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({
        quality: 0.72,
        base64: false,
        exif: true,
        skipProcessing: false,
      });
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }
      if (!pic?.uri) {
        Alert.alert('Capture Error', 'Camera returned an empty image. Please tap capture again.');
        return;
      }
      setPreviewLoaded(false);
      setCapturedAt(new Date());
      setCapturedUri(pic.uri);
      if (!gpsCoords && !gpsLoading) {
        refreshGpsForCurrentSession();
      }
    } catch (err: any) {
      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }
      const msg = String(err?.message || err || 'Unable to capture photo.');
      reportedErrorClearedRef.current = false;
      setErrorStage('CAPTURE_ERROR');
      setCameraError(msg);
      DeviceSecurityService.reportCameraError(userIdRef.current, {
        stage: 'CAPTURE_ERROR',
        message: msg,
        facing: facing === CameraType.back ? 'back' : 'front',
        permissionStatus: permissionStatusRef.current,
        canAskAgain: !permissionBlockedRef.current,
      }).catch(() => {});
      Alert.alert('Camera Error', msg);
    } finally {
      if (mountedRef.current && sessionGuardRef.current.isCurrent(activeSessionId)) {
        setIsCapturing(false);
      }
    }
  };

  const handleRetake = () => {
    setCameraReady(false);
    setPreviewLoaded(false);
    setCapturedUri(null);
    setCapturedAt(null);
  };

  const handleConfirmPhoto = async () => {
    if (!capturedUri || isSaving || !previewLoaded) return;
    const gate = canProceedWithGps(requireGps, gpsCoords);
    if (!gate.ok) {
      Alert.alert(gate.title || 'GPS Location Required', gate.message || 'Please check GPS settings.');
      return;
    }

    const activeSessionId = activeSessionRef.current;
    setIsSaving(true);
    try {
      let sourceUri = capturedUri;
      let stampBurned = false;

      // Burn the live geotag stamp directly into the captured JPEG image
      if (stampRef.current) {
        try {
          const stampedUri = await captureRef(stampRef.current, {
            format: 'jpg',
            quality: 0.85,
            result: 'tmpfile',
          });
          if (stampedUri) {
            sourceUri = stampedUri;
            stampBurned = true;
          }
        } catch (stampErr) {
          console.warn('[InAppCameraModal] View-shot stamp fallback to raw photo:', stampErr);
        }
      }

      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }

      const manip = await ImageManipulator.manipulateAsync(
        sourceUri,
        [{ resize: { width: targetWidth } }],
        { compress: 0.45, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );

      if (!mountedRef.current || !sessionGuardRef.current.isCurrent(activeSessionId)) {
        return;
      }

      if (!manip.base64) {
        Alert.alert('Encoding Error', 'Could not prepare the captured photo. Please try again.');
        return;
      }

      const dataUrl = `data:image/jpeg;base64,${manip.base64}`;
      const stampLabel = (addressLabel || locationHint || '').slice(0, 255);
      onCapture({
        uri: dataUrl,
        width: manip.width || targetWidth,
        height: manip.height || targetWidth,
        base64: dataUrl,
        latitude: gpsCoords?.latitude,
        longitude: gpsCoords?.longitude,
        accuracy: gpsCoords?.accuracy ?? null,
        is_mocked: Boolean(gpsCoords?.is_mocked),
        captured_at: (capturedAt || new Date()).toISOString(),
        location_label: stampLabel || undefined,
        photo_source: 'LIVE_IN_APP_CAMERA',
        stamped: stampBurned,
      });
      onClose();
    } catch (err: any) {
      if (mountedRef.current && sessionGuardRef.current.isCurrent(activeSessionId)) {
        Alert.alert('Save Error', err?.message || 'Unable to process photo. Please tap Retake and try again.');
      }
    } finally {
      if (mountedRef.current && sessionGuardRef.current.isCurrent(activeSessionId)) {
        setIsSaving(false);
      }
    }
  };

  const displayAddress = addressLabel || locationHint || (gpsReady ? 'Live Field Location' : 'GPS Location Pending');
  const displayCoords = gpsReady && gpsCoords
    ? `Lat: ${gpsCoords.latitude.toFixed(5)} • Lng: ${gpsCoords.longitude.toFixed(5)}${gpsCoords.accuracy ? ` (±${Math.round(gpsCoords.accuracy)}m)` : ''}`
    : gpsLoading
    ? 'Acquiring live GPS fix...'
    : 'Turn on GPS for coordinates stamp';
  const displayTime = formatIstStamp(capturedAt || new Date());
  const isFrontCamera = facing === CameraType.front;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <SafeAreaView style={styles.root}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
          </View>
          <TouchableOpacity
            onPress={handleClose}
            disabled={isSaving}
            style={[styles.closeBtn, isSaving && styles.disabledBtn]}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.closeBtnText}>Close</Text>
          </TouchableOpacity>
        </View>

        {/* Live GPS Status Strip */}
        <View
          style={[
            styles.gpsStrip,
            gpsCoords?.is_mocked
              ? styles.gpsStripDanger
              : gpsReady
              ? styles.gpsStripReady
              : styles.gpsStripPending,
          ]}
        >
          <Text style={styles.gpsStripText} numberOfLines={1}>
            {gpsCoords?.is_mocked
              ? 'Mock / Fake GPS Detected — Disable to continue'
              : gpsReady
              ? `GPS Verified • ±${Math.round(gpsCoords?.accuracy || 10)}m`
              : gpsLoading
              ? 'Acquiring live GPS...'
              : requireGps
              ? 'GPS required — Waiting for signal'
              : 'GPS Optional'}
          </Text>
          <TouchableOpacity onPress={refreshGpsForCurrentSession} disabled={gpsLoading} style={styles.gpsRefreshBtn}>
            <Text style={styles.gpsRefreshText}>{gpsLoading ? '...' : 'Refresh'}</Text>
          </TouchableOpacity>
        </View>

        {/* Main Camera / Preview Area */}
        <View style={styles.body}>
          {hasPermission === null ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={styles.centerText}>Requesting camera permission...</Text>
            </View>
          ) : hasPermission === false ? (
            <View style={styles.centerBox}>
              <Text style={styles.centerTitle}>Camera Permission Needed</Text>
              <Text style={styles.centerText}>
                Allow Camera access to take live geotagged verification photos directly inside AHTRI FFA.
              </Text>
              {permissionBlocked ? (
                <TouchableOpacity
                  style={styles.primaryActionBtn}
                  onPress={() => Linking.openSettings().catch(() => {})}
                >
                  <Text style={styles.primaryActionText}>Open Phone Settings</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={styles.primaryActionBtn} onPress={handleRequestPermissionAgain}>
                  <Text style={styles.primaryActionText}>Allow Camera</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : capturedUri ? (
            <View style={styles.previewWrap}>
              <View ref={stampRef} collapsable={false} style={styles.stampFrame}>
                <Image
                  source={{ uri: capturedUri }}
                  style={styles.previewImage}
                  resizeMode="cover"
                  onLoad={() => setPreviewLoaded(true)}
                  onError={() => {
                    setPreviewLoaded(false);
                    Alert.alert('Preview Error', 'Could not load the captured photo. Please tap Retake.');
                  }}
                />
                {!previewLoaded && (
                  <View style={styles.cameraLoadingOverlay}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                    <Text style={styles.cameraLoadingText}>Preparing preview...</Text>
                  </View>
                )}
                <View style={styles.stampOverlay}>
                  <View style={styles.stampHeaderRow}>
                    <Text
                      style={[
                        styles.stampBadge,
                        gpsCoords?.is_mocked
                          ? styles.stampBadgeDanger
                          : gpsReady
                          ? undefined
                          : styles.stampBadgePending,
                      ]}
                    >
                      {getStampBadgeLabel(gpsCoords)}
                    </Text>
                    <Text style={styles.stampTime}>{displayTime}</Text>
                  </View>
                  <Text style={styles.stampAddress} numberOfLines={2}>
                    {displayAddress}
                  </Text>
                  <Text style={styles.stampCoords}>{displayCoords}</Text>
                  {userName ? <Text style={styles.stampMeta}>Rep: {userName}</Text> : null}
                </View>
              </View>
            </View>
          ) : cameraError ? (
            <View style={styles.centerBox}>
              <Text style={styles.centerTitle}>Unable to Start Camera</Text>
              <Text style={styles.centerText}>{cameraError}</Text>
              <View style={styles.diagBox}>
                <Text style={styles.diagText}>Stage: {errorStage || 'MOUNT_ERROR'}</Text>
                <Text style={styles.diagText}>
                  Lens: {facing === CameraType.back ? 'Back' : 'Front'} • Permission: {permissionStatusText}
                </Text>
                <Text style={styles.diagText}>
                  Device: {DeviceSecurityService.getDeviceSummary().device_model} ({DeviceSecurityService.getDeviceSummary().os_version})
                </Text>
                <Text style={styles.diagSubText}>Error logged to Admin Dashboard for troubleshooting.</Text>
              </View>
              <TouchableOpacity style={styles.primaryActionBtn} onPress={handleRetryCamera}>
                <Text style={styles.primaryActionText}>Retry In-App Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryActionBtn} onPress={handleTryOtherCamera}>
                <Text style={styles.primaryActionText}>
                  Try {facing === CameraType.front ? 'Back' : 'Front'} Camera
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.fallbackActionBtn} onPress={handleSystemCameraFallback}>
                <Text style={styles.primaryActionText}>Use Phone Camera (Fallback)</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.cameraContainer}>
              <Camera
                key={`cam-${cameraKey}`}
                ref={cameraRef}
                style={styles.camera}
                type={facing}
                flashMode={isFrontCamera ? FlashMode.off : flash}
                ratio="4:3"
                onCameraReady={() => {
                  setCameraReady(true);
                  if (!reportedErrorClearedRef.current && userIdRef.current) {
                    reportedErrorClearedRef.current = true;
                    DeviceSecurityService.clearCameraError(userIdRef.current).catch(() => {});
                  }
                }}
                onMountError={(e: any) => {
                  const msg = e?.message || 'Camera hardware failed to initialize on this device.';
                  setErrorStage('MOUNT_ERROR');
                  setCameraError(msg);
                  reportedErrorClearedRef.current = false;
                  DeviceSecurityService.reportCameraError(userIdRef.current, {
                    stage: 'MOUNT_ERROR',
                    message: msg,
                    facing: facing === CameraType.back ? 'back' : 'front',
                    permissionStatus: permissionStatusRef.current,
                    canAskAgain: !permissionBlockedRef.current,
                  }).catch(() => {});
                }}
              />
              {!cameraReady && (
                <View style={styles.cameraLoadingOverlay}>
                  <ActivityIndicator size="large" color="#FFFFFF" />
                  <Text style={styles.cameraLoadingText}>Starting camera...</Text>
                </View>
              )}
              {/* Live Geotag Watermark Preview */}
              <View style={styles.liveWatermark}>
                <Text style={styles.liveWatermarkText} numberOfLines={1}>
                  {displayAddress}
                </Text>
                <Text style={styles.liveWatermarkSub} numberOfLines={1}>
                  {displayCoords}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Bottom Controls */}
        {hasPermission === true && !cameraError && (
          <View style={styles.controlsBar}>
            {capturedUri ? (
              <View style={styles.previewActions}>
                <TouchableOpacity
                  style={styles.retakeBtn}
                  onPress={handleRetake}
                  disabled={isSaving}
                >
                  <Text style={styles.retakeBtnText}>Retake</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.usePhotoBtn,
                    (isSaving || !previewLoaded || gpsBlocked) && styles.disabledBtn,
                  ]}
                  onPress={handleConfirmPhoto}
                  disabled={isSaving || !previewLoaded || gpsBlocked}
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.usePhotoBtnText}>Use Geotagged Photo</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.shutterRow}>
                <TouchableOpacity
                  style={[styles.sideControlBtn, isFrontCamera && styles.disabledBtn]}
                  disabled={isFrontCamera}
                  onPress={() =>
                    setFlash((f) => (f === FlashMode.off ? FlashMode.on : FlashMode.off))
                  }
                >
                  <Text style={styles.sideControlText}>
                    {isFrontCamera ? 'No Flash' : flash === FlashMode.on ? 'Flash On' : 'Flash Off'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.shutterOuter,
                    (!cameraReady || isCapturing || gpsBlocked) && styles.disabledBtn,
                  ]}
                  onPress={handleTakePicture}
                  disabled={!cameraReady || isCapturing || gpsBlocked}
                >
                  <View style={styles.shutterInner}>
                    {isCapturing ? <ActivityIndicator size="small" color="#0F172A" /> : null}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.sideControlBtn}
                  onPress={() =>
                    setFacing((cur) => {
                      const next = cur === CameraType.front ? CameraType.back : CameraType.front;
                      if (next === CameraType.front) {
                        setFlash(FlashMode.off);
                      }
                      return next;
                    })
                  }
                >
                  <Text style={styles.sideControlText}>Flip</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#020617',
  },
  webOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  webCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#0F172A',
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  webTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 4,
  },
  webSubtitle: {
    color: '#94A3B8',
    fontSize: 12.5,
    marginBottom: 12,
  },
  webGpsStrip: {
    borderRadius: 8,
    marginBottom: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#1E293B',
  },
  closeBtnText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  gpsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  gpsStripReady: {
    backgroundColor: '#064E3B',
  },
  gpsStripPending: {
    backgroundColor: '#78350F',
  },
  gpsStripDanger: {
    backgroundColor: '#7F1D1D',
  },
  gpsStripText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  gpsRefreshBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  gpsRefreshText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: '#020617',
  },
  centerBox: {
    paddingHorizontal: 28,
    alignItems: 'center',
    gap: 12,
  },
  centerTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  centerText: {
    color: '#CBD5E1',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  primaryActionBtn: {
    marginTop: 8,
    backgroundColor: '#0F8B5A',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 10,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryActionBtn: {
    backgroundColor: '#1E40AF',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
  },
  fallbackActionBtn: {
    backgroundColor: '#B45309',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
  },
  diagBox: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    padding: 10,
    gap: 3,
  },
  diagText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontFamily: Platform.OS === 'android' ? 'monospace' : undefined,
  },
  diagSubText: {
    color: '#94A3B8',
    fontSize: 10.5,
    marginTop: 2,
  },
  cameraContainer: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  camera: {
    flex: 1,
  },
  cameraLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2,6,23,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  cameraLoadingText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
  },
  liveWatermark: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(2,6,23,0.68)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  liveWatermarkText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  liveWatermarkSub: {
    color: '#CBD5E1',
    fontSize: 10.5,
    marginTop: 2,
  },
  previewWrap: {
    flex: 1,
    padding: 12,
    justifyContent: 'center',
  },
  stampFrame: {
    width: '100%',
    aspectRatio: 3 / 4,
    maxHeight: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  stampOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(2,6,23,0.78)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(16,185,129,0.65)',
  },
  stampHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    gap: 8,
  },
  stampBadge: {
    color: '#34D399',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  stampBadgePending: {
    color: '#FBBF24',
  },
  stampBadgeDanger: {
    color: '#F87171',
  },
  stampTime: {
    color: '#F1F5F9',
    fontSize: 10,
    fontWeight: '700',
  },
  stampAddress: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  stampCoords: {
    color: '#CBD5E1',
    fontSize: 10.5,
    marginTop: 2,
    fontWeight: '600',
  },
  stampMeta: {
    color: '#94A3B8',
    fontSize: 10,
    marginTop: 2,
    fontWeight: '600',
  },
  controlsBar: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sideControlBtn: {
    minWidth: 76,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    alignItems: 'center',
  },
  sideControlText: {
    color: '#F8FAFC',
    fontSize: 12.5,
    fontWeight: '700',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewActions: {
    flexDirection: 'row',
    gap: 12,
  },
  retakeBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retakeBtnText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  usePhotoBtn: {
    flex: 2,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#0F8B5A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  usePhotoBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  disabledBtn: {
    opacity: 0.5,
  },
});
