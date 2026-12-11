import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ACCESS_TOKEN_KEY,
  ADMIN_PERMISSIONS,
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
  missingRoutePermissions,
  setAuthSession,
  type AdminPermission,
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

  const superAdmin = { id: 'sa-1', role: 'super_admin', permissions: [] };
  const otherSuperAdmin = { id: 'sa-2', role: 'super_admin' };
  const adminFull = { id: 'ad-1', role: 'admin', permissions: ['users.manage', 'users.read'] };
  const adminNone = { id: 'ad-2', role: 'admin', permissions: [] };
  const owner = { id: 'ow-1', role: 'owner', permissions: ['users.manage'] };
  const plainUser = { id: 'us-1', role: 'user' };

  it('enforces super_admin > admin user management hierarchy in UI helpers', () => {
    assert.equal(canManageTargetUser(superAdmin, otherSuperAdmin), true);
    assert.equal(canManageTargetUser(superAdmin, adminNone), true);
    assert.equal(canManageTargetUser(adminFull, otherSuperAdmin), false);
    // Admins only manage user/owner accounts (BE #54 returns 403 otherwise).
    assert.equal(canManageTargetUser(adminFull, adminNone), false);
    assert.equal(canManageTargetUser(adminFull, owner), true);
    assert.equal(canManageTargetUser(adminFull, plainUser), true);
    // users.manage is required; owners never manage users even with a stored list.
    assert.equal(canManageTargetUser(adminNone, plainUser), false);
    assert.equal(canManageTargetUser(owner, plainUser), false);
    // Nobody manages its own account from the Users page.
    assert.equal(canManageTargetUser(superAdmin, { id: 'sa-1', role: 'super_admin' }), false);
    assert.equal(canManageTargetUser(null, plainUser), false);

    assert.deepEqual(getAssignableRoles(superAdmin), ['user', 'owner', 'admin', 'super_admin']);
    assert.deepEqual(getAssignableRoles(adminFull), ['user', 'owner']);
    assert.deepEqual(getAssignableRoles(adminNone), []);
    assert.deepEqual(getAssignableRoles(owner), []);
    assert.deepEqual(getAssignableRoles(plainUser), []);
  });

  it('denies all routes when role is not an allowed portal role', () => {
    const blockedRoles = ['user', 'merchant', 'guest', 'ADMIN', '', null, undefined];
    const routes = ['/', '/restaurants', '/menu', '/reviews', '/ai-insights', '/users'];

    for (const role of blockedRoles) {
      for (const route of routes) {
        assert.equal(
          canAccessAdminRoute(route, { role, permissions: [...ADMIN_PERMISSIONS] }),
          false,
          `Expected role=${String(role)} to be denied for ${route}`,
        );
      }
    }
    assert.equal(canAccessAdminRoute('/', null), false);
    assert.equal(canAccessAdminRoute('/', undefined), false);
  });

  it('opens pages without a permission rule to every Portal role', () => {
    for (const route of ['/', '/ai-insights', '/settings']) {
      assert.equal(canAccessAdminRoute(route, superAdmin), true);
      assert.equal(canAccessAdminRoute(route, adminNone), true);
      assert.equal(canAccessAdminRoute(route, owner), true);
    }
  });

  it('gates permission pages: super_admin always, admin by permission, owner only on owner-scoped pages', () => {
    const cases: Array<[string, AdminPermission, boolean]> = [
      ['/restaurants', 'restaurants.read', true],
      ['/restaurants/123', 'restaurants.read', true],
      ['/menu', 'menu.read', true],
      ['/reviews', 'reviews.read', false],
      ['/data-quality', 'data_quality.preview', false],
      ['/data-quality/review', 'data_quality.preview', false],
      ['/itineraries', 'itineraries.read', false],
      ['/bookings', 'itineraries.read', false],
      ['/contacts', 'contacts.read', false],
      ['/users', 'users.read', false],
      ['/users/674a1f', 'users.read', false],
    ];
    for (const [route, permission, ownerAllowed] of cases) {
      assert.equal(canAccessAdminRoute(route, superAdmin), true, `super_admin ${route}`);
      assert.equal(canAccessAdminRoute(route, adminNone), false, `admin without ${permission} ${route}`);
      assert.equal(
        canAccessAdminRoute(route, { role: 'admin', permissions: [permission] }),
        true,
        `admin with ${permission} ${route}`,
      );
      assert.equal(canAccessAdminRoute(route, owner), ownerAllowed, `owner ${route}`);
      assert.deepEqual(missingRoutePermissions(route, adminNone), [permission]);
      assert.deepEqual(missingRoutePermissions(route, superAdmin), []);
    }
  });

  it('matches route prefixes on segment boundaries and ignores query strings', () => {
    assert.equal(canAccessAdminRoute('/users-info', adminNone), true);
    assert.equal(canAccessAdminRoute('/users?tab=1', adminNone), false);
    assert.equal(canAccessAdminRoute('/users/', adminNone), false);
    assert.equal(canAccessAdminRoute('/data-quality', plainUser), false);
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
