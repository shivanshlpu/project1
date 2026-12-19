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

export const LocationService = {
  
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
              if (location && location.coords) {
                const isMocked = !!(
                  location.mocked ||
                  (location.coords as any).isMocked ||
                  (location.coords as any).mocked
                );

                const coords: LocationCoords = {
                  latitude: location.coords.latitude,
                  longitude: location.coords.longitude,
                  accuracy: location.coords.accuracy,
                  timestamp: location.timestamp,
                  is_mocked: isMocked,
                };

                _latestCoords = coords;

                
                const prevBestAgeMs =
                  _bestRecentCoords?.timestamp ? Date.now() - _bestRecentCoords.timestamp : Number.POSITIVE_INFINITY;
                const prevBestStale = prevBestAgeMs > 60000;
                if (
                  !_bestRecentCoords ||
                  prevBestStale ||
                  (coords.accuracy !== null &&
                    coords.accuracy !== undefined &&
                    (_bestRecentCoords.accuracy === null ||
                      _bestRecentCoords.accuracy === undefined ||
                      coords.accuracy <= _bestRecentCoords.accuracy))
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
              }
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
  }): Promise<LocationCoords | null> {
    const timeoutMs = options?.timeoutMs ?? 12000;
    const targetAccuracy = options?.targetAccuracy ?? 25; 
    const maxAgeMs = options?.maxAgeMs ?? 15000; 

    
    const now = Date.now();
    if (_latestCoords && _latestCoords.timestamp && now - _latestCoords.timestamp < maxAgeMs) {
      if (
        _latestCoords.accuracy !== null &&
        _latestCoords.accuracy !== undefined &&
        _latestCoords.accuracy <= targetAccuracy
      ) {
        return _latestCoords;
      }
    }

    if (_bestRecentCoords && _bestRecentCoords.timestamp && now - _bestRecentCoords.timestamp < maxAgeMs) {
      if (
        _bestRecentCoords.accuracy !== null &&
        _bestRecentCoords.accuracy !== undefined &&
        _bestRecentCoords.accuracy <= targetAccuracy
      ) {
        return _bestRecentCoords;
      }
    }

    try {
      const hasPermission = await this.requestPermissions();
      if (!hasPermission) return null;

      await this.ensureLocationServices();

      
      
      const nowCheck = Date.now();
      const isFresh = (c: LocationCoords | null | undefined): c is LocationCoords =>
        Boolean(c && c.timestamp && nowCheck - c.timestamp < maxAgeMs);
      let bestFix: LocationCoords | null =
        isFresh(_latestCoords) ? _latestCoords : isFresh(_bestRecentCoords) ? _bestRecentCoords : null;

      const convergencePromise = new Promise<LocationCoords | null>(async (resolve) => {
        let isResolved = false;
        let tempWatcher: Location.LocationSubscription | null = null;

        const cleanup = () => {
          if (tempWatcher) {
            tempWatcher.remove();
            tempWatcher = null;
          }
        };

        const timer = setTimeout(() => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            resolve(bestFix);
          }
        }, timeoutMs);

        try {
          tempWatcher = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 1000,
              distanceInterval: 0.5,
            },
            (pos) => {
              if (pos && pos.coords) {
                const isMocked = !!(
                  pos.mocked ||
                  (pos.coords as any).isMocked ||
                  (pos.coords as any).mocked
                );
                const fix: LocationCoords = {
                  latitude: pos.coords.latitude,
                  longitude: pos.coords.longitude,
                  accuracy: pos.coords.accuracy,
                  timestamp: pos.timestamp,
                  is_mocked: isMocked,
                };

                _latestCoords = fix;

                if (
                  !bestFix ||
                  (fix.accuracy !== null &&
                    fix.accuracy !== undefined &&
                    (bestFix.accuracy === null ||
                      bestFix.accuracy === undefined ||
                      fix.accuracy <= bestFix.accuracy))
                ) {
                  bestFix = fix;
                  _bestRecentCoords = fix;
                }

                
                if (fix.accuracy !== null && fix.accuracy !== undefined && fix.accuracy <= targetAccuracy) {
                  if (!isResolved) {
                    isResolved = true;
                    clearTimeout(timer);
                    cleanup();
                    resolve(fix);
                  }
                }
              }
            },
          );
        } catch {
          
          try {
            const oneShot = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Highest,
            });
            if (oneShot && oneShot.coords) {
              const fix: LocationCoords = {
                latitude: oneShot.coords.latitude,
                longitude: oneShot.coords.longitude,
                accuracy: oneShot.coords.accuracy,
                timestamp: oneShot.timestamp,
                is_mocked: !!(oneShot.mocked || (oneShot.coords as any).isMocked),
              };
              bestFix = fix;
            }
          } catch {}

          if (!isResolved) {
            isResolved = true;
            clearTimeout(timer);
            cleanup();
            resolve(bestFix);
          }
        }
      });

      const result = await convergencePromise;
      if (result) return result;

      
      const fallbackPos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      if (fallbackPos && fallbackPos.coords) {
        return {
          latitude: fallbackPos.coords.latitude,
          longitude: fallbackPos.coords.longitude,
          accuracy: fallbackPos.coords.accuracy,
          timestamp: fallbackPos.timestamp,
          is_mocked: !!(fallbackPos.mocked || (fallbackPos.coords as any).isMocked),
        };
      }
    } catch (err) {
      console.warn('[LocationService] GPS convergence notice:', err);
    }

    
    try {
      const lastKnown = await Location.getLastKnownPositionAsync();
      if (lastKnown && lastKnown.coords) {
        const lastKnownMaxAge = Math.min(maxAgeMs, 2 * 60 * 1000);
        const isRecent = lastKnown.timestamp ? Date.now() - lastKnown.timestamp < lastKnownMaxAge : false;
        if (isRecent) {
          return {
            latitude: lastKnown.coords.latitude,
            longitude: lastKnown.coords.longitude,
            accuracy: lastKnown.coords.accuracy,
            timestamp: lastKnown.timestamp,
            is_mocked: !!(lastKnown.mocked || (lastKnown.coords as any).isMocked),
          };
        }
      }
    } catch {}

    const fallbackNow = Date.now();
    if (_bestRecentCoords?.timestamp && fallbackNow - _bestRecentCoords.timestamp < maxAgeMs) {
      return _bestRecentCoords;
    }
    if (_latestCoords?.timestamp && fallbackNow - _latestCoords.timestamp < maxAgeMs) {
      return _latestCoords;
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

