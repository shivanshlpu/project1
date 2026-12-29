const {
  withDangerousMod,
  withMainApplication,
  withAndroidManifest,
  createRunOncePlugin,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MODULE_KT = `package com.ahtri.ffa

import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

class DeviceSecurityModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "DeviceSecurityModule"

  @ReactMethod
  fun getSecurityStatus(promise: Promise) {
    try {
      val map = Arguments.createMap()
      val cr = reactContext.contentResolver

      val devOptions = try {
        Settings.Global.getInt(cr, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0
      } catch (_: Exception) {
        try {
          @Suppress("DEPRECATION")
          Settings.Secure.getInt(cr, Settings.Secure.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0
        } catch (_: Exception) {
          false
        }
      }

      val adbEnabled = try {
        Settings.Global.getInt(cr, Settings.Global.ADB_ENABLED, 0) != 0
      } catch (_: Exception) {
        false
      }

      val legacyMockSetting = try {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
          @Suppress("DEPRECATION")
          Settings.Secure.getString(cr, Settings.Secure.ALLOW_MOCK_LOCATION) != "0"
        } else {
          false
        }
      } catch (_: Exception) {
        false
      }

      val isRooted = checkRootIndicators()
      val isEmulator = checkEmulatorIndicators()

      map.putBoolean("developerModeEnabled", devOptions)
      map.putBoolean("adbEnabled", adbEnabled)
      map.putBoolean("legacyMockLocationEnabled", legacyMockSetting)
      map.putBoolean("isRooted", isRooted)
      map.putBoolean("isEmulator", isEmulator)
      map.putString("brand", Build.BRAND ?: "Android")
      map.putString("manufacturer", Build.MANUFACTURER ?: "Android")
      map.putString("model", Build.MODEL ?: "Device")
      map.putString("androidVersion", Build.VERSION.RELEASE ?: "")
      map.putInt("sdkInt", Build.VERSION.SDK_INT)

      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("SECURITY_CHECK_ERROR", e.message, e)
    }
  }

  private fun checkRootIndicators(): Boolean {
    try {
      val tags = Build.TAGS
      if (tags != null && tags.contains("test-keys")) {
        return true
      }

      val paths = arrayOf(
        "/system/app/Superuser.apk",
        "/sbin/su",
        "/system/bin/su",
        "/system/xbin/su",
        "/data/local/xbin/su",
        "/data/local/bin/su",
        "/system/sd/xbin/su",
        "/system/bin/failsafe/su",
        "/data/local/su",
        "/su/bin/su",
        "/sbin/magisk",
        "/system/bin/magisk"
      )
      for (p in paths) {
        if (File(p).exists()) {
          return true
        }
      }

      val pm = reactContext.packageManager
      val rootPackages = arrayOf(
        "com.topjohnwu.magisk",
        "eu.chainfire.supersu",
        "com.noshufou.android.su",
        "com.koushikdutta.superuser",
        "com.zachspong.temprootremovejb",
        "com.ramdroid.appquarantine"
      )
      for (pkg in rootPackages) {
        try {
          pm.getPackageInfo(pkg, 0)
          return true
        } catch (_: PackageManager.NameNotFoundException) {
          // Not installed
        }
      }
    } catch (_: Exception) {
      // Non-fatal
    }
    return false
  }

  private fun checkEmulatorIndicators(): Boolean {
    val fp = (Build.FINGERPRINT ?: "").lowercase()
    val model = (Build.MODEL ?: "").lowercase()
    val mfg = (Build.MANUFACTURER ?: "").lowercase()
    val brand = (Build.BRAND ?: "").lowercase()
    val device = (Build.DEVICE ?: "").lowercase()
    val product = (Build.PRODUCT ?: "").lowercase()
    return (
      fp.startsWith("generic") ||
      fp.startsWith("unknown") ||
      model.contains("google_sdk") ||
      model.contains("emulator") ||
      model.contains("android sdk built for x86") ||
      mfg.contains("genymotion") ||
      (brand.startsWith("generic") && device.startsWith("generic")) ||
      product == "google_sdk"
    )
  }
}
`;

const PACKAGE_KT = `package com.ahtri.ffa

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

class DeviceSecurityPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(DeviceSecurityModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<View, ReactShadowNode<*>>> = emptyList()
}
`;

const ROOT_PACKAGES = [
  'com.topjohnwu.magisk',
  'eu.chainfire.supersu',
  'com.noshufou.android.su',
  'com.koushikdutta.superuser',
  'com.zachspong.temprootremovejb',
  'com.ramdroid.appquarantine',
];

const withDeviceSecurity = (config) => {
  // Declare <queries> for Android 11+ (API 30+) package visibility so root-app detection works under targetSdk=34
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!Array.isArray(manifest.queries)) {
      manifest.queries = [{}];
    }
    if (!manifest.queries[0]) {
      manifest.queries[0] = {};
    }
    if (!Array.isArray(manifest.queries[0].package)) {
      manifest.queries[0].package = [];
    }
    const existing = new Set(
      manifest.queries[0].package.map((p) => p?.$?.['android:name']).filter(Boolean),
    );
    for (const pkg of ROOT_PACKAGES) {
      if (!existing.has(pkg)) {
        manifest.queries[0].package.push({ $: { 'android:name': pkg } });
      }
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const targetDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'ahtri',
        'ffa',
      );
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      fs.writeFileSync(path.join(targetDir, 'DeviceSecurityModule.kt'), MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(targetDir, 'DeviceSecurityPackage.kt'), PACKAGE_KT, 'utf8');
      return cfg;
    },
  ]);

  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('DeviceSecurityPackage()')) {
      const marker = 'return PackageList(this).packages';
      if (contents.includes(marker)) {
        contents = contents.replace(
          marker,
          `return PackageList(this).packages.apply {\n              add(DeviceSecurityPackage())\n            }`,
        );
      } else if (contents.includes('PackageList(this).packages')) {
        contents = contents.replace(
          /val packages\s*=\s*PackageList\(this\)\.packages/,
          `val packages = PackageList(this).packages\n            packages.add(DeviceSecurityPackage())`,
        );
      }
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
};

module.exports = createRunOncePlugin(withDeviceSecurity, 'with-device-security', '1.0.0');
