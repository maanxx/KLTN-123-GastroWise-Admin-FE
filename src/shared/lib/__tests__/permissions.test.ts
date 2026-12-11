import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_PERMISSIONS,
  ROUTE_ACCESS_RULES,
  canAccessRoute,
  canManagePermissions,
  canManageTargetUser,
  effectivePermissions,
  findRouteAccessRule,
  getAssignableRoles,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  isAdminPermission,
  isOwnerActor,
  isOwnerOnlyRoute,
  isSameAccount,
  isSuperAdminActor,
  missingPermissions,
  missingRoutePermissions,
  normalizePermissions,
  normalizeRole,
  type AdminPermission,
  type PermissionActor,
} from '../permissions';

const superAdmin: PermissionActor = { id: 'sa-1', role: 'super_admin' };
const bareAdmin: PermissionActor = { id: 'ad-0', role: 'admin', permissions: [] };
const owner: PermissionActor = { id: 'ow-1', role: 'owner' };
const user: PermissionActor = { id: 'us-1', role: 'user' };

function adminWith(...permissions: AdminPermission[]): PermissionActor {
  return { id: 'ad-1', role: 'admin', permissions };
}

/** Catalog of BE PR #54 (`libs/shared/src/rbac/admin-permissions.ts`), in order. */
const BACKEND_CATALOG = [
  'restaurants.read',
  'restaurants.create',
  'restaurants.update',
  'restaurants.delete',
  'restaurants.approve',
  'menu.read',
  'menu.create',
  'menu.update',
  'menu.delete',
  'reviews.read',
  'reviews.moderate',
  'users.read',
  'users.manage',
  'data_quality.preview',
  'data_quality.approve',
  'data_quality.reject',
  'contacts.read',
  'contacts.manage',
  'itineraries.read',
  'itineraries.manage',
  'analytics.read',
  'system.maintenance',
];

describe('permission catalog', () => {
  it('matches the BE #54 catalog exactly (names and order)', () => {
    assert.deepEqual([...ADMIN_PERMISSIONS], BACKEND_CATALOG);
  });

  it('has no grantable permission to manage permissions', () => {
    assert.equal(
      (ADMIN_PERMISSIONS as readonly string[]).some(
        (p) => p.startsWith('permissions.') || p.endsWith('.permissions'),
      ),
      false,
    );
  });

  it('recognises only catalog names', () => {
    assert.equal(isAdminPermission('menu.read'), true);
    assert.equal(isAdminPermission('menu.READ'), false);
    assert.equal(isAdminPermission(' menu.read'), false);
    assert.equal(isAdminPermission('menu.*'), false);
    assert.equal(isAdminPermission(undefined), false);
    assert.equal(isAdminPermission(42), false);
  });
});

describe('normalizeRole / normalizePermissions', () => {
  it('normalizes role strings and fails closed on non-strings', () => {
    assert.equal(normalizeRole(' Admin '), 'admin');
    assert.equal(normalizeRole(null), '');
    assert.equal(normalizeRole({ role: 'admin' }), '');
  });

  it('drops unknown, malformed and duplicate entries and keeps catalog order', () => {
    assert.deepEqual(
      normalizePermissions(['users.read', 'menu.read', 'users.read', 'menu.*', 7, null, 'MENU.READ']),
      ['menu.read', 'users.read'],
    );
    assert.deepEqual(normalizePermissions('menu.read'), []);
    assert.deepEqual(normalizePermissions(null), []);
    assert.deepEqual(normalizePermissions({ 0: 'menu.read', length: 1 }), []);
  });
});

