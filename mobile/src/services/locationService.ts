import * as Location from 'expo-location';

export interface LocationCoords {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  timestamp?: number;
  is_mocked?: boolean;
}

export type AccuracyGrade = 'HIGH' | 'GOOD' | 'MODERATE' | 'COARSE';

let _latestCoords: LocationCoords | null = null;
let _bestRecentCoords: LocationCoords | null = null;
let _watchSubscription: Location.LocationSubscription | null = null;
const _listeners = new Set<(coords: LocationCoords) => void>();

function hasValidCoords(coords: LocationCoords | null | undefined): coords is LocationCoords {
  return Boolean(
    coords &&
      typeof coords.latitude === 'number' &&
      typeof coords.longitude === 'number' &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude) &&
      !(coords.latitude === 0 && coords.longitude === 0),
  );
}

function extractCoordsFromPosition(pos: Location.LocationObject | null | undefined): LocationCoords | null {
  if (!pos || !pos.coords) return null;
  const rawCoords = pos.coords as any;
  const isMocked = Boolean(pos.mocked || rawCoords.isMocked || rawCoords.mocked);
  return {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
    timestamp: pos.timestamp ?? Date.now(),
    is_mocked: isMocked,
  };
}

function pickBetterFreshFix(
  a: LocationCoords | null,
  b: LocationCoords | null,
  now: number,
  maxAgeMs: number,
  maxAccuracy?: number,
): LocationCoords | null {
  const isCandidateValid = (c: LocationCoords | null): c is LocationCoords => {
    if (!hasValidCoords(c) || c.is_mocked) return false;
    if (!c.timestamp || now - c.timestamp >= maxAgeMs) return false;
    if (maxAccuracy !== undefined) {
      if (c.accuracy === null || c.accuracy === undefined || c.accuracy > maxAccuracy) {
        return false;
      }
    }
    return true;
  };

  const validA = isCandidateValid(a);
  const validB = isCandidateValid(b);
  if (!validA && !validB) return null;
  if (validA && !validB) return a;
  if (!validA && validB) return b;
  const accA = typeof a!.accuracy === 'number' ? a!.accuracy : Number.POSITIVE_INFINITY;
  const accB = typeof b!.accuracy === 'number' ? b!.accuracy : Number.POSITIVE_INFINITY;
  return accA <= accB ? a : b;
}

