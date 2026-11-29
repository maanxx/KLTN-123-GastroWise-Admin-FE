import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import {
  ADMIN_ACCESS_TOKEN_KEY,
  ADMIN_USER_KEY,
  AUTH_UNAUTHORIZED_EVENT,
  getStoredAccessToken,
  getStoredUser,
  setAuthSession,
} from '../auth';
import {
  apiClient,
  authClient,
  DEFAULT_API_GATEWAY_URL,
  getApiGatewayBaseUrl,
  restaurantClient,
} from '../axios';

function installMockBrowser(pathname = '/restaurants') {
  const store = new Map<string, string>();
  const dispatchedEvents: string[] = [];
  const replaceCalls: string[] = [];

  const mockWindow = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, val: string) => {
        store.set(key, String(val));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    location: {
      pathname,
      replace: (url: string) => {
        replaceCalls.push(url);
      },
    },
    dispatchEvent: (event: Event) => {
      dispatchedEvents.push(event.type);
      return true;
    },
  };

  (globalThis as { window?: unknown }).window = mockWindow;
  return { store, dispatchedEvents, replaceCalls, mockWindow };
}

function buildAxiosError(
  status: number,
  url: string,
  message = 'Unauthorized',
): Error & {
  config: InternalAxiosRequestConfig;
  response: AxiosResponse;
} {
  const config = { url, headers: {} } as InternalAxiosRequestConfig;
  const err = new Error(message) as Error & {
    config: InternalAxiosRequestConfig;
    response: AxiosResponse;
  };
  err.config = config;
  err.response = {
    status,
    statusText: message,
    headers: {},
    config,
    data: { message },
  };
  return err;
}

describe('Gateway Client Configuration & Authentication Failure Handling', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalEnvApiUrl = process.env.NEXT_PUBLIC_API_URL;
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    if (originalEnvApiUrl === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = originalEnvApiUrl;
    }
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('defaults Gateway base URL to port 8080 /api/v1 and shares single client instance', () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    assert.equal(getApiGatewayBaseUrl(), 'http://localhost:8080/api/v1');
    assert.equal(DEFAULT_API_GATEWAY_URL, 'http://localhost:8080/api/v1');

    process.env.NEXT_PUBLIC_API_URL = '  http://127.0.0.1:8080/api/v1/// ';
    assert.equal(getApiGatewayBaseUrl(), 'http://127.0.0.1:8080/api/v1');

    process.env.NEXT_PUBLIC_API_URL = '   ';
    assert.equal(getApiGatewayBaseUrl(), DEFAULT_API_GATEWAY_URL);

    assert.equal(authClient, apiClient);
    assert.equal(restaurantClient, apiClient);
  });

  it('attaches Bearer token from localStorage on outgoing requests when signed in', async () => {
    installMockBrowser('/restaurants');
    setAuthSession('valid-jwt-token', { role: 'admin', email: 'admin@gastrowise.test' });

    let capturedAuthHeader: unknown;
    apiClient.defaults.adapter = async (config) => {
      capturedAuthHeader = config.headers?.Authorization;
      return {
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const res = await apiClient.get('/auth/profile');
    assert.equal(res.status, 200);
    assert.equal(capturedAuthHeader, 'Bearer valid-jwt-token');
  });

  it('clears storage, emits unauthorized event, and redirects to /login on 401 outside /login', async () => {
    const { store, dispatchedEvents, replaceCalls } = installMockBrowser('/restaurants');
    store.set(ADMIN_ACCESS_TOKEN_KEY, 'expired-jwt');
    store.set(ADMIN_USER_KEY, JSON.stringify({ role: 'admin' }));
    store.set('admin_token', 'legacy-token');

    apiClient.defaults.adapter = async (config) => {
      throw buildAxiosError(401, config.url || '/auth/profile');
    };

    await assert.rejects(() => apiClient.get('/auth/profile'));

    assert.equal(getStoredAccessToken(), null);
    assert.equal(getStoredUser(), null);
    assert.equal(store.has('admin_token'), false);
    assert.deepEqual(dispatchedEvents, [AUTH_UNAUTHORIZED_EVENT]);
    assert.deepEqual(replaceCalls, ['/login']);
  });

  it('clears storage on 401 while on /login without triggering redirect loop', async () => {
    const { dispatchedEvents, replaceCalls } = installMockBrowser('/login');
    setAuthSession('expired-jwt', { role: 'admin' });

    apiClient.defaults.adapter = async (config) => {
      throw buildAxiosError(401, config.url || '/auth/profile');
    };

    await assert.rejects(() => apiClient.get('/auth/profile'));

    assert.equal(getStoredAccessToken(), null);
    assert.deepEqual(dispatchedEvents, [AUTH_UNAUTHORIZED_EVENT]);
    assert.deepEqual(replaceCalls, []);
  });

  it('does not hijack POST /auth/login 401 failures with forced redirects', async () => {
    const { dispatchedEvents, replaceCalls } = installMockBrowser('/login');
    setAuthSession('existing-stale-token', { role: 'owner' });

    apiClient.defaults.adapter = async (config) => {
      throw buildAxiosError(401, config.url || '/auth/login', 'Invalid credentials');
    };

    await assert.rejects(() => apiClient.post('/auth/login', { email: 'x', password: 'y' }));

    assert.equal(dispatchedEvents.length, 0);
    assert.equal(replaceCalls.length, 0);
  });

  it('preserves session and avoids forced logout redirect on 403 Forbidden RBAC denial', async () => {
    const { dispatchedEvents, replaceCalls } = installMockBrowser('/restaurants');
    setAuthSession('valid-owner-jwt', { role: 'owner', email: 'owner@gastrowise.test' });

    apiClient.defaults.adapter = async (config) => {
      throw buildAxiosError(403, config.url || '/restaurants/123', 'Access Denied: You do not own this restaurant.');
    };

    await assert.rejects(() => apiClient.patch('/restaurants/123', { status: 'closed' }));

    assert.equal(getStoredAccessToken(), 'valid-owner-jwt');
    assert.equal(dispatchedEvents.length, 0);
    assert.equal(replaceCalls.length, 0);
  });
});
