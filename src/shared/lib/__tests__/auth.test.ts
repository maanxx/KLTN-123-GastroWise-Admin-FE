import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ACCESS_TOKEN_KEY,
  ADMIN_ONLY_ROUTE_PREFIXES,
  ADMIN_USER_KEY,
  canAccessAdminRoute,
  canManageTargetUser,
  clearAuthStorage,
  extractApiErrorMessage,
  getAssignableRoles,
  getStoredAccessToken,
  getStoredUser,
  isAdminRole,
  isAllowedPortalRole,
  isSuperAdminRole,
  setAuthSession,
} from '../auth';

interface MockStorageOptions {
  throwOnGet?: boolean;
  throwOnSet?: boolean;
  throwOnRemove?: boolean;
  initial?: Record<string, string>;
}

function createMockWindow(options: MockStorageOptions = {}) {
  const store = new Map<string, string>(Object.entries(options.initial ?? {}));

  const localStorage = {
    getItem(key: string): string | null {
      if (options.throwOnGet) throw new Error('storage read blocked');
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      if (options.throwOnSet) throw new Error('storage write blocked');
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      if (options.throwOnRemove) throw new Error('storage remove blocked');
      store.delete(key);
    },
  };

  return { store, windowObj: { localStorage } };
}

describe('Portal Role & RBAC Helpers', () => {
  it('allows super_admin, admin, and owner roles into Admin Portal', () => {
    assert.equal(isAllowedPortalRole('super_admin'), true);
    assert.equal(isAllowedPortalRole('admin'), true);
    assert.equal(isAllowedPortalRole('owner'), true);

    assert.equal(isAllowedPortalRole('user'), false);
    assert.equal(isAllowedPortalRole('merchant'), false);
    assert.equal(isAllowedPortalRole('restaurant_owner'), false);
    assert.equal(isAllowedPortalRole('ADMIN'), false);
    assert.equal(isAllowedPortalRole(''), false);
    assert.equal(isAllowedPortalRole(null), false);
    assert.equal(isAllowedPortalRole(undefined), false);
  });

  it('identifies admin and super_admin roles accurately for Admin capabilities', () => {
    assert.equal(isSuperAdminRole('super_admin'), true);
    assert.equal(isSuperAdminRole('admin'), false);
    assert.equal(isSuperAdminRole('owner'), false);

    assert.equal(isAdminRole('super_admin'), true);
    assert.equal(isAdminRole('admin'), true);
    assert.equal(isAdminRole('owner'), false);
    assert.equal(isAdminRole('user'), false);
    assert.equal(isAdminRole(null), false);
    assert.equal(isAdminRole(undefined), false);
  });

  it('enforces super_admin > admin user management hierarchy in UI helpers', () => {
    assert.equal(canManageTargetUser('super_admin', 'super_admin'), true);
    assert.equal(canManageTargetUser('super_admin', 'admin'), true);
    assert.equal(canManageTargetUser('admin', 'super_admin'), false);
    assert.equal(canManageTargetUser('admin', 'admin'), true);
    assert.equal(canManageTargetUser('admin', 'owner'), true);
    assert.equal(canManageTargetUser('admin', 'user'), true);
    assert.equal(canManageTargetUser('owner', 'user'), false);

    assert.deepEqual(getAssignableRoles('super_admin'), [
      'user',
      'owner',
      'admin',
      'super_admin',
    ]);
    assert.deepEqual(getAssignableRoles('admin'), ['user', 'owner', 'admin']);
    assert.deepEqual(getAssignableRoles('owner'), []);
    assert.deepEqual(getAssignableRoles('user'), []);
  });

  it('denies all routes when role is not an allowed portal role', () => {
    const blockedRoles = ['user', 'merchant', 'guest', '', null, undefined];
    const routes = ['/', '/restaurants', '/menu', '/reviews', '/ai-insights', '/users'];

    for (const role of blockedRoles) {
      for (const route of routes) {
        assert.equal(
          canAccessAdminRoute(route, role),
          false,
          `Expected role=${String(role)} to be denied for ${route}`,
        );
      }
    }
  });

  it('permits shared operational routes for both admin and owner', () => {
    const sharedRoutes = ['/', '/restaurants', '/restaurants/123', '/menu', '/reviews', '/ai-insights'];

    for (const route of sharedRoutes) {
      assert.equal(canAccessAdminRoute(route, 'admin'), true);
      assert.equal(canAccessAdminRoute(route, 'owner'), true);
    }
  });

  it('restricts Admin-only route prefixes exclusively to admin role', () => {
    assert.deepEqual([...ADMIN_ONLY_ROUTE_PREFIXES], ['/users', '/itineraries', '/contacts', '/data-quality']);

    const adminOnlyPaths = [
      '/users',
      '/users/674a1f',
      '/itineraries',
      '/itineraries/all',
      '/contacts',
      '/contacts/pending',
      '/data-quality',
      '/data-quality/review',
    ];

    for (const pathname of adminOnlyPaths) {
      assert.equal(canAccessAdminRoute(pathname, 'super_admin'), true);
      assert.equal(canAccessAdminRoute(pathname, 'admin'), true);
      assert.equal(canAccessAdminRoute(pathname, 'owner'), false);
    }

    // Prefix boundary check: partial segment matches are not treated as child routes
    assert.equal(canAccessAdminRoute('/users-info', 'owner'), true);
    assert.equal(canAccessAdminRoute('/data-quality', 'user'), false);
    assert.equal(canAccessAdminRoute('/data-quality', undefined), false);
  });
});

