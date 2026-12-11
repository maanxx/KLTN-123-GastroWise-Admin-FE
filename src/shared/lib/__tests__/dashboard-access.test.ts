import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_RESTAURANT_COUNT_PARAMS,
  getDashboardAccess,
  type DashboardAccess,
} from '../dashboard-access';
import { ADMIN_PERMISSIONS, type AdminPermission } from '../permissions';

const NONE: DashboardAccess = {
  restaurants: false,
  users: false,
  reviews: false,
  reviewStats: false,
  itineraries: false,
  analytics: false,
  activity: false,
};

function adminWith(...permissions: AdminPermission[]) {
  return { id: 'ad-1', role: 'admin', permissions };
}

describe('getDashboardAccess', () => {
  it('super_admin sees every widget', () => {
    assert.deepEqual(getDashboardAccess({ role: 'super_admin' }), {
      restaurants: true,
      users: true,
      reviews: true,
      reviewStats: true,
      itineraries: true,
      analytics: true,
      activity: true,
    });
  });

  it('an admin without permissions sees no widget', () => {
    assert.deepEqual(getDashboardAccess(adminWith()), NONE);
    assert.deepEqual(getDashboardAccess({ role: 'admin' }), NONE);
  });

  it('each widget needs its own read permission', () => {
    const cases: Array<[AdminPermission, Partial<DashboardAccess>]> = [
      ['restaurants.read', { restaurants: true }],
      ['users.read', { users: true }],
      ['reviews.read', { reviews: true }],
      ['itineraries.read', { itineraries: true }],
      ['analytics.read', { analytics: true, reviewStats: true }],
    ];
    for (const [permission, widgets] of cases) {
      assert.deepEqual(getDashboardAccess(adminWith(permission)), { ...NONE, ...widgets }, permission);
    }
  });

  it('analytics.read opens review aggregates but never the review list (Q71)', () => {
    const access = getDashboardAccess(adminWith('analytics.read'));
    assert.equal(access.reviewStats, true);
    assert.equal(access.reviews, false);
  });

  it('reviews.read opens the review list but not the aggregates', () => {
    const access = getDashboardAccess(adminWith('reviews.read'));
    assert.equal(access.reviews, true);
    assert.equal(access.reviewStats, false);
  });

  it('the itinerary activity chart needs analytics.read AND itineraries.read', () => {
    assert.equal(getDashboardAccess(adminWith('analytics.read')).activity, false);
    assert.equal(getDashboardAccess(adminWith('itineraries.read')).activity, false);
    assert.equal(getDashboardAccess(adminWith('analytics.read', 'itineraries.read')).activity, true);
  });

  it('write or other-module permissions open no widget (no implicit read)', () => {
    const writes = ADMIN_PERMISSIONS.filter(
      (p) =>
        !['restaurants.read', 'users.read', 'reviews.read', 'itineraries.read', 'analytics.read'].includes(p),
    );
    assert.deepEqual(getDashboardAccess(adminWith(...writes)), NONE);
  });

  it('owner sees only the count of its own restaurants', () => {
    assert.deepEqual(getDashboardAccess({ role: 'owner' }), { ...NONE, restaurants: true });
  });

  it('owner and user never gain widgets from a stored permission list', () => {
    const all = [...ADMIN_PERMISSIONS];
    assert.deepEqual(getDashboardAccess({ role: 'owner', permissions: all }), {
      ...NONE,
      restaurants: true,
    });
    assert.deepEqual(getDashboardAccess({ role: 'user', permissions: all }), NONE);
  });

  it('fails closed for a missing actor or unknown role', () => {
    assert.deepEqual(getDashboardAccess(null), NONE);
    assert.deepEqual(getDashboardAccess(undefined), NONE);
    assert.deepEqual(getDashboardAccess({ role: 'restaurant_owner' }), NONE);
  });
});

describe('ADMIN_RESTAURANT_COUNT_PARAMS', () => {
  it('asks for one row across every status (count only)', () => {
    assert.deepEqual({ ...ADMIN_RESTAURANT_COUNT_PARAMS }, { limit: 1, status: 'all' });
  });
});
