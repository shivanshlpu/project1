const store = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => store.get(key) ?? null),
    setItem: jest.fn(async (key: string, val: string) => {
      store.set(key, val);
    }),
    removeItem: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiConfig } from './apiConfig';

describe('ApiConfig auth token sync & 401 refresh resilience', () => {
  beforeEach(async () => {
    store.clear();
    jest.clearAllMocks();
    await ApiConfig.clearSession();
    (global as any).fetch = jest.fn();
  });

  it('provides in-memory token immediately via getAuthHeaders even before AsyncStorage flush', async () => {
    (AsyncStorage.setItem as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(resolve, 100)),
    );

    const setPromise = ApiConfig.setToken('jwt-immediate-123');
    const headers = await ApiConfig.getAuthHeaders('usr-mr-01');
    await setPromise;

    expect(headers.Authorization).toBe('Bearer jwt-immediate-123');
    expect(headers['x-user-id']).toBe('usr-mr-01');
  });

  it('authorizedFetch refreshes expired JWT on 401 and retries request with new Bearer token', async () => {
    await ApiConfig.setToken('expired-jwt');
    await ApiConfig.setRefreshToken('valid-refresh-rt');

    const mockFetch = (global as any).fetch as jest.Mock;
    mockFetch
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: async () => ({
          access_token: 'fresh-jwt-456',
          refresh_token: 'rotated-rt-789',
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: async () => ([{ id: 'task-1', status: 'COMPLETED' }]),
      });

    const res = await ApiConfig.authorizedFetch('/tasks?mr_id=usr-mr-01');
    expect(res.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    const retryCallHeaders = mockFetch.mock.calls[2][1].headers;
    expect(retryCallHeaders.Authorization).toBe('Bearer fresh-jwt-456');
  });

  it('notifies sessionInvalidated listeners when refresh token is rejected with 401', async () => {
    await ApiConfig.setToken('expired-jwt');
    await ApiConfig.setRefreshToken('revoked-rt');

    const onInvalid = jest.fn();
    const unsubscribe = ApiConfig.onSessionInvalidated(onInvalid);

    const mockFetch = (global as any).fetch as jest.Mock;
    mockFetch.mockResolvedValueOnce({ status: 401, ok: false });

    const newToken = await ApiConfig.refreshSession();
    unsubscribe();

    expect(newToken).toBeNull();
    expect(onInvalid).toHaveBeenCalledTimes(1);
    expect(await ApiConfig.getToken()).toBeNull();
  });
});