describe('Token Storage & Clearing Helpers', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('fails closed cleanly during SSR when window is undefined', () => {
    delete (globalThis as { window?: unknown }).window;

    assert.equal(getStoredAccessToken(), null);
    assert.equal(getStoredUser(), null);
    assert.doesNotThrow(() => setAuthSession('token-123', { role: 'admin' }));
    assert.doesNotThrow(() => clearAuthStorage());
  });

  it('stores canonical session keys and purges legacy keys on setAuthSession', () => {
    const { store, windowObj } = createMockWindow({
      initial: {
        token: 'legacy-token',
        admin_token: 'legacy-admin-token',
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        user: '{"role":"user"}',
      },
    });
    (globalThis as { window?: unknown }).window = windowObj;

    setAuthSession('  jwt-access-abc  ', {
      id: 'u1',
      email: 'admin@gastrowise.test',
      role: 'admin',
    });

    assert.equal(store.has('token'), false);
    assert.equal(store.has('admin_token'), false);
    assert.equal(store.has('accessToken'), false);
    assert.equal(store.has('refreshToken'), false);
    assert.equal(store.has('user'), false);

    assert.equal(getStoredAccessToken(), 'jwt-access-abc');
    assert.deepEqual(getStoredUser(), {
      id: 'u1',
      email: 'admin@gastrowise.test',
      role: 'admin',
    });
  });

  it('clears both canonical and legacy keys on clearAuthStorage', () => {
    const { store, windowObj } = createMockWindow({
      initial: {
        [ADMIN_ACCESS_TOKEN_KEY]: 'jwt-active',
        [ADMIN_USER_KEY]: '{"role":"owner"}',
        admin_token: 'stale-admin-token',
        refreshToken: 'stale-refresh',
      },
    });
    (globalThis as { window?: unknown }).window = windowObj;

    clearAuthStorage();

    assert.equal(getStoredAccessToken(), null);
    assert.equal(getStoredUser(), null);
    assert.equal(store.size, 0);
  });

  it('ignores blank tokens, malformed user JSON, and storage exceptions safely', () => {
    const { windowObj } = createMockWindow({
      initial: {
        [ADMIN_ACCESS_TOKEN_KEY]: '   ',
        [ADMIN_USER_KEY]: '{not-valid-json',
      },
    });
    (globalThis as { window?: unknown }).window = windowObj;

    assert.equal(getStoredAccessToken(), null);
    assert.equal(getStoredUser(), null);

    const throwing = createMockWindow({
      throwOnGet: true,
      throwOnSet: true,
      throwOnRemove: true,
    });
    (globalThis as { window?: unknown }).window = throwing.windowObj;

    assert.equal(getStoredAccessToken(), null);
    assert.equal(getStoredUser(), null);
    assert.doesNotThrow(() => setAuthSession('t', { role: 'admin' }));
    assert.doesNotThrow(() => clearAuthStorage());
  });
});

describe('extractApiErrorMessage', () => {
  it('extracts string or array validation error messages from API errors', () => {
    assert.equal(
      extractApiErrorMessage({
        response: { data: { message: ['email must be valid', 'password is required'] } },
      }),
      'email must be valid, password is required',
    );
    assert.equal(
      extractApiErrorMessage({
        response: { data: { message: 'Access Denied: You do not own this restaurant.' } },
      }),
      'Access Denied: You do not own this restaurant.',
    );
    assert.equal(extractApiErrorMessage(new Error('Network Error')), 'Network Error');
    assert.equal(extractApiErrorMessage({}, 'Custom fallback'), 'Custom fallback');
  });
});
