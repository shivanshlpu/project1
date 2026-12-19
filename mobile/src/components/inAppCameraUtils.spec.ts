import {
  canProceedWithGps,
  createRequestGuard,
  formatIstStamp,
  getStampBadgeLabel,
  hasValidGpsFix,
} from './inAppCameraUtils';

describe('inAppCameraUtils geotag & session safety', () => {
  it('validates finite non-zero GPS coordinates accurately', () => {
    expect(hasValidGpsFix(null)).toBe(false);
    expect(hasValidGpsFix(undefined)).toBe(false);
    expect(hasValidGpsFix({ latitude: 0, longitude: 0 })).toBe(false);
    expect(hasValidGpsFix({ latitude: Number.NaN, longitude: 81.36 })).toBe(false);
    expect(hasValidGpsFix({ latitude: 23.2981, longitude: undefined })).toBe(false);
    expect(hasValidGpsFix({ latitude: 23.2981, longitude: 81.3642 })).toBe(true);
  });

  it('blocks shutter/confirm when requireGps is true and GPS fix is missing', () => {
    const res = canProceedWithGps(true, null);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('GPS_REQUIRED');
    }

    const optionalRes = canProceedWithGps(false, null);
    expect(optionalRes.ok).toBe(true);
  });

  it('blocks mock GPS even when requireGps is false', () => {
    const res = canProceedWithGps(false, {
      latitude: 23.2981,
      longitude: 81.3642,
      is_mocked: true,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('MOCK_GPS');
    }
  });

  it('returns accurate geotag stamp badge labels', () => {
    expect(getStampBadgeLabel(null)).toBe('GPS PENDING');
    expect(
      getStampBadgeLabel({ latitude: 23.2981, longitude: 81.3642, is_mocked: true }),
    ).toBe('MOCK GPS BLOCKED');
    expect(
      getStampBadgeLabel({ latitude: 23.2981, longitude: 81.3642, is_mocked: false }),
    ).toBe('LIVE CAMERA • VERIFIED');
  });

  it('invalidates stale async requests via monotonic request guard', () => {
    const guard = createRequestGuard();
    const first = guard.next();
    expect(guard.isCurrent(first)).toBe(true);

    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);

    guard.invalidate();
    expect(guard.isCurrent(second)).toBe(false);
  });

  it('formats timestamps in IST with IST suffix', () => {
    const sample = new Date('2026-12-19T05:30:00.000Z');
    const stamped = formatIstStamp(sample);
    expect(stamped).toContain('19-12-2026');
    expect(stamped).toContain('IST');
  });
});
