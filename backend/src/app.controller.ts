import { BadRequestException, Controller, Get, Post, Body, Head, Res, HttpStatus, UseGuards, Optional, OnModuleInit } from '@nestjs/common';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { SupabaseService } from './database/supabase.service';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { RolesGuard } from './common/roles.guard';
import { Roles } from './common/roles.decorator';
import { NotificationsService } from './modules/notifications/notifications.module';

export interface AppVersionData {
  appName: string;
  packageName: string;
  latestVersion: string;
  latestVersionCode: number;
  minimumVersion: string;
  downloadUrl: string;
  forceUpdate: boolean;
  isActive: boolean;
  releaseDate: string;
  releaseNotes: string[];
  publishedAt?: string;
  publishedBy?: string;
}

const defaultAppVersion: AppVersionData = {
  appName: 'AHTRI FFA',
  packageName: 'com.ahtri.ffa',
  latestVersion: process.env.LATEST_APP_VERSION || '1.0.69',
  latestVersionCode: parseInt(process.env.LATEST_VERSION_CODE || '70', 10),
  minimumVersion: process.env.MIN_APP_VERSION || '1.0.69',
  downloadUrl:
    process.env.APP_APK_URL ||
    'https://github.com/shivanshlpu/project1/releases/download/v1.0.69/ahtri-ffa-mobile.apk',
  forceUpdate: process.env.FORCE_APP_UPDATE !== 'false',
  isActive: true,
  releaseDate: '2026-12-29',
  publishedAt: new Date().toISOString(),
  publishedBy: 'System Admin',
  releaseNotes: [
    'Mandatory Update: Please install v1.0.69 to continue using AHTRI FFA Mobile',
    'Device Security Checks: Fake GPS, Developer Mode, USB Debugging & Root detection synced to Admin Dashboard',
    'Camera Troubleshooting Diagnostics: Watchdog, clear error display, Try Back Camera & Phone Camera fallback',
    'Full Notification Deduplication: Stopped repeating opening, closing, task, approval & update messages on FCM and app open',
  ],
};

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'app_version.json');

function loadPersistedVersion(): AppVersionData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.latestVersion && parsed.downloadUrl) {
        const parsedCode = parsed.latestVersionCode || 0;
        if (parsedCode >= defaultAppVersion.latestVersionCode) {
          return { ...defaultAppVersion, ...parsed };
        }
      }
    }
  } catch (err) {
    console.warn('[AppVersion] Could not load persisted app_version.json, using defaults:', err);
  }
  return { ...defaultAppVersion };
}

function savePersistedVersion(data: AppVersionData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('[AppVersion] Failed to save app_version.json:', err);
  }
}

let currentAppVersion: AppVersionData = loadPersistedVersion();

function isTrustedApkDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.startsWith('/shivanshlpu/project1/releases/');
    }
    return (
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host === 'ahtri-backend.onrender.com'
    );
  } catch {
    return false;
  }
}

@Controller()
export class AppController implements OnModuleInit {
  private updateStartupTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || !this.notificationsService) return;
    this.updateStartupTimer = setTimeout(() => {
      if (currentAppVersion.isActive && currentAppVersion.latestVersion) {
        this.notificationsService
          ?.broadcastAppUpdate(currentAppVersion.latestVersion, currentAppVersion.downloadUrl)
          .catch(() => {});
      }
    }, 20000);
    if (typeof this.updateStartupTimer.unref === 'function') this.updateStartupTimer.unref();
  }

  @Get()
  @Head()
  getRoot() {
    return {
      status: 'ok',
      service: 'AHTRI FFA Backend',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health')
  @Head('health')
  getHealth() {
    return {
      status: 'ok',
      service: 'AHTRI FFA Backend',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      supabase: this.supabase.getStatus(),
    };
  }

  
  @Get(['api/app/version', 'app/version'])
  @Head(['api/app/version', 'app/version'])
  getAppVersion() {
    return currentAppVersion;
  }

  
  @Post(['api/app/version', 'app/version'])
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  updateAppVersion(@Body() body: Partial<AppVersionData>) {
    if (body.downloadUrl && body.downloadUrl.trim()) {
      const trimmedUrl = body.downloadUrl.trim();
      if (!isTrustedApkDownloadUrl(trimmedUrl)) {
        throw new BadRequestException(
          'Untrusted APK download URL rejected. Must use HTTPS from the official release origin.',
        );
      }
      currentAppVersion.downloadUrl = trimmedUrl;
    }

    if (body.latestVersion && body.latestVersion.trim()) {
      const cleanVer = body.latestVersion.trim();
      if (cleanVer.length > 40 || !/^[A-Za-z0-9._-]+$/.test(cleanVer)) {
        throw new BadRequestException(
          'Invalid latestVersion format. Only letters, numbers, dots, hyphens, and underscores are allowed.',
        );
      }
      currentAppVersion.latestVersion = cleanVer;
    } else {
      
      const parts = (currentAppVersion.latestVersion || '1.0.3').split('.');
      const lastIndex = Math.max(0, parts.length - 1);
      const nextPatch = (parseInt(parts[lastIndex] || '0', 10) || 0) + 1;
      parts[lastIndex] = String(nextPatch);
      currentAppVersion.latestVersion = parts.join('.');
      currentAppVersion.latestVersionCode = (currentAppVersion.latestVersionCode || 4) + 1;
    }

    if (body.latestVersionCode) currentAppVersion.latestVersionCode = Number(body.latestVersionCode);
    if (body.minimumVersion) currentAppVersion.minimumVersion = body.minimumVersion.trim();
    if (typeof body.forceUpdate === 'boolean') currentAppVersion.forceUpdate = body.forceUpdate;
    if (typeof body.isActive === 'boolean') currentAppVersion.isActive = body.isActive;
    if (Array.isArray(body.releaseNotes)) currentAppVersion.releaseNotes = body.releaseNotes.filter(Boolean);
    if (body.publishedBy) currentAppVersion.publishedBy = body.publishedBy;

    currentAppVersion.releaseDate = new Date().toISOString().split('T')[0];
    currentAppVersion.publishedAt = new Date().toISOString();

    
    savePersistedVersion(currentAppVersion);
    if (currentAppVersion.isActive && currentAppVersion.latestVersion) {
      this.notificationsService
        ?.broadcastAppUpdate(currentAppVersion.latestVersion, currentAppVersion.downloadUrl)
        .catch(() => {});
    }

    return {
      success: true,
      message: 'App version broadcast updated and persisted successfully on server',
      current: currentAppVersion,
    };
  }

  
  @Get([
    'api/app/latest-apk',
    'app/latest-apk',
    'download-apk',
    'latest-apk',
    'download',
    'api/download-apk',
    'api/latest-apk',
    'api/download',
    'app/download',
  ])
  downloadLatestApk(@Res() res: Response) {
    if (!currentAppVersion.downloadUrl || !isTrustedApkDownloadUrl(currentAppVersion.downloadUrl)) {
      return res.status(HttpStatus.NOT_FOUND).json({ error: 'No trusted APK download URL configured.' });
    }
    
    return res.redirect(HttpStatus.FOUND, currentAppVersion.downloadUrl);
  }
}
