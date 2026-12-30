jest.mock('expo-location', () => ({
  Accuracy: {
    BestForNavigation: 6,
    Highest: 5,
    High: 4,
  },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  enableNetworkProviderAsync: jest.fn(async () => {}),
  watchPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(async () => null),
}));

import * as Location from 'expo-location';
import { LocationService } from './locationService';

describe('LocationService fast GPS reuse & indoor convergence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    LocationService.stopWatching();
    LocationService.clearCache();
  });

  afterEach(() => {
    jest.useRealTimers();
    LocationService.stopWatching();
    LocationService.clearCache();
  });

  it('reuses cached coordinates under 30000ms and <= 45m accuracy without waiting on GPS watch', async () => {
    const watchMock = Location.watchPositionAsync as jest.Mock;
    watchMock.mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
      cb({
        coords: { latitude: 23.2962, longitude: 81.3537, accuracy: 38 },
        timestamp: Date.now() - 5000,
        mocked: false,
      });
      return { remove: jest.fn() };
    });

    const unsub = await LocationService.startWatching();
    expect(watchMock).toHaveBeenCalledTimes(1);

    // Advance 20 seconds (< 30000ms) -> cached 38m fix should be fast-reused immediately
    jest.advanceTimersByTime(20000);
    const cached = await LocationService.getCurrentLocation({ timeoutMs: 12000, targetAccuracy: 25 });
    expect(cached).not.toBeNull();
    expect(cached?.latitude).toBe(23.2962);
    expect(cached?.accuracy).toBe(38);
    expect(watchMock).toHaveBeenCalledTimes(1);

    unsub();
  });

  it('does not reuse cached coordinates once >= 30000ms old', async () => {
    const watchMock = Location.watchPositionAsync as jest.Mock;
    watchMock
      .mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
        cb({
          coords: { latitude: 23.2962, longitude: 81.3537, accuracy: 18 },
          timestamp: Date.now(),
          mocked: false,
        });
        return { remove: jest.fn() };
      })
      .mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
        cb({
          coords: { latitude: 23.3001, longitude: 81.3601, accuracy: 15 },
          timestamp: Date.now(),
          mocked: false,
        });
        return { remove: jest.fn() };
      });

    const unsub = await LocationService.startWatching();
    jest.advanceTimersByTime(31000);

    const fresh = await LocationService.getCurrentLocation({ timeoutMs: 10000, targetAccuracy: 25 });
    expect(watchMock).toHaveBeenCalledTimes(2);
    expect(fresh?.latitude).toBe(23.3001);

    unsub();
  });

  it('resolves indoor moderate fix (<= 60m) after 2500ms stabilization instead of stalling 12s', async () => {
    const watchMock = Location.watchPositionAsync as jest.Mock;
    const removeSpy = jest.fn();
    watchMock.mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
      setTimeout(() => {
        cb({
          coords: { latitude: 23.297, longitude: 81.354, accuracy: 48 },
          timestamp: Date.now(),
          mocked: false,
        });
      }, 200);
      return { remove: removeSpy };
    });

    const promise = LocationService.getCurrentLocation({ timeoutMs: 12000, targetAccuracy: 25 });

    // Trigger 200ms fix + 2500ms convergence window (well under 12000ms)
    await jest.advanceTimersByTimeAsync(200);
    await jest.advanceTimersByTimeAsync(2500);

    const coords = await promise;
    expect(coords).not.toBeNull();
    expect(coords?.accuracy).toBe(48);
    expect(removeSpy).toHaveBeenCalled();
  });

  it('caps total wait at min(timeoutMs, 4500) once a usable fix arrives', async () => {
    const watchMock = Location.watchPositionAsync as jest.Mock;
    const removeSpy = jest.fn();
    watchMock.mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
      // Coarse fix at 500ms, usable 52m fix at 3500ms
      setTimeout(() => {
        cb({
          coords: { latitude: 23.297, longitude: 81.354, accuracy: 95 },
          timestamp: Date.now(),
          mocked: false,
        });
      }, 500);
      setTimeout(() => {
        cb({
          coords: { latitude: 23.2975, longitude: 81.3545, accuracy: 52 },
          timestamp: Date.now(),
          mocked: false,
        });
      }, 3500);
      return { remove: removeSpy };
    });

    const promise = LocationService.getCurrentLocation({ timeoutMs: 12000, targetAccuracy: 25 });

    await jest.advanceTimersByTimeAsync(3500);
    // Remaining up to 4500ms cap is 1000ms (less than 2500ms), so it resolves at 4500ms total
    await jest.advanceTimersByTimeAsync(1000);

    const coords = await promise;
    expect(coords?.accuracy).toBe(52);
    expect(removeSpy).toHaveBeenCalled();
  });

  it('preserves is_mocked anti-spoofing immediately and does not hide mock flag via cache', async () => {
    const watchMock = Location.watchPositionAsync as jest.Mock;
    const removeSpy = jest.fn();
    watchMock.mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
      cb({
        coords: { latitude: 23.2981, longitude: 81.3642, accuracy: 5, isMocked: true },
        timestamp: Date.now(),
        mocked: true,
      });
      return { remove: removeSpy };
    });

    const coords = await LocationService.getCurrentLocation({ timeoutMs: 10000, targetAccuracy: 25 });
    expect(coords?.is_mocked).toBe(true);
    expect(removeSpy).toHaveBeenCalled();

    // Subsequent call must NOT return cached mocked coordinate silently — must re-check live GPS
    watchMock.mockImplementationOnce(async (_opts: any, cb: (loc: any) => void) => {
      cb({
        coords: { latitude: 23.2982, longitude: 81.3643, accuracy: 12 },
        timestamp: Date.now(),
        mocked: false,
      });
      return { remove: jest.fn() };
    });

    const afterDisable = await LocationService.getCurrentLocation({ timeoutMs: 10000, targetAccuracy: 25 });
    expect(watchMock).toHaveBeenCalledTimes(2);
    expect(afterDisable?.is_mocked).toBe(false);
  });
});