export const LocationService = {
  clearCache() {
    _latestCoords = null;
    _bestRecentCoords = null;
  },

  async requestPermissions(): Promise<boolean> {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      return status === 'granted';
    } catch (error) {
      console.warn('[LocationService] Permission request failed:', error);
      return false;
    }
  },

  async ensureLocationServices(): Promise<boolean> {
    try {
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        try {
          await Location.enableNetworkProviderAsync();
        } catch {
          // User dismissed or platform doesn't support dialog
        }
      }
      return true;
    } catch {
      return false;
    }
  },

  async startWatching(onUpdate?: (coords: LocationCoords) => void): Promise<() => void> {
    if (onUpdate) {
      _listeners.add(onUpdate);
      if (_latestCoords) {
        onUpdate(_latestCoords);
      }
    }

    if (!_watchSubscription) {
      try {
        const hasPermission = await this.requestPermissions();
        if (hasPermission) {
          await this.ensureLocationServices();

          _watchSubscription = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 1500,
              distanceInterval: 1,
            },
            (location) => {
              const coords = extractCoordsFromPosition(location);
              if (!coords || !hasValidCoords(coords)) return;

              _latestCoords = coords;

              const prevBestAgeMs =
                _bestRecentCoords?.timestamp ? Date.now() - _bestRecentCoords.timestamp : Number.POSITIVE_INFINITY;
              const prevBestStale = prevBestAgeMs > 60000;
              if (
                !coords.is_mocked &&
                (!_bestRecentCoords ||
                  prevBestStale ||
                  (coords.accuracy !== null &&
                    coords.accuracy !== undefined &&
                    (_bestRecentCoords.accuracy === null ||
                      _bestRecentCoords.accuracy === undefined ||
                      coords.accuracy <= _bestRecentCoords.accuracy)))
              ) {
                _bestRecentCoords = coords;
              }

              _listeners.forEach((listener) => {
                try {
                  listener(coords);
                } catch (e) {
                  console.warn('[LocationService] Listener error:', e);
                }
              });
            },
          );
        }
      } catch (err) {
        console.warn('[LocationService] Failed to start active GPS watcher:', err);
      }
    }

    return () => {
      if (onUpdate) {
        _listeners.delete(onUpdate);
      }
      if (_listeners.size === 0 && _watchSubscription) {
        _watchSubscription.remove();
        _watchSubscription = null;
      }
    };
  },

  stopWatching() {
    if (_watchSubscription) {
      _watchSubscription.remove();
      _watchSubscription = null;
    }
    _listeners.clear();
  },

  async getCurrentLocation(options?: {
    timeoutMs?: number;
    targetAccuracy?: number;
    maxAgeMs?: number;
    forceFresh?: boolean;
  }): Promise<LocationCoords | null> {
    const timeoutMs = options?.timeoutMs ?? 12000;
    const targetAccuracy = options?.targetAccuracy ?? 25;
    const maxAgeMs = options?.maxAgeMs ?? 30000;
    const forceFresh = Boolean(options?.forceFresh);
    const fastReuseAccuracy = Math.max(targetAccuracy, 45);
    const usableAccuracyLimit = Math.max(targetAccuracy, 60);

    const now = Date.now();
    if (!forceFresh && maxAgeMs > 0) {
      const fastCached = pickBetterFreshFix(
        _latestCoords,
        _bestRecentCoords,
        now,
        maxAgeMs,
        fastReuseAccuracy,
      );
      if (fastCached) {
        return fastCached;
      }
    }

    try {
      const hasPermission = await this.requestPermissions();
      if (!hasPermission) return null;

      await this.ensureLocationServices();

      const nowCheck = Date.now();
      let bestFix: LocationCoords | null =
        !forceFresh && maxAgeMs > 0
          ? pickBetterFreshFix(_latestCoords, _bestRecentCoords, nowCheck, maxAgeMs)
          : null;

      const convergencePromise = new Promise<LocationCoords | null>(async (resolve) => {
        let isResolved = false;
        let tempWatcher: Location.LocationSubscription | null = null;
        let overallTimer: ReturnType<typeof setTimeout> | null = null;
        let convergeTimer: ReturnType<typeof setTimeout> | null = null;
        const startTime = Date.now();
        const maxTimeout = Math.min(timeoutMs, 4500);
        const convergeWindowMs = 2500;

        const cleanup = () => {
          if (tempWatcher) {
            tempWatcher.remove();
            tempWatcher = null;
          }
        };

        const finish = (fix: LocationCoords | null) => {
          if (isResolved) return;
          isResolved = true;
          if (overallTimer) {
            clearTimeout(overallTimer);
            overallTimer = null;
          }
          if (convergeTimer) {
            clearTimeout(convergeTimer);
            convergeTimer = null;
          }
          cleanup();
          resolve(fix);
        };

        const isUsableFix = (c: LocationCoords | null): c is LocationCoords =>
          hasValidCoords(c) &&
          (c.accuracy === null || c.accuracy === undefined || c.accuracy <= usableAccuracyLimit);

        const scheduleUsableConvergence = () => {
          const elapsed = Date.now() - startTime;
          const remainingMax = Math.max(0, maxTimeout - elapsed);
          if (overallTimer) {
            clearTimeout(overallTimer);
          }
          overallTimer = setTimeout(() => finish(bestFix), remainingMax);
          if (!convergeTimer) {
            const waitMs = Math.min(convergeWindowMs, remainingMax);
            convergeTimer = setTimeout(() => finish(bestFix), waitMs);
          }
        };

        if (isUsableFix(bestFix)) {
          scheduleUsableConvergence();
        } else {
          overallTimer = setTimeout(() => finish(bestFix), timeoutMs);
        }

        try {
          const sub = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 1000,
              distanceInterval: 0.5,
            },
            (pos) => {
              const fix = extractCoordsFromPosition(pos);
              if (!fix || !hasValidCoords(fix)) return;

              _latestCoords = fix;

              if (fix.is_mocked) {
                bestFix = fix;
                finish(fix);
                return;
              }

              if (
                !bestFix ||
                bestFix.is_mocked ||
                (fix.accuracy !== null &&
                  fix.accuracy !== undefined &&
                  (bestFix.accuracy === null ||
                    bestFix.accuracy === undefined ||
                    fix.accuracy <= bestFix.accuracy))
              ) {
                bestFix = fix;
                _bestRecentCoords = fix;
              }

              if (
                fix.accuracy !== null &&
                fix.accuracy !== undefined &&
                fix.accuracy <= targetAccuracy
              ) {
                finish(fix);
                return;
              }

              if (isUsableFix(bestFix)) {
                scheduleUsableConvergence();
              }
            },
          );
          if (isResolved) {
            sub.remove();
          } else {
            tempWatcher = sub;
          }
        } catch {
          try {
            const oneShot = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Highest,
            });
            const fix = extractCoordsFromPosition(oneShot);
            if (fix && hasValidCoords(fix)) {
              _latestCoords = fix;
              if (!fix.is_mocked) {
                _bestRecentCoords = fix;
              }
              bestFix = fix;
            }
          } catch {}

          finish(bestFix);
        }
      });

      const result = await convergencePromise;
      if (result) return result;

      const fallbackPos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const fallbackFix = extractCoordsFromPosition(fallbackPos);
      if (fallbackFix && hasValidCoords(fallbackFix)) {
        return fallbackFix;
      }
    } catch (err) {
      console.warn('[LocationService] GPS convergence notice:', err);
    }

    try {
      const lastKnown = await Location.getLastKnownPositionAsync();
      const lastFix = extractCoordsFromPosition(lastKnown);
      if (lastFix && hasValidCoords(lastFix)) {
        const lastKnownMaxAge = Math.min(maxAgeMs > 0 ? maxAgeMs : 30000, 2 * 60 * 1000);
        const isRecent = lastFix.timestamp ? Date.now() - lastFix.timestamp < lastKnownMaxAge : false;
        if (isRecent) {
          return lastFix;
        }
      }
    } catch {}

    if (!forceFresh && maxAgeMs > 0) {
      const fallbackNow = Date.now();
      if (_bestRecentCoords?.timestamp && fallbackNow - _bestRecentCoords.timestamp < maxAgeMs) {
        return _bestRecentCoords;
      }
      if (_latestCoords?.timestamp && fallbackNow - _latestCoords.timestamp < maxAgeMs) {
        return _latestCoords;
      }
    }
    return null;
  },

  getAccuracyGrade(accuracyMeters?: number | null): {
    grade: AccuracyGrade;
    label: string;
    color: string;
    badgeText: string;
  } {
    const acc = typeof accuracyMeters === 'number' ? accuracyMeters : 999;
    if (acc <= 15) {
      return {
        grade: 'HIGH',
        label: 'High Precision GPS',
        color: '#10B981',
        badgeText: `±${Math.round(acc)}m (Satellite)`,
      };
    }
    if (acc <= 40) {
      return {
        grade: 'GOOD',
        label: 'Good GPS Fix',
        color: '#0EA5E9',
        badgeText: `±${Math.round(acc)}m (Good)`,
      };
    }
    if (acc <= 80) {
      return {
        grade: 'MODERATE',
        label: 'Indoor / Dense Area',
        color: '#F59E0B',
        badgeText: `±${Math.round(acc)}m (Indoor)`,
      };
    }
    return {
      grade: 'COARSE',
      label: 'Weak Signal / Cell Tower',
      color: '#EF4444',
      badgeText: `±${Math.round(acc)}m (Weak)`,
    };
  },

  calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371e3;
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) *
        Math.cos(phi2) *
        Math.sin(deltaLambda / 2) *
        Math.sin(deltaLambda / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  },

  calculateEffectiveGeofence(baseRadiusMeters?: number, accuracyMeters?: number | null): number {
    const base = Math.max(baseRadiusMeters || 50, 100);
    const accBuffer = Math.min(Math.max(accuracyMeters || 10, 0), 120);
    return Math.round(base + accBuffer);
  },

  isWithinGeofence(
    currentLat: number,
    currentLon: number,
    targetLat: number,
    targetLon: number,
    baseRadiusMeters: number,
    accuracyMeters?: number | null,
  ): { isInside: boolean; distanceMeters: number; effectiveRadius: number } {
    const distanceMeters = this.calculateDistanceMeters(
      currentLat,
      currentLon,
      targetLat,
      targetLon,
    );
    const effectiveRadius = this.calculateEffectiveGeofence(baseRadiusMeters, accuracyMeters);
    return {
      isInside: distanceMeters <= effectiveRadius,
      distanceMeters,
      effectiveRadius,
    };
  },
};
