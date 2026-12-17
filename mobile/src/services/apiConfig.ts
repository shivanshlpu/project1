import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEYS = {
  TOKEN: '@ahtri_auth_token',
  REFRESH_TOKEN: '@ahtri_refresh_token',
  USER: '@ahtri_auth_user',
  SERVER_URL: '@ahtri_custom_server_url',
};

export const DEFAULT_API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://ahtri-backend.onrender.com';

export const PRESET_SERVER_URLS = [
  { label: 'Production Render Server', url: DEFAULT_API_URL, desc: 'Live enterprise cloud API' },
];

let refreshInFlightPromise: Promise<string | null> | null = null;

function hasAuthorizationHeader(headers?: HeadersInit): boolean {
  if (!headers) return false;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return Boolean(headers.get('Authorization') || headers.get('authorization'));
  }
  if (Array.isArray(headers)) {
    return headers.some(([k, v]) => k.toLowerCase() === 'authorization' && Boolean(v));
  }
  const rec = headers as Record<string, string>;
  return Boolean(rec.Authorization || rec.authorization);
}

function withUpdatedBearerToken(headers: HeadersInit | undefined, token: string): HeadersInit {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const next = new Headers(headers);
    next.set('Authorization', `Bearer ${token}`);
    return next;
  }
  if (Array.isArray(headers)) {
    const filtered = headers.filter(([k]) => k.toLowerCase() !== 'authorization');
    return [...filtered, ['Authorization', `Bearer ${token}`]];
  }
  const rec: Record<string, string> = { ...((headers as Record<string, string>) || {}) };
  delete rec.authorization;
  rec.Authorization = `Bearer ${token}`;
  return rec;
}

export const ApiConfig = {
  async getBaseUrl(): Promise<string> {
    try {
      if (
        typeof window !== 'undefined' &&
        window.location &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ) {
        return 'http://localhost:3000';
      }
      const custom = await AsyncStorage.getItem(STORAGE_KEYS.SERVER_URL);
      if (custom) return custom;
    } catch {}
    return DEFAULT_API_URL;
  },

  async setBaseUrl(_url: string): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.SERVER_URL, DEFAULT_API_URL);
  },

  async resetToDefault(): Promise<string> {
    await AsyncStorage.removeItem(STORAGE_KEYS.SERVER_URL);
    return DEFAULT_API_URL;
  },

  async getToken(): Promise<string | null> {
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.SERVER_URL);
      return await AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
    } catch {
      return null;
    }
  },

  async setToken(token: string): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, token);
  },

  async getRefreshToken(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
    } catch {
      return null;
    }
  },

  async setRefreshToken(refreshToken: string): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
  },

  async clearSession(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN);
    await AsyncStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    await AsyncStorage.removeItem(STORAGE_KEYS.USER);
    await AsyncStorage.removeItem(STORAGE_KEYS.SERVER_URL);
  },

  async setUser(user: any): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  },

  async getUser(): Promise<any | null> {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEYS.USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  async getAuthHeaders(overrideUserId?: string): Promise<Record<string, string>> {
    const token = await this.getToken();
    let uid = overrideUserId;
    if (!uid) {
      const u = await this.getUser();
      if (u?.id) uid = u.id;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (uid) {
      headers['x-user-id'] = uid;
    }
    return headers;
  },

  async refreshSession(): Promise<string | null> {
    if (refreshInFlightPromise) {
      return refreshInFlightPromise;
    }

    refreshInFlightPromise = (async () => {
      try {
        const refreshToken = await this.getRefreshToken();
        if (!refreshToken) return null;

        const baseUrl = await this.getBaseUrl();
        const res = await fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });

        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            await this.clearSession();
            await AsyncStorage.removeItem('@ahtri_mobile_session').catch(() => {});
          }
          return null;
        }

        const data = await res.json();
        if (!data?.access_token) return null;

        await this.setToken(data.access_token);
        if (data.refresh_token) {
          await this.setRefreshToken(data.refresh_token);
        }

        const existingUser = await this.getUser();
        if (existingUser) {
          const updatedUser = {
            ...existingUser,
            ...(data.user || {}),
            token: data.access_token,
            ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
          };
          await this.setUser(updatedUser);
          await AsyncStorage.setItem('@ahtri_mobile_session', JSON.stringify(updatedUser)).catch(() => {});
        }

        return String(data.access_token);
      } catch {
        return null;
      } finally {
        refreshInFlightPromise = null;
      }
    })();

    return refreshInFlightPromise;
  },

  warmupServer(): void {
    this.getBaseUrl()
      .then((baseUrl) => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 25000);
        return fetch(`${baseUrl}/health`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        })
          .then(() => clearTimeout(timeoutId))
          .catch(() => clearTimeout(timeoutId));
      })
      .catch(() => {});
  },

  async fetchWithRetry(
    url: string,
    options: RequestInit = {},
    maxRetries = 2,
    timeoutMs = 15000
  ): Promise<Response> {
    let lastError: any = null;
    let activeOptions: RequestInit = options;
    let attemptedRefresh = false;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(url, {
          ...activeOptions,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (
          response.status === 401 &&
          !attemptedRefresh &&
          hasAuthorizationHeader(activeOptions.headers) &&
          !url.includes('/auth/login') &&
          !url.includes('/auth/refresh')
        ) {
          attemptedRefresh = true;
          const newToken = await this.refreshSession();
          if (newToken) {
            activeOptions = {
              ...activeOptions,
              headers: withUpdatedBearerToken(activeOptions.headers, newToken),
            };
            attempt--;
            continue;
          }
        }

        if ([502, 503, 504].includes(response.status) && attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }

        return response;
      } catch (err: any) {
        clearTimeout(timeoutId);
        lastError = err;
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }
    }
    throw lastError || new Error('Server request failed after retries');
  },

  async testConnection(targetUrl?: string): Promise<{ ok: boolean; message: string; latency?: number; data?: any }> {
    const baseUrl = targetUrl || (await this.getBaseUrl());
    const start = Date.now();

    try {
      const res = await this.fetchWithRetry(
        `${baseUrl}/health`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
        2,
        18000
      );

      const elapsed = Date.now() - start;

      if (res.ok) {
        const data = await res.json();
        return {
          ok: true,
          message: `Connected successfully (${elapsed}ms • HTTP ${res.status} OK)`,
          latency: elapsed,
          data,
        };
      } else {
        return {
          ok: false,
          message: `Server returned HTTP ${res.status}`,
        };
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          ok: false,
          message: 'Connection timed out. Server may be spinning up from sleep.',
        };
      }
      return {
        ok: false,
        message: err?.message || 'Could not reach server.',
      };
    }
  },
};
