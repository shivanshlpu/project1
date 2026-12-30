import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../../database/database.service';
import {
  CheckInDto,
  CheckOutDto,
  AttendanceFilterDto,
  UpdateAttendanceSettingsDto,
} from './dto/attendance.dto';
import { Attendance, AttendanceSettings } from '../../database/database.types';
import { computeAttendanceDeviations, getIstDateString } from './attendance.utils';
import { validateAndSanitizePhoto } from '../../common/file-upload.util';

@Injectable()
export class AttendanceService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  onModuleInit() {
    
    this.purgeExpiredPhotos();

    
    setInterval(() => {
      this.purgeExpiredPhotos();
    }, 15 * 60 * 1000);
  }

  
  purgeExpiredPhotos(): { purgedCount: number; message: string } {
    const now = Date.now();
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
    let purgedCount = 0;

    for (const record of this.db.attendance) {
      if (record.check_in_photo) {
        const photoTime = record.photo_captured_at
          ? new Date(record.photo_captured_at).getTime()
          : record.check_in_at
          ? new Date(record.check_in_at).getTime()
          : record.created_at
          ? new Date(record.created_at).getTime()
          : 0;

        if (photoTime > 0 && now - photoTime >= TWENTY_FOUR_HOURS_MS) {
          record.check_in_photo = null;
          record.photo_purged = true;
          purgedCount++;
        }
      }
    }

    if (purgedCount > 0) {
      console.log(
        `[Storage Quota Protection] Purged ${purgedCount} attendance photo(s) older than 24h. Attendance & GPS data intact.`,
      );
    }

    return {
      purgedCount,
      message: `24-hour purge executed. ${purgedCount} expired photo(s) deleted from database. Attendance logs preserved.`,
    };
  }

  /**
   * Reset / Clear all attendance records completely
   */
  clearAllAttendance(): { clearedCount: number; message: string } {
    const count = this.db.attendance.length;
    this.db.attendance = [];
    this.db.persistToDisk();
    return {
      clearedCount: count,
      message: `All ${count} attendance records have been completely removed from the database.`,
    };
  }

  // === 1. SETTINGS (§22) ===
  async getSettings(): Promise<AttendanceSettings> {
    return this.db.attendanceSettings;
  }

  async updateSettings(dto: UpdateAttendanceSettingsDto): Promise<AttendanceSettings> {
    if (dto.expected_punch_in_time) {
      this.db.attendanceSettings.expected_punch_in_time = dto.expected_punch_in_time;
    }
    if (dto.allowed_punch_in_window_minutes !== undefined) {
      this.db.attendanceSettings.allowed_punch_in_window_minutes = dto.allowed_punch_in_window_minutes;
    }
    if (dto.expected_punch_out_time) {
      this.db.attendanceSettings.expected_punch_out_time = dto.expected_punch_out_time;
    }
    if (dto.allowed_punch_out_window_minutes !== undefined) {
      this.db.attendanceSettings.allowed_punch_out_window_minutes = dto.allowed_punch_out_window_minutes;
    }
    if (dto.reimbursement_rate_per_km !== undefined) {
      this.db.attendanceSettings.reimbursement_rate_per_km = dto.reimbursement_rate_per_km;
      for (const rb of this.db.routeBatches) {
        rb.standard_reimbursement_rate = dto.reimbursement_rate_per_km;
        rb.updated_at = new Date().toISOString();
      }
      this.db.syncAllRouteBatchesToSupabase(this.db.routeBatches).catch(() => null);
    }
    this.db.attendanceSettings.updated_at = new Date().toISOString();

    // Recompute late & early deviations for all existing attendance records against the newly saved settings
    for (const record of this.db.attendance) {
      const dev = computeAttendanceDeviations(
        record.check_in_at,
        record.check_out_at,
        this.db.attendanceSettings,
      );
      record.late_minutes = dev.lateMinutes;
      record.early_minutes = dev.earlyMinutes;
      if (record.status !== 'INCOMPLETE') {
        record.status = dev.isLate ? 'LATE' : 'PRESENT';
      }
      // Asynchronously sync recomputed attendance record to Supabase
      this.db.syncAttendanceToSupabase(record).catch(() => null);
    }

    this.db.persistToDisk();
    await this.db.syncAttendanceSettingsToSupabase(this.db.attendanceSettings);
    return this.db.attendanceSettings;
  }

  // === 2. PUNCH-IN (§20, §21, §22, §24) ===
  async checkIn(userId: string, dto: CheckInDto) {
    this.purgeExpiredPhotos();

    // Anti-Mock, Device Integrity & Live Camera validation MUST run before any update/return (§4, §21)
    if (dto.is_mocked) {
      throw new BadRequestException(
        'Mock / fake GPS location detected on device. Location verification rejected.',
      );
    }
    if (dto.developer_mode) {
      throw new BadRequestException(
        'Developer Mode is enabled on this device. Please disable it before using location-based attendance.',
      );
    }
    if (dto.photo_source === 'GALLERY') {
      throw new BadRequestException(
        'Live camera photograph required. Gallery photos are not permitted for attendance.',
      );
    }

    const checkInPhotoClean = validateAndSanitizePhoto(dto.check_in_photo, 'check_in_photo');
    const photoKeyClean = validateAndSanitizePhoto(dto.photo_key, 'photo_key');

    const todayStr = getIstDateString();
    const existing = this.db.attendance.find(
      (a) => a.user_id === userId && a.date === todayStr,
    );

    if (existing) {
      const photoPayload = checkInPhotoClean || (photoKeyClean && photoKeyClean.startsWith('data:') ? photoKeyClean : undefined);
      if (photoPayload) {
        existing.check_in_photo = photoPayload;
        existing.photo_captured_at = new Date().toISOString();
        existing.photo_purged = false;
      }
      if (photoKeyClean) {
        existing.punch_in_photo_key = photoKeyClean;
      }
      if (dto.latitude && dto.longitude) {
        existing.check_in_lat = dto.latitude;
        existing.check_in_lng = dto.longitude;
        if (dto.location_name) {
          existing.check_in_location_name = dto.location_name;
        }
      }
      await this.db.persistAttendance(existing);
      return { message: 'Attendance already recorded for today (photo & location updated)', attendance: existing };
    }

    const accuracy = dto.gps_accuracy_m ?? 10;

    // Preserve original punch-in timestamp if synced from offline queue on the same IST day
    let now = new Date();
    if (dto.check_in_at) {
      const parsedIn = new Date(dto.check_in_at);
      if (
        !isNaN(parsedIn.getTime()) &&
        getIstDateString(parsedIn) === todayStr &&
        parsedIn.getTime() <= Date.now() + 60_000
      ) {
        now = parsedIn;
      }
    }
    const settings = this.db.attendanceSettings;

    // Calculate Late Entry accurately in IST (§24)
    const dev = computeAttendanceDeviations(now.toISOString(), null, settings);
    const lateMinutes = dev.lateMinutes;
    const isLate = dev.isLate;

    let hqName = '';
    if (dto.hq_id) {
      const hq = this.db.headquarters.find((h) => h.id === dto.hq_id);
      hqName = hq?.name || '';
    } else {
      const user = this.db.users.find((u) => u.id === userId);
      const hq = this.db.headquarters.find((h) => h.id === user?.area_id);
      hqName = hq?.name || 'Shahdol';
    }

    const record: Attendance = {
      id: `att-${uuidv4().substring(0, 8)}`,
      user_id: userId,
      date: todayStr,
      check_in_at: now.toISOString(),
      check_in_lat: dto.latitude,
      check_in_lng: dto.longitude,
      check_in_location_name: dto.location_name || `Lat: ${dto.latitude.toFixed(4)}, Lng: ${dto.longitude.toFixed(4)}`,
      check_in_photo: checkInPhotoClean || (photoKeyClean && photoKeyClean.startsWith('data:') ? photoKeyClean : null),
      photo_captured_at: now.toISOString(),
      photo_purged: false,
      distance_meters: accuracy,
      is_verified_location: true,
      status: isLate ? 'LATE' : 'PRESENT',
      late_minutes: lateMinutes,
      early_minutes: 0,
      working_hours: 0,
      punch_in_photo_key: photoKeyClean,
      punch_in_photo_source: dto.photo_source || 'CAMERA',
      device_integrity_status: 'VERIFIED',
      hq_id: dto.hq_id || 'hq-shahdol',
      hq_name: hqName,
      created_at: now.toISOString(),
    };

    await this.db.persistAttendance(record);

    let lateMsg = '';
    if (lateMinutes > 0) {
      const hrs = Math.floor(lateMinutes / 60);
      const mins = lateMinutes % 60;
      lateMsg = hrs > 0 ? `Late Entry — ${hrs} hour ${mins} minutes` : `Late Entry — ${lateMinutes} minutes`;
    }

    return {
      message: isLate ? `Check-in recorded — ${lateMsg}` : 'Check-in recorded successfully on time',
      attendance: record,
      deviation_notice: lateMsg,
    };
  }

  // === 3. PUNCH-OUT (§23 & §24) ===
  async checkOut(userId: string, dto: CheckOutDto) {
    const todayStr = getIstDateString();
    const record = this.db.attendance.find(
      (a) => a.user_id === userId && a.date === todayStr,
    );

    if (!record) {
      throw new BadRequestException('You must check in before checking out');
    }

    if (record.check_out_at) {
      throw new ConflictException('Already checked out for today');
    }

    // Anti-Mock & Device Integrity validation (§4)
    if (dto.is_mocked) {
      throw new BadRequestException(
        'Mock / fake GPS location detected on device. Checkout verification rejected.',
      );
    }
    if (dto.developer_mode) {
      throw new BadRequestException(
        'Developer Mode is enabled on this device. Please disable it before checking out.',
      );
    }

    // Preserve original punch-out timestamp if synced from offline queue on the same IST day
    let now = new Date();
    if (dto.check_out_at) {
      const parsedOut = new Date(dto.check_out_at);
      const inMs = new Date(record.check_in_at).getTime();
      if (
        !isNaN(parsedOut.getTime()) &&
        getIstDateString(parsedOut) === todayStr &&
        parsedOut.getTime() >= inMs &&
        parsedOut.getTime() <= Date.now() + 60_000
      ) {
        now = parsedOut;
      }
    }
    const settings = this.db.attendanceSettings;

    // Calculate Early Punch-Out accurately in IST (§24)
    const dev = computeAttendanceDeviations(record.check_in_at, now.toISOString(), settings);
    const earlyMinutes = dev.earlyMinutes;

    // Calculate total working hours
    const inDate = new Date(record.check_in_at);
    const durationHours = parseFloat(((now.getTime() - inDate.getTime()) / 3600000).toFixed(2));

    record.check_out_at = now.toISOString();
    record.check_out_lat = dto.latitude;
    record.check_out_lng = dto.longitude;
    record.early_minutes = earlyMinutes;
    record.working_hours = durationHours;
    const punchOutPhotoKeyClean = validateAndSanitizePhoto(dto.photo_key || dto.punch_out_photo_key, 'punch_out_photo_key');
    if (punchOutPhotoKeyClean) {
      record.punch_out_photo_key = punchOutPhotoKeyClean;
      record.punch_out_photo_source = dto.photo_source || 'CAMERA';
    }

    let earlyMsg = '';
    if (earlyMinutes > (settings.allowed_punch_out_window_minutes || 30)) {
      const hrs = Math.floor(earlyMinutes / 60);
      const mins = earlyMinutes % 60;
      earlyMsg = hrs > 0 ? `Early Punch Out — ${hrs} hour ${mins} minutes` : `Early Punch Out — ${earlyMinutes} minutes`;
    }

    await this.db.persistAttendance(record);
    return {
      message: earlyMsg ? `Check-out recorded — ${earlyMsg}` : 'Check-out recorded successfully',
      attendance: record,
      deviation_notice: earlyMsg,
    };
  }

  // === 4. MR ATTENDANCE HISTORY (§25) ===
  async getMyAttendance(userId: string, month?: string) {
    this.purgeExpiredPhotos();
    const todayStr = getIstDateString();

    return this.db.attendance
      .filter((a) => a.user_id === userId)
      .filter((a) => (month ? a.date.startsWith(month) : true))
      .map((a) => {
        // Missing Punch-out detection (§23)
        const isMissingPunchOut = !a.check_out_at && a.date < todayStr;
        const dev = computeAttendanceDeviations(a.check_in_at, a.check_out_at, this.db.attendanceSettings);
        return {
          ...a,
          late_minutes: dev.lateMinutes,
          early_minutes: dev.earlyMinutes,
          is_missing_punchout: isMissingPunchOut,
          status: isMissingPunchOut ? 'INCOMPLETE' : dev.isLate ? 'LATE' : 'PRESENT',
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  // === 5. ADMIN ATTENDANCE TABLE & FILTERS (§26) ===
  async getAdminAttendance(filter: AttendanceFilterDto) {
    this.purgeExpiredPhotos();
    const todayStr = getIstDateString();

    const userIdFilter = filter.user_id || filter.mr_id;
    const startDateFilter = filter.startDate || filter.date_from;
    const endDateFilter = filter.endDate || filter.date_to;
    const monthFilter = filter.month?.trim();
    const isLateFilter = filter.is_late === 'true';
    const isEarlyFilter = filter.is_early === 'true';
    const isMissingPunchoutFilter = filter.missing_punchout === 'true' || filter.is_missing_punchout === 'true';
    const isSuspiciousFilter = filter.suspicious === 'true' || filter.is_suspicious === 'true';

    return this.db.attendance
      .filter((a) => (userIdFilter && userIdFilter !== 'ALL' ? a.user_id === userIdFilter : true))
      .filter((a) => (monthFilter && monthFilter !== 'ALL' ? Boolean(a.date?.startsWith(monthFilter)) : true))
      .filter((a) => (startDateFilter ? a.date >= startDateFilter : true))
      .filter((a) => (endDateFilter ? a.date <= endDateFilter : true))
      .filter((a) => (filter.hq_id && filter.hq_id !== 'ALL' ? a.hq_id === filter.hq_id : true))
      .filter((a) => {
        if (!filter.status || filter.status === 'ALL') return true;
        if (filter.status === 'ACTIVE' || filter.status === 'ON_FIELD') {
          return a.check_in_at && !a.check_out_at && a.date === todayStr;
        }
        if (filter.status === 'MISSING_PUNCH_OUT') {
          return a.check_in_at && !a.check_out_at && a.date < todayStr;
        }
        const dev = computeAttendanceDeviations(a.check_in_at, a.check_out_at, this.db.attendanceSettings);
        const dynamicStatus = dev.isLate ? 'LATE' : 'PRESENT';
        return filter.status === dynamicStatus;
      })
      .filter((a) => {
        const dev = computeAttendanceDeviations(a.check_in_at, a.check_out_at, this.db.attendanceSettings);
        if (isLateFilter) {
          return dev.lateMinutes > (this.db.attendanceSettings.allowed_punch_in_window_minutes || 30);
        }
        return true;
      })
      .filter((a) => {
        const dev = computeAttendanceDeviations(a.check_in_at, a.check_out_at, this.db.attendanceSettings);
        if (isEarlyFilter) {
          return dev.earlyMinutes > (this.db.attendanceSettings.allowed_punch_out_window_minutes || 30);
        }
        return true;
      })
      .filter((a) => {
        if (isMissingPunchoutFilter) {
          return !a.check_out_at && a.date < todayStr;
        }
        return true;
      })
      .filter((a) => {
        if (isSuspiciousFilter) {
          return a.is_mocked || a.device_integrity_status !== 'VERIFIED';
        }
        return true;
      })
      .map((a) => {
        const user = this.db.users.find((u) => u.id === a.user_id);
        const isMissingPunchOut = !a.check_out_at && a.date < todayStr;
        const isActiveShift = !!(a.check_in_at && !a.check_out_at && a.date === todayStr);
        const dev = computeAttendanceDeviations(a.check_in_at, a.check_out_at, this.db.attendanceSettings);

        let workingHours = a.working_hours || 0;
        if (isActiveShift && a.check_in_at) {
          const diffMs = Date.now() - new Date(a.check_in_at).getTime();
          workingHours = parseFloat(Math.max(0, diffMs / 3600000).toFixed(2));
        }

        let resolvedName = user?.name || (a as any).user_name || 'Field Representative';

        const photoKey = a.punch_in_photo_key || (a as any).photo_key;
        let photoProof = a.check_in_photo;

        // Clean up any local device path (file:///...) that cannot be viewed on web
        if (photoProof && photoProof.startsWith('file://')) {
          photoProof = null;
        }

        // Keep active photo proof available if available
        if (!photoProof && !a.photo_purged && a.date === todayStr && a.check_in_at) {
          photoProof = photoKey || null;
        }

        return {
          ...a,
          user_name: resolvedName,
          user_phone: user?.phone || (a as any).user_phone || '',
          user_role: user?.role || (a as any).user_role || 'MR',
          check_in_photo: photoProof,
          photo_key: photoKey || photoProof,
          punch_in_photo_key: photoKey || photoProof,
          is_missing_punchout: isMissingPunchOut,
          is_active_shift: isActiveShift,
          late_minutes: dev.lateMinutes,
          early_minutes: dev.earlyMinutes,
          working_hours: a.working_hours !== undefined && a.working_hours > 0 ? a.working_hours : workingHours,
          total_working_hours: a.working_hours !== undefined && a.working_hours > 0 ? a.working_hours : workingHours,
          status: isMissingPunchOut
            ? 'INCOMPLETE'
            : isActiveShift
            ? 'PRESENT'
            : dev.isLate
            ? 'LATE'
            : 'PRESENT',
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }
}