describe('effectivePermissions: stored list only counts for admin', () => {
  it('returns the normalized stored list for admin', () => {
    assert.deepEqual(effectivePermissions(adminWith('users.read', 'menu.read')), [
      'menu.read',
      'users.read',
    ]);
  });

  it('ignores permissions stored on any other role (no implicit grant by role)', () => {
    for (const role of ['owner', 'user', 'super_admin', 'restaurant_owner', '']) {
      assert.deepEqual(
        effectivePermissions({ role, permissions: [...ADMIN_PERMISSIONS] }),
        [],
        `role ${role || '(empty)'}`,
      );
    }
    assert.deepEqual(effectivePermissions(null), []);
    assert.deepEqual(effectivePermissions(undefined), []);
  });

  it('gives a new admin (no stored list) nothing', () => {
    assert.deepEqual(effectivePermissions({ role: 'admin' }), []);
    assert.deepEqual(effectivePermissions({ role: 'admin', permissions: null }), []);
  });
});

describe('hasPermission', () => {
  it('super_admin holds every permission implicitly', () => {
    for (const p of ADMIN_PERMISSIONS) {
      assert.equal(hasPermission(superAdmin, p), true, p);
    }
  });

  it('admin holds exactly the stored permissions', () => {
    const actor = adminWith('menu.read', 'menu.update');
    for (const p of ADMIN_PERMISSIONS) {
      assert.equal(hasPermission(actor, p), p === 'menu.read' || p === 'menu.update', p);
    }
  });

  it('admin without permissions holds none', () => {
    for (const p of ADMIN_PERMISSIONS) {
      assert.equal(hasPermission(bareAdmin, p), false, p);
    }
  });

  it('owner and user hold no admin permission, even with a forged list', () => {
    for (const actor of [owner, user]) {
      const forged = { ...actor, permissions: [...ADMIN_PERMISSIONS] };
      for (const p of ADMIN_PERMISSIONS) {
        assert.equal(hasPermission(forged, p), false, `${actor.role} ${p}`);
      }
    }
  });

  it('fails closed for a missing actor or role', () => {
    assert.equal(hasPermission(null, 'menu.read'), false);
    assert.equal(hasPermission(undefined, 'menu.read'), false);
    assert.equal(hasPermission({ permissions: ['menu.read'] }, 'menu.read'), false);
  });

  it('reads the role case-insensitively, like the backend', () => {
    assert.equal(hasPermission({ role: 'SUPER_ADMIN' }, 'users.manage'), true);
    assert.equal(hasPermission({ role: ' Admin ', permissions: ['menu.read'] }, 'menu.read'), true);
  });
});

describe('hasAnyPermission / hasAllPermissions / missingPermissions', () => {
  const actor = adminWith('menu.read', 'reviews.read');

  it('any: true if one matches, false for an empty list', () => {
    assert.equal(hasAnyPermission(actor, ['users.read', 'menu.read']), true);
    assert.equal(hasAnyPermission(actor, ['users.read', 'users.manage']), false);
    assert.equal(hasAnyPermission(actor, []), false);
    assert.equal(hasAnyPermission(superAdmin, []), false);
  });

  it('all: true only when every one matches; an empty list fails closed', () => {
    assert.equal(hasAllPermissions(actor, ['menu.read', 'reviews.read']), true);
    assert.equal(hasAllPermissions(actor, ['menu.read', 'menu.update']), false);
    assert.equal(hasAllPermissions(actor, []), false);
    assert.equal(hasAllPermissions(superAdmin, ['users.manage', 'system.maintenance']), true);
  });

  it('missing: lists what the actor lacks, in the order asked', () => {
    assert.deepEqual(missingPermissions(actor, ['menu.update', 'menu.read', 'users.read']), [
      'menu.update',
      'users.read',
    ]);
    assert.deepEqual(missingPermissions(superAdmin, ['menu.update']), []);
    assert.deepEqual(missingPermissions(owner, ['menu.read']), ['menu.read']);
  });
});

