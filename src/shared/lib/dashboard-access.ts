import { hasPermission, isOwnerActor, type PermissionActor } from './permissions';

/**
 * Which Dashboard / AI Insights widgets an account may load. Each widget maps
 * to the permission of the data it shows, even when the backend endpoint is
 * public (`/reviews/stats`, `/favorites/top`): the Portal must not show data
 * the account was not granted.
 */
export interface DashboardAccess {
  /** Restaurant count: `GET /admin/restaurants` (owner: own restaurants only). */
  restaurants: boolean;
  /** User count + recent users: `GET /users` (`users.read`). */
  users: boolean;
  /** Review detail list ("recent reviews"): `GET /admin/reviews` (`reviews.read`). */
  reviews: boolean;
  /**
   * Aggregated review figures (count, sentiment, pie): `GET /reviews/stats`.
   * Aggregates belong to `analytics.read` and never need `reviews.read` (Q71).
   */
  reviewStats: boolean;
  /** Itinerary count: `GET /itineraries/all` (`itineraries.read`). */
  itineraries: boolean;
  /** Platform-wide analytics (top favorites, AI Insights metrics) (`analytics.read`). */
  analytics: boolean;
  /**
   * Itinerary activity chart: an analytics widget whose only source is
   * `GET /itineraries/all`, so it needs `itineraries.read` as well.
   */
  activity: boolean;
}

export function getDashboardAccess(actor: PermissionActor | null | undefined): DashboardAccess {
  return {
    restaurants: isOwnerActor(actor) || hasPermission(actor, 'restaurants.read'),
    users: hasPermission(actor, 'users.read'),
    reviews: hasPermission(actor, 'reviews.read'),
    reviewStats: hasPermission(actor, 'analytics.read'),
    itineraries: hasPermission(actor, 'itineraries.read'),
    analytics: hasPermission(actor, 'analytics.read'),
    activity: hasPermission(actor, 'analytics.read') && hasPermission(actor, 'itineraries.read'),
  };
}

export const ADMIN_RESTAURANT_COUNT_PARAMS = { limit: 1, status: 'all' } as const;
