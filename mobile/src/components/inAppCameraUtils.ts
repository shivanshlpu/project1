export interface GeoCheckInput {
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  is_mocked?: boolean;
}

export interface GpsGateResult {
  ok: boolean;
  reason?: 'MOCK_GPS' | 'GPS_REQUIRED';
  title?: string;
  message?: string;
}

export function hasValidGpsFix(coords: GeoCheckInput | null | undefined): boolean {
  return Boolean(
    coords &&
      typeof coords.latitude === 'number' &&
      typeof coords.longitude === 'number' &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude) &&
      !(coords.latitude === 0 && coords.longitude === 0),
  );
}

export function canProceedWithGps(
  requireGps: boolean,
  coords: GeoCheckInput | null | undefined,
): GpsGateResult {
  if (coords?.is_mocked) {
    return {
      ok: false,
      reason: 'MOCK_GPS',
      title: 'Fake / Mock GPS Detected',
      message:
        'A mock location app is active on this device. Please disable fake GPS and refresh location before continuing.',
    };
  }
  if (requireGps && !hasValidGpsFix(coords)) {
    return {
      ok: false,
      reason: 'GPS_REQUIRED',
      title: 'GPS Location Required',
      message:
        'Live GPS coordinates are required for this geotagged photo. Please turn on Location/GPS, tap Refresh, and try again.',
    };
  }
  return { ok: true };
}

export function getStampBadgeLabel(
  coords: GeoCheckInput | null | undefined,
): 'MOCK GPS BLOCKED' | 'LIVE CAMERA • VERIFIED' | 'GPS PENDING' {
  if (coords?.is_mocked) {
    return 'MOCK GPS BLOCKED';
  }
  if (hasValidGpsFix(coords)) {
    return 'LIVE CAMERA • VERIFIED';
  }
  return 'GPS PENDING';
}

export function formatIstStamp(date: Date): string {
  try {
    const datePart = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
      .format(date)
      .replace(/\//g, '-');
    const timePart = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(date);
    return `${datePart} • ${timePart.toUpperCase()} IST`;
  } catch {
    const ist = new Date(date.getTime() + 330 * 60 * 1000);
    return `${ist.toISOString().replace('T', ' ').slice(0, 19)} IST`;
  }
}

export function createRequestGuard() {
  let latestId = 0;
  return {
    next(): number {
      latestId += 1;
      return latestId;
    },
    invalidate(): void {
      latestId += 1;
    },
    isCurrent(id: number): boolean {
      return id === latestId;
    },
  };
}