describe('role helpers', () => {
  it('detects super_admin and owner', () => {
    assert.equal(isSuperAdminActor(superAdmin), true);
    assert.equal(isSuperAdminActor(adminWith(...ADMIN_PERMISSIONS)), false);
    assert.equal(isSuperAdminActor(null), false);
    assert.equal(isOwnerActor(owner), true);
    assert.equal(isOwnerActor(bareAdmin), false);
    assert.equal(isOwnerActor(undefined), false);
  });

  it('compares accounts by id or _id and never matches empty ids', () => {
    assert.equal(isSameAccount({ id: 'a' }, { _id: 'a' }), true);
    assert.equal(isSameAccount({ _id: 'a' }, { id: 'b' }), false);
    assert.equal(isSameAccount({}, {}), false);
    assert.equal(isSameAccount({ id: '' }, { id: '' }), false);
    assert.equal(isSameAccount(null, { id: 'a' }), false);
  });
});

describe('route rules', () => {
  /** Data endpoint of each page and the permission BE #54 requires on it. */
  const EXPECTED: Record<string, { permission: AdminPermission; ownerAllowed: boolean }> = {
    '/restaurants': { permission: 'restaurants.read', ownerAllowed: true }, // GET /admin/restaurants (OwnerScoped)
    '/menu': { permission: 'menu.read', ownerAllowed: true }, // GET /admin/menu-items (OwnerScoped)
    '/reviews': { permission: 'reviews.read', ownerAllowed: false }, // GET /admin/reviews (admin only)
    '/data-quality': { permission: 'data_quality.preview', ownerAllowed: false }, // GET /restaurants/admin/review-queue
    '/itineraries': { permission: 'itineraries.read', ownerAllowed: false }, // GET /itineraries/all
    '/bookings': { permission: 'itineraries.read', ownerAllowed: false }, // redirects to /itineraries
    '/contacts': { permission: 'contacts.read', ownerAllowed: false }, // GET /contacts
    '/users': { permission: 'users.read', ownerAllowed: false }, // GET /users
  };
  /** Pages an admin opens with a permission (owner-only pages excluded). */
  const PERMISSION_RULES = ROUTE_ACCESS_RULES.filter((rule) => !rule.ownerOnly);

  it('requires the read permission of each page data endpoint', () => {
    assert.equal(PERMISSION_RULES.length, Object.keys(EXPECTED).length);
    for (const rule of PERMISSION_RULES) {
      const expected = EXPECTED[rule.prefix];
      assert.ok(expected, `unexpected rule ${rule.prefix}`);
      assert.deepEqual([...rule.permissions], [expected.permission], rule.prefix);
      assert.equal(rule.ownerAllowed, expected.ownerAllowed, rule.prefix);
    }
  });

  it('matches whole segments only and ignores query, hash and trailing slashes', () => {
    assert.equal(findRouteAccessRule('/users')?.prefix, '/users');
    assert.equal(findRouteAccessRule('/users/')?.prefix, '/users');
    assert.equal(findRouteAccessRule('/users/abc/edit')?.prefix, '/users');
    assert.equal(findRouteAccessRule('/users?tab=x#top')?.prefix, '/users');
    assert.equal(findRouteAccessRule('/usersettings'), null);
    assert.equal(findRouteAccessRule('/menu-items'), null);
    assert.equal(findRouteAccessRule('/'), null);
    assert.equal(findRouteAccessRule(''), null);
  });

  it('an admin with no permissions reaches only pages without a rule', () => {
    for (const path of ['/', '/ai-insights', '/settings']) {
      assert.equal(canAccessRoute(path, bareAdmin), true, path);
    }
    for (const rule of ROUTE_ACCESS_RULES) {
      assert.equal(canAccessRoute(rule.prefix, bareAdmin), false, rule.prefix);
      assert.deepEqual(missingRoutePermissions(rule.prefix, bareAdmin), [...rule.permissions]);
    }
  });

  it('each permission opens exactly its own page(s) for an admin', () => {
    for (const rule of PERMISSION_RULES) {
      const actor = adminWith(...rule.permissions);
      for (const other of PERMISSION_RULES) {
        const shouldOpen = other.permissions.every((p) => rule.permissions.includes(p));
        assert.equal(
          canAccessRoute(other.prefix, actor),
          shouldOpen,
          `${rule.permissions.join(',')} -> ${other.prefix}`,
        );
      }
    }
  });

  it('a write permission alone does not open the page (no implicit read)', () => {
    const actor = adminWith('menu.create', 'menu.update', 'menu.delete', 'users.manage', 'reviews.moderate');
    assert.equal(canAccessRoute('/menu', actor), false);
    assert.equal(canAccessRoute('/users', actor), false);
    assert.equal(canAccessRoute('/reviews', actor), false);
  });

  it('super_admin reaches every permission page', () => {
    for (const rule of PERMISSION_RULES) {
      assert.equal(canAccessRoute(rule.prefix, superAdmin), true, rule.prefix);
      assert.deepEqual(missingRoutePermissions(rule.prefix, superAdmin), []);
    }
  });

  describe('/owner-reviews (GET/PATCH /admin/owner/reviews is @Roles(\'owner\'), BE #55)', () => {
    it('is the only owner-only rule and needs no permission', () => {
      const ownerOnly = ROUTE_ACCESS_RULES.filter((rule) => rule.ownerOnly);
      assert.deepEqual(
        ownerOnly.map((rule) => ({ ...rule, permissions: [...rule.permissions] })),
        [{ prefix: '/owner-reviews', permissions: [], ownerAllowed: true, ownerOnly: true }],
      );
      assert.equal(isOwnerOnlyRoute('/owner-reviews'), true);
      assert.equal(isOwnerOnlyRoute('/owner-reviews/abc?x=1'), true);
      assert.equal(isOwnerOnlyRoute('/reviews'), false);
      assert.equal(isOwnerOnlyRoute('/'), false);
    });

    it('opens for owner only, whatever is stored on the account', () => {
      assert.equal(canAccessRoute('/owner-reviews', owner), true);
      assert.equal(canAccessRoute('/owner-reviews', { ...owner, permissions: [] }), true);
    });

    it('is refused to super_admin, admins with every permission, and users (backend answers 403)', () => {
      const fullAdmin = adminWith(...ADMIN_PERMISSIONS);
      for (const actor of [superAdmin, fullAdmin, bareAdmin, user, { role: 'restaurant_owner' }]) {
        assert.equal(canAccessRoute('/owner-reviews', actor), false, String(actor.role));
      }
    });

    it('does not give owners the admin review page', () => {
      assert.equal(canAccessRoute('/reviews', owner), false);
      assert.equal(canAccessRoute('/reviews', { ...owner, permissions: [...ADMIN_PERMISSIONS] }), false);
      assert.equal(findRouteAccessRule('/owner-reviews')?.prefix, '/owner-reviews');
      assert.equal(findRouteAccessRule('/reviews')?.prefix, '/reviews');
    });
  });

  it('owner reaches only owner-scoped pages, whatever is stored on the account', () => {
    const forgedOwner = { ...owner, permissions: [...ADMIN_PERMISSIONS] };
    for (const rule of ROUTE_ACCESS_RULES) {
      assert.equal(canAccessRoute(rule.prefix, forgedOwner), rule.ownerAllowed, rule.prefix);
    }
    assert.equal(canAccessRoute('/', forgedOwner), true);
  });

  it('blocks every page for user, unknown, alias or non-canonical roles', () => {
    const blocked: PermissionActor[] = [
      user,
      { role: 'restaurant_owner' },
      { role: 'Admin', permissions: [...ADMIN_PERMISSIONS] },
      { role: ' super_admin' },
      { role: '' },
      {},
    ];
    for (const actor of blocked) {
      for (const path of ['/', '/ai-insights', '/menu', '/users']) {
        assert.equal(canAccessRoute(path, actor), false, `${String(actor.role)} ${path}`);
      }
    }
    assert.equal(canAccessRoute('/', null), false);
    assert.equal(canAccessRoute('/', undefined), false);
  });

  it('gives the same answer for a page and its child segments (sidebar vs direct URL)', () => {
    const actors = [superAdmin, bareAdmin, owner, user, adminWith('users.read'), adminWith('menu.read')];
    for (const actor of actors) {
      for (const rule of ROUTE_ACCESS_RULES) {
        const top = canAccessRoute(rule.prefix, actor);
        assert.equal(canAccessRoute(`${rule.prefix}/123`, actor), top);
        assert.equal(canAccessRoute(`${rule.prefix}?page=2`, actor), top);
        assert.equal(canAccessRoute(`${rule.prefix}/`, actor), top);
      }
    }
  });
});

