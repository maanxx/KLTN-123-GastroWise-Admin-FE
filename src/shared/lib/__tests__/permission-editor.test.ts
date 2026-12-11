import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSION_LABELS,
  PERMISSION_MODULE_LABELS,
  buildPermissionsPayload,
  compareWithLocalCatalog,
  diffPermissions,
  findPageAccessWarnings,
  groupPermissionCatalog,
  hasPermissionChanges,
  parsePermissionCatalog,
  permissionModule,
  setGroupPermissions,
  sortByCatalog,
  togglePermission,
} from '../../../modules/users/permission-editor';
import { ADMIN_PERMISSIONS } from '../permissions';

const CATALOG: string[] = [...ADMIN_PERMISSIONS];

describe('labels', () => {
  it('labels every catalog permission and module', () => {
    for (const p of ADMIN_PERMISSIONS) {
      assert.ok(PERMISSION_LABELS[p], `label for ${p}`);
      assert.ok(PERMISSION_MODULE_LABELS[permissionModule(p)], `module label for ${p}`);
    }
  });
});

describe('permissionModule', () => {
  it('returns the part before the first dot', () => {
    assert.equal(permissionModule('data_quality.approve'), 'data_quality');
    assert.equal(permissionModule('a.b.c'), 'a');
    assert.equal(permissionModule('nodot'), 'nodot');
    assert.equal(permissionModule('.leading'), '.leading');
  });
});

describe('parsePermissionCatalog (GET /admin/permissions)', () => {
  it('reads { permissions: string[] } and removes duplicates, keeping order', () => {
    assert.deepEqual(
      parsePermissionCatalog({ permissions: ['menu.read', 'users.read', 'menu.read'] }),
      ['menu.read', 'users.read'],
    );
    assert.deepEqual(parsePermissionCatalog({ permissions: [] }), []);
  });

  it('throws on a malformed body instead of guessing a catalog', () => {
    const bad: unknown[] = [
      null,
      undefined,
      [],
      'menu.read',
      {},
      { permissions: 'menu.read' },
      { permissions: ['menu.read', 3] },
      { permissions: ['menu.read', ''] },
      { data: { permissions: ['menu.read'] } },
    ];
    for (const body of bad) {
      assert.throws(() => parsePermissionCatalog(body), /không đúng định dạng/, JSON.stringify(body));
    }
  });
});

describe('compareWithLocalCatalog', () => {
  it('reports nothing when the server catalog equals the Portal copy', () => {
    assert.deepEqual(compareWithLocalCatalog(CATALOG), { unknownToPortal: [], missingOnServer: [] });
  });

  it('reports new server permissions and permissions the server dropped', () => {
    const server = [...CATALOG.filter((p) => p !== 'system.maintenance'), 'payments.refund'];
    assert.deepEqual(compareWithLocalCatalog(server), {
      unknownToPortal: ['payments.refund'],
      missingOnServer: ['system.maintenance'],
    });
  });
});

describe('groupPermissionCatalog', () => {
  it('groups by module in backend order with labels', () => {
    const groups = groupPermissionCatalog(CATALOG);
    assert.deepEqual(
      groups.map((g) => g.module),
      ['restaurants', 'menu', 'reviews', 'users', 'data_quality', 'contacts', 'itineraries', 'analytics', 'system'],
    );
    assert.equal(groups.reduce((n, g) => n + g.permissions.length, 0), CATALOG.length);
    const restaurants = groups[0];
    assert.equal(restaurants.label, 'Nhà hàng');
    assert.deepEqual(
      restaurants.permissions.map((p) => p.name),
      ['restaurants.read', 'restaurants.create', 'restaurants.update', 'restaurants.delete', 'restaurants.approve'],
    );
    assert.ok(restaurants.permissions.every((p) => p.known));
  });

  it('keeps unknown server permissions, labelled by their raw name', () => {
    const groups = groupPermissionCatalog(['menu.read', 'payments.refund', 'menu.update']);
    assert.deepEqual(
      groups.map((g) => [g.module, g.label, g.permissions.map((p) => [p.name, p.label, p.known])]),
      [
        ['menu', 'Thực đơn', [['menu.read', PERMISSION_LABELS['menu.read'], true], ['menu.update', PERMISSION_LABELS['menu.update'], true]]],
        ['payments', 'payments', [['payments.refund', 'payments.refund', false]]],
      ],
    );
  });

  it('returns no group for an empty catalog', () => {
    assert.deepEqual(groupPermissionCatalog([]), []);
  });
});

