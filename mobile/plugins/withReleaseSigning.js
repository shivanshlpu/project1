const { withAppBuildGradle, createRunOncePlugin } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Expo Config Plugin to automatically configure permanent release keystore signing.
 * Ensures consistent cryptographic signature across all builds (local & CI)
 * so Android allows seamless in-place APK updates without uninstalling.
 */
const withReleaseSigning = (config) => {
  return withAppBuildGradle(config, (config) => {
    const projectRoot = config.modRequest.projectRoot;
    const keystoreSrc = path.join(projectRoot, 'credentials', 'ahtri-release.keystore');
    const androidAppDir = path.join(projectRoot, 'android', 'app');
    const keystoreDest = path.join(androidAppDir, 'release.keystore');

    try {
      if (fs.existsSync(keystoreSrc)) {
        if (!fs.existsSync(androidAppDir)) {
          fs.mkdirSync(androidAppDir, { recursive: true });
        }
        fs.copyFileSync(keystoreSrc, keystoreDest);
      }
    } catch (e) {
      console.warn('[withReleaseSigning] Keystore copy warning:', e.message);
    }

    let buildGradle = config.modResults.contents;

    if (!buildGradle.includes('release.keystore')) {
      // Read signing secrets strictly from environment or Gradle properties at build time (never bake plaintext passwords into source)
      const releaseSigningConfig = `
        release {
            def ksStorePass = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: System.getenv("KEYSTORE_PASSWORD") ?: findProperty("AHTRI_KEYSTORE_PASSWORD")
            def ksAlias = System.getenv("ANDROID_KEY_ALIAS") ?: findProperty("AHTRI_KEY_ALIAS")
            def ksKeyPass = System.getenv("ANDROID_KEY_PASSWORD") ?: System.getenv("KEY_PASSWORD") ?: ksStorePass
            if (file("release.keystore").exists() && ksStorePass && ksAlias && ksKeyPass) {
                storeFile file("release.keystore")
                storePassword ksStorePass
                keyAlias ksAlias
                keyPassword ksKeyPass
            } else if (file("../../credentials/ahtri-release.keystore").exists() && ksStorePass && ksAlias && ksKeyPass) {
                storeFile file("../../credentials/ahtri-release.keystore")
                storePassword ksStorePass
                keyAlias ksAlias
                keyPassword ksKeyPass
            }
        }`;

      buildGradle = buildGradle.replace(
        /signingConfigs\s*\{/,
        `signingConfigs {${releaseSigningConfig}`
      );
    }

    buildGradle = buildGradle.replace(
      /(release\s*\{[^}]*?signingConfig\s+)signingConfigs\.debug/g,
      '$1signingConfigs.release'
    );

    config.modResults.contents = buildGradle;
    return config;
  });
};

module.exports = createRunOncePlugin(withReleaseSigning, 'withReleaseSigning', '1.0.0');