describe('user management rules (mirror of UsersController in BE #54)', () => {
  const manager = adminWith('users.read', 'users.manage');
  const reader = adminWith('users.read');
  const targets = {
    user: { id: 't-user', role: 'user' },
    owner: { id: 't-owner', role: 'owner' },
    admin: { id: 't-admin', role: 'admin' },
    superAdmin: { id: 't-sa', role: 'super_admin' },
    noRole: { id: 't-none' },
  };

  it('super_admin manages every other account but not itself', () => {
    for (const target of Object.values(targets)) {
      assert.equal(canManageTargetUser(superAdmin, target), true, String(target.id));
    }
    assert.equal(canManageTargetUser(superAdmin, { id: 'sa-1', role: 'super_admin' }), false);
  });

  it('admin with users.manage manages only user/owner accounts', () => {
    assert.equal(canManageTargetUser(manager, targets.user), true);
    assert.equal(canManageTargetUser(manager, targets.owner), true);
    assert.equal(canManageTargetUser(manager, targets.noRole), true);
    assert.equal(canManageTargetUser(manager, targets.admin), false);
    assert.equal(canManageTargetUser(manager, targets.superAdmin), false);
    assert.equal(canManageTargetUser(manager, { id: 'ad-1', role: 'user' }), false);
  });

  it('users.read alone, owner and user manage nobody', () => {
    for (const actor of [reader, bareAdmin, owner, user]) {
      for (const target of Object.values(targets)) {
        assert.equal(canManageTargetUser(actor, target), false, `${actor.role} -> ${target.id}`);
      }
    }
    assert.equal(canManageTargetUser(null, targets.user), false);
    assert.equal(canManageTargetUser(superAdmin, null), false);
  });

  it('assignable roles follow the same hierarchy', () => {
    assert.deepEqual([...getAssignableRoles(superAdmin)], ['user', 'owner', 'admin', 'super_admin']);
    assert.deepEqual([...getAssignableRoles(manager)], ['user', 'owner']);
    assert.deepEqual([...getAssignableRoles(reader)], []);
    assert.deepEqual([...getAssignableRoles(owner)], []);
    assert.deepEqual([...getAssignableRoles(null)], []);
  });

  it('only super_admin manages permissions, and only of admin accounts', () => {
    assert.equal(canManagePermissions(superAdmin), true);
    assert.equal(canManagePermissions(superAdmin, targets.admin), true);
    assert.equal(canManagePermissions(superAdmin, targets.user), false);
    assert.equal(canManagePermissions(superAdmin, targets.owner), false);
    assert.equal(canManagePermissions(superAdmin, targets.superAdmin), false);
    assert.equal(canManagePermissions(superAdmin, null), false);
    const fullAdmin = adminWith(...ADMIN_PERMISSIONS);
    assert.equal(canManagePermissions(fullAdmin), false);
    assert.equal(canManagePermissions(fullAdmin, targets.admin), false);
    assert.equal(canManagePermissions(fullAdmin, { id: 'ad-1', role: 'admin' }), false);
    assert.equal(canManagePermissions(owner, targets.admin), false);
  });
});