describe('selection editing', () => {
  it('sortByCatalog keeps only catalog entries, de-duplicated, in catalog order', () => {
    assert.deepEqual(
      sortByCatalog(['users.read', 'ghost.perm', 'menu.read', 'users.read'], CATALOG),
      ['menu.read', 'users.read'],
    );
  });

  it('togglePermission adds and removes one entry and never adds names outside the catalog', () => {
    const one = togglePermission([], 'users.read', true, CATALOG);
    assert.deepEqual(one, ['users.read']);
    const two = togglePermission(one, 'menu.read', true, CATALOG);
    assert.deepEqual(two, ['menu.read', 'users.read']);
    assert.deepEqual(togglePermission(two, 'menu.read', false, CATALOG), ['users.read']);
    assert.deepEqual(togglePermission(two, 'ghost.perm', true, CATALOG), two);
    assert.deepEqual(togglePermission(two, 'menu.read', true, CATALOG), two);
  });

  it('togglePermission does not mutate its input', () => {
    const before = ['users.read'];
    togglePermission(before, 'menu.read', true, CATALOG);
    assert.deepEqual(before, ['users.read']);
  });

  it('setGroupPermissions selects or clears one whole module only', () => {
    const groups = groupPermissionCatalog(CATALOG);
    const menu = groups.find((g) => g.module === 'menu')!;
    const selected = setGroupPermissions(['users.read'], menu, true, CATALOG);
    assert.deepEqual(selected, ['menu.read', 'menu.create', 'menu.update', 'menu.delete', 'users.read']);
    assert.deepEqual(setGroupPermissions(selected, menu, false, CATALOG), ['users.read']);
  });
});

describe('diff and payload', () => {
  it('diffPermissions lists added and removed entries', () => {
    assert.deepEqual(diffPermissions(['menu.read', 'users.read'], ['users.read', 'reviews.read']), {
      added: ['reviews.read'],
      removed: ['menu.read'],
    });
    assert.deepEqual(diffPermissions([], []), { added: [], removed: [] });
  });

  it('hasPermissionChanges ignores order', () => {
    assert.equal(hasPermissionChanges(['menu.read', 'users.read'], ['users.read', 'menu.read']), false);
    assert.equal(hasPermissionChanges([], ['menu.read']), true);
    assert.equal(hasPermissionChanges(['menu.read'], []), true);
  });

  it('buildPermissionsPayload sends the whole list (replace semantics)', () => {
    assert.deepEqual(buildPermissionsPayload(['users.read', 'menu.read'], CATALOG), {
      permissions: ['menu.read', 'users.read'],
    });
  });

  it('an empty selection sends [] (revoke everything)', () => {
    assert.deepEqual(buildPermissionsPayload([], CATALOG), { permissions: [] });
  });

  it('never sends names that are not in the backend catalog', () => {
    assert.deepEqual(buildPermissionsPayload(['menu.read', 'ghost.perm', 'system.root'], CATALOG), {
      permissions: ['menu.read'],
    });
  });
});

describe('findPageAccessWarnings', () => {
  it('warns when an action is granted without the read permission of its page', () => {
    const warnings = findPageAccessWarnings(['menu.update', 'users.manage'], CATALOG);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /^menu\.update: thiếu menu\.read/);
    assert.match(warnings[1], /^users\.manage: thiếu users\.read/);
  });

  it('lists every orphan action of a module in one warning', () => {
    const warnings = findPageAccessWarnings(['restaurants.update', 'restaurants.approve'], CATALOG);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /^restaurants\.update, restaurants\.approve: thiếu restaurants\.read/);
  });

  it('is silent when the read permission is granted, or for page-less modules', () => {
    assert.deepEqual(findPageAccessWarnings(['menu.read', 'menu.update'], CATALOG), []);
    assert.deepEqual(findPageAccessWarnings(['analytics.read', 'system.maintenance'], CATALOG), []);
    assert.deepEqual(findPageAccessWarnings([], CATALOG), []);
  });

  it('does not warn about a read permission the server catalog no longer has', () => {
    const server = CATALOG.filter((p) => p !== 'menu.read');
    assert.deepEqual(findPageAccessWarnings(['menu.update'], server), []);
  });

  it('only warns: the selection itself is never changed', () => {
    const selected = ['menu.update'];
    findPageAccessWarnings(selected, CATALOG);
    assert.deepEqual(selected, ['menu.update']);
    assert.deepEqual(buildPermissionsPayload(selected, CATALOG), { permissions: ['menu.update'] });
  });
});
