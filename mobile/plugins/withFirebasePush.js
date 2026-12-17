const {
  withProjectBuildGradle,
  withAppBuildGradle,
  createRunOncePlugin,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Expo Config Plugin to wire Firebase Cloud Messaging (google-services.json)
 * during `expo prebuild` without requiring Expo Cloud / EAS Push credentials.
 */
const withFirebasePush = (config) => {
  config = withProjectBuildGradle(config, (cfg) => {
    const projectRoot = cfg.modRequest.projectRoot;
    const gsRoot = path.join(projectRoot, 'google-services.json');
    const gsApp = path.join(projectRoot, 'android', 'app', 'google-services.json');
    if (!fs.existsSync(gsRoot) && !fs.existsSync(gsApp)) {
      console.warn(
        '[withFirebasePush] google-services.json not found in mobile/ — skipping Google Services classpath.',
      );
      return cfg;
    }

    let contents = cfg.modResults.contents;
    if (!contents.includes('com.google.gms:google-services')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n        classpath('com.google.gms:google-services:4.4.1')`,
      );
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  config = withAppBuildGradle(config, (cfg) => {
    const projectRoot = cfg.modRequest.projectRoot;
    const gsSrc = path.join(projectRoot, 'google-services.json');
    const androidAppDir = path.join(projectRoot, 'android', 'app');
    const gsDest = path.join(androidAppDir, 'google-services.json');

    if (fs.existsSync(gsSrc)) {
      if (!fs.existsSync(androidAppDir)) {
        fs.mkdirSync(androidAppDir, { recursive: true });
      }
      fs.copyFileSync(gsSrc, gsDest);
    }

    if (!fs.existsSync(gsDest)) {
      return cfg;
    }

    let contents = cfg.modResults.contents;
    if (!contents.includes('com.google.gms.google-services')) {
      contents = `${contents.trimEnd()}\napply plugin: 'com.google.gms.google-services'\n`;
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
};

module.exports = createRunOncePlugin(withFirebasePush, 'withFirebasePush', '1.0.0');
