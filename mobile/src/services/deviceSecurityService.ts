import * as Device from 'expo-device';
import { Linking, NativeModules, Platform } from 'react-native';
import { ApiConfig } from './apiConfig';
import { LocationService } from './locationService';

export type SecurityIssueFlag =
  | 'DEVELOPER_MODE'
  | 'USB_DEBUGGING'
  | 'FAKE_GPS'
  | 'ROOTED_DEVICE'
  | 'CAMERA_ERROR';

export interface DeviceSecurityReport {
  developer_mode: boolean;
  adb_enabled: boolean;
  is_mocked_gps: boolean;
  is_rooted: boolean;
  is_emulator: boolean;
  flags: SecurityIssueFlag[];
  status: 'VERIFIED' | 'WARNING' | 'CRITICAL';
  device_model: string;
  os_version: string;
  checked_at: string;
  native_module_available: boolean;
}

export interface CameraDiagnosticPayload {
  stage: string;
  message: string;
  facing?: string;
  permissionStatus?: string;
  canAskAgain?: boolean;
  device_model?: string;
  os_version?: string;
}

function getDeviceSummary(): { device_model: string; os_version: string } {
  const brand = Device.brand || Platform.OS;
  const model = Device.modelName || 'Device';
  const os = Device.osName || (Platform.OS === 'android' ? 'Android' : Platform.OS);
  const ver = Device.osVersion || String(Platform.Version || '');
  return {
    device_model: `${brand} ${model}`.trim(),
    os_version: `${os} ${ver}`.trim(),
  };
}

export const DeviceSecurityService = {
  getDeviceSummary,

  async inspectDevice(options?: { checkGps?: boolean }): Promise<DeviceSecurityReport> {
    const checkGps = options?.checkGps !== false;
    const { device_model, os_version } = getDeviceSummary();
    const checked_at = new Date().toISOString();

    let developer_mode = false;
    let adb_enabled = false;
    let is_mocked_gps = false;
    let is_rooted = false;
    let is_emulator = false;
    let native_module_available = false;

    if (Platform.OS === 'android') {
      const nativeMod = NativeModules?.DeviceSecurityModule;
      if (nativeMod && typeof nativeMod.getSecurityStatus === 'function') {
        try {
          const res = await nativeMod.getSecurityStatus();
          native_module_available = true;
          developer_mode = Boolean(res?.developerModeEnabled);
          adb_enabled = Boolean(res?.adbEnabled);
          is_mocked_gps = Boolean(res?.legacyMockLocationEnabled);
          is_rooted = Boolean(res?.isRooted);
          is_emulator = Boolean(res?.isEmulator);
        } catch (err) {
          console.warn('[DeviceSecurity] Native check warning:', err);
        }
      }

      if (!is_rooted) {
        try {
          is_rooted = await Device.isRootedExperimentalAsync();
        } catch {
          // Non-fatal fallback
        }
      }
    } else if (Platform.OS === 'ios') {
      try {
        is_rooted = await Device.isRootedExperimentalAsync();
      } catch {
        // Non-fatal fallback
      }
    }

    if (checkGps && Platform.OS !== 'web') {
      try {
        const coords = await LocationService.getCurrentLocation({
          timeoutMs: 5000,
          targetAccuracy: 100,
        });
        if (coords?.is_mocked) {
          is_mocked_gps = true;
        }
      } catch {
        // Non-blocking
      }
    }

    const flags: SecurityIssueFlag[] = [];
    if (is_mocked_gps) flags.push('FAKE_GPS');
    if (is_rooted) flags.push('ROOTED_DEVICE');
    if (developer_mode) flags.push('DEVELOPER_MODE');
    if (adb_enabled) flags.push('USB_DEBUGGING');

    const status: 'VERIFIED' | 'WARNING' | 'CRITICAL' =
      is_mocked_gps || is_rooted
        ? 'CRITICAL'
        : developer_mode || adb_enabled
        ? 'WARNING'
        : 'VERIFIED';

    return {
      developer_mode,
      adb_enabled,
      is_mocked_gps,
      is_rooted,
      is_emulator,
      flags,
      status,
      device_model,
      os_version,
      checked_at,
      native_module_available,
    };
  },

  async reportDeviceHealth(
    userId: string | undefined,
    report: DeviceSecurityReport,
  ): Promise<void> {
    if (!userId || Platform.OS === 'web') return;
    try {
      await ApiConfig.authorizedFetch(
        '/users/device-health',
        {
          method: 'POST',
          body: JSON.stringify({
            developer_mode: report.developer_mode,
            adb_enabled: report.adb_enabled,
            is_mocked_gps: report.is_mocked_gps,
            is_rooted: report.is_rooted,
            is_emulator: report.is_emulator,
            flags: report.flags,
            status: report.status,
            device_model: report.device_model,
            os_version: report.os_version,
            checked_at: report.checked_at,
          }),
        },
        { overrideUserId: userId },
      );
    } catch {
      // Non-blocking telemetry
    }
  },

  async reportCameraError(
    userId: string | undefined,
    payload: CameraDiagnosticPayload,
  ): Promise<void> {
    if (!userId || Platform.OS === 'web') return;
    try {
      const summary = getDeviceSummary();
      const formatted = `[${payload.stage}] ${payload.message} (${payload.facing || 'unknown'} • perm:${payload.permissionStatus || '?'} • ${payload.device_model || summary.device_model} / ${payload.os_version || summary.os_version})`.slice(0, 500);
      await ApiConfig.authorizedFetch(
        '/users/device-health',
        {
          method: 'POST',
          body: JSON.stringify({
            camera_error: formatted,
            camera_error_at: new Date().toISOString(),
            device_model: payload.device_model || summary.device_model,
            os_version: payload.os_version || summary.os_version,
          }),
        },
        { overrideUserId: userId },
      );
    } catch {
      // Non-blocking telemetry
    }
  },

  async clearCameraError(userId: string | undefined): Promise<void> {
    if (!userId || Platform.OS === 'web') return;
    try {
      await ApiConfig.authorizedFetch(
        '/users/device-health',
        {
          method: 'POST',
          body: JSON.stringify({ clear_camera_error: true }),
        },
        { overrideUserId: userId },
      );
    } catch {
      // Non-blocking telemetry
    }
  },

  async openDeveloperSettings(): Promise<void> {
    try {
      await Linking.openSettings();
    } catch {}
  },
};
