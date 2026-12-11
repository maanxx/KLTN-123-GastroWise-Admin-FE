/**
 * Granular admin permissions (module.action), mirrored from the backend
 * contract in BE PR #54 (`libs/shared/src/rbac/admin-permissions.ts`).
 *
 * The backend is the authority: every Admin API re-checks these permissions
 * (`PermissionsGuard` + ownership checks in the services). The helpers here
 * only decide what the Portal shows, so they must never be MORE permissive
 * than the backend. When unsure they fail closed.
 *
 * Rules (same as the backend):
 * - `super_admin` holds every permission implicitly and is the only role that
 *   can grant or revoke them. Managing permissions is not itself grantable.
 * - `admin` holds exactly the permissions stored on its account (default: none).
 * - `owner` and `user` hold no admin permissions. Owners reach their own
 *   restaurants and dishes through owner-scoped endpoints instead.
 */
export const ADMIN_PERMISSIONS = [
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
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set(ADMIN_PERMISSIONS);

/** Minimal actor shape: the profile returned by `GET /auth/profile`. */
export interface PermissionActor {
  id?: string;
  _id?: string;
  role?: string | null;
  permissions?: readonly unknown[] | null;
}

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && ADMIN_PERMISSION_SET.has(value);
}

export function normalizeRole(role: unknown): string {
  return typeof role === 'string' ? role.trim().toLowerCase() : '';
}

/**
 * Keeps only known permissions, without duplicates, in catalog order.
 * Unknown or malformed entries are dropped (fail closed).
 */
export function normalizePermissions(raw: unknown): AdminPermission[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const present = new Set(raw.filter(isAdminPermission));
  return ADMIN_PERMISSIONS.filter((permission) => present.has(permission));
}

/**
 * Permissions in effect for an account: the stored list for `admin`, nothing
 * for every other role. `/auth/profile` returns the STORED list, so this is
 * applied on the client exactly as the backend applies it on each request.
 */
export function effectivePermissions(
  actor: PermissionActor | null | undefined,
): AdminPermission[] {
  if (!actor || normalizeRole(actor.role) !== 'admin') {
    return [];
  }
  return normalizePermissions(actor.permissions);
}

export function isSuperAdminActor(actor?: PermissionActor | null): boolean {
  return normalizeRole(actor?.role) === 'super_admin';
}

export function isOwnerActor(actor?: PermissionActor | null): boolean {
  return normalizeRole(actor?.role) === 'owner';
}

export function hasPermission(
  actor: PermissionActor | null | undefined,
  permission: AdminPermission,
): boolean {
  if (!actor) {
    return false;
  }
  const role = normalizeRole(actor.role);
  if (role === 'super_admin') {
    return true;
  }
  if (role !== 'admin') {
    return false;
  }
  return effectivePermissions(actor).includes(permission);
}

/** True when the actor holds at least one of the permissions (none listed: false). */
export function hasAnyPermission(
  actor: PermissionActor | null | undefined,
  permissions: readonly AdminPermission[],
): boolean {
  return permissions.some((permission) => hasPermission(actor, permission));
}

/** True when the actor holds every listed permission (none listed: false, fail closed). */
export function hasAllPermissions(
  actor: PermissionActor | null | undefined,
  permissions: readonly AdminPermission[],
): boolean {
  return (
    permissions.length > 0 &&
    permissions.every((permission) => hasPermission(actor, permission))
  );
}

export function missingPermissions(
  actor: PermissionActor | null | undefined,
  required: readonly AdminPermission[],
): AdminPermission[] {
  return required.filter((permission) => !hasPermission(actor, permission));
}

/* ------------------------------------------------------------------ */
/* Route protection                                                    */
/* ------------------------------------------------------------------ */

export interface RouteAccessRule {
  /** Route prefix; also matches its child segments (`/users/123`). */
  prefix: string;
  /** Permissions an `admin` must ALL hold; `super_admin` always passes. */
  permissions: readonly AdminPermission[];
  /**
   * Whether `owner` may open the route. Only true where the backend exposes an
   * owner-scoped endpoint for the page's data (`GET /admin/restaurants`,
   * `GET /admin/menu-items`).
   */
  ownerAllowed: boolean;
  /**
   * Only `owner` may open the route (`super_admin` included is refused): the
   * page's endpoint is `@Roles('owner')`, e.g. `GET /admin/owner/reviews`.
   */
  ownerOnly?: boolean;
}

/**
 * Pages that need a permission, matched to the backend endpoint that loads
 * the page's data:
 * - /restaurants  -> GET /admin/restaurants   (restaurants.read, owner-scoped)
 * - /menu         -> GET /admin/menu-items    (menu.read, owner-scoped)
 * - /reviews      -> GET /admin/reviews       (reviews.read, not for owners)
 * - /data-quality -> GET /restaurants/admin/review-queue,
 *                    POST /restaurants/data-quality/validate (data_quality.preview)
 * - /itineraries  -> GET /itineraries/all     (itineraries.read)
 * - /bookings     -> redirects to /itineraries
 * - /contacts     -> GET /contacts            (contacts.read)
 * - /users        -> GET /users               (users.read)
 * - /owner-reviews -> GET /admin/owner/reviews (owner role only, BE #55)
 * Any other page (`/`, `/ai-insights`, `/settings`) is open to every Portal
 * role and gates each of its widgets separately.
 */
export const ROUTE_ACCESS_RULES: readonly RouteAccessRule[] = [
  { prefix: '/restaurants', permissions: ['restaurants.read'], ownerAllowed: true },
  { prefix: '/menu', permissions: ['menu.read'], ownerAllowed: true },
  { prefix: '/reviews', permissions: ['reviews.read'], ownerAllowed: false },
  { prefix: '/data-quality', permissions: ['data_quality.preview'], ownerAllowed: false },
  { prefix: '/itineraries', permissions: ['itineraries.read'], ownerAllowed: false },
  { prefix: '/bookings', permissions: ['itineraries.read'], ownerAllowed: false },
  { prefix: '/contacts', permissions: ['contacts.read'], ownerAllowed: false },
  { prefix: '/users', permissions: ['users.read'], ownerAllowed: false },
  { prefix: '/owner-reviews', permissions: [], ownerAllowed: true, ownerOnly: true },
];

function normalizePathname(pathname: string): string {
  const withoutQuery = (pathname || '/').split(/[?#]/)[0] || '/';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : '/';
}

export function findRouteAccessRule(pathname: string): RouteAccessRule | null {
  const path = normalizePathname(pathname);
  return (
    ROUTE_ACCESS_RULES.find(
      (rule) => path === rule.prefix || path.startsWith(`${rule.prefix}/`),
    ) ?? null
  );
}

const PORTAL_ROLES: ReadonlySet<string> = new Set(['super_admin', 'admin', 'owner']);

/**
 * Whether the actor may open the page. Used both by the route guard (direct
 * URL, reload, client navigation) and by the sidebar, so a hidden menu entry
 * can never still be reachable by URL.
 */
export function canAccessRoute(
  pathname: string,
  actor: PermissionActor | null | undefined,
): boolean {
  // Strict role check, as the Portal login gate does: only canonical roles.
  const role = typeof actor?.role === 'string' ? actor.role : '';
  if (!PORTAL_ROLES.has(role)) {
    return false;
  }
  const rule = findRouteAccessRule(pathname);
  if (!rule) {
    return true;
  }
  if (rule.ownerOnly) {
    return role === 'owner';
  }
  if (role === 'super_admin') {
    return true;
  }
  if (role === 'owner') {
    return rule.ownerAllowed;
  }
  return hasAllPermissions(actor, rule.permissions);
}

/** The page is reserved to restaurant owners (no permission can open it). */
export function isOwnerOnlyRoute(pathname: string): boolean {
  return findRouteAccessRule(pathname)?.ownerOnly === true;
}

/** Permissions the actor lacks for the page (for the Access Denied screen). */
export function missingRoutePermissions(
  pathname: string,
  actor: PermissionActor | null | undefined,
): AdminPermission[] {
  const rule = findRouteAccessRule(pathname);
  if (!rule) {
    return [];
  }
  return missingPermissions(actor, rule.permissions);
}

/* ------------------------------------------------------------------ */
/* User management rules (mirror of UsersController in BE #54)         */
/* ------------------------------------------------------------------ */

export type CanonicalUserRole = 'user' | 'owner' | 'admin' | 'super_admin';

const ADMIN_MANAGEABLE_ROLES: readonly CanonicalUserRole[] = ['user', 'owner'];

function actorId(actor?: PermissionActor | null): string {
  const raw = actor?.id ?? actor?._id;
  return typeof raw === 'string' ? raw : '';
}

export function isSameAccount(
  actor?: PermissionActor | null,
  target?: PermissionActor | null,
): boolean {
  const a = actorId(actor);
  return a.length > 0 && a === actorId(target);
}

/**
 * Whether the actor may change the target's role or status, or delete it.
 * - Nobody manages its own account from the Users page (the backend refuses
 *   self role/status changes and self deletion for privileged roles).
 * - `super_admin` manages everyone else.
 * - `admin` needs `users.manage` and only manages `user` / `owner` accounts.
 */
export function canManageTargetUser(
  actor: PermissionActor | null | undefined,
  target: PermissionActor | null | undefined,
): boolean {
  if (!actor || !target || isSameAccount(actor, target)) {
    return false;
  }
  if (isSuperAdminActor(actor)) {
    return true;
  }
  if (!hasPermission(actor, 'users.manage')) {
    return false;
  }
  const targetRole = normalizeRole(target.role) || 'user';
  return (ADMIN_MANAGEABLE_ROLES as readonly string[]).includes(targetRole);
}

export function getAssignableRoles(
  actor: PermissionActor | null | undefined,
): readonly CanonicalUserRole[] {
  if (isSuperAdminActor(actor)) {
    return ['user', 'owner', 'admin', 'super_admin'];
  }
  if (hasPermission(actor, 'users.manage')) {
    return ADMIN_MANAGEABLE_ROLES;
  }
  return [];
}

/**
 * `PATCH /users/:id/permissions` is `super_admin` only and accepts only
 * `admin` targets (other roles get 400 from the backend).
 */
export function canManagePermissions(
  actor: PermissionActor | null | undefined,
  target?: PermissionActor | null,
): boolean {
  if (!isSuperAdminActor(actor)) {
    return false;
  }
  if (target === undefined) {
    return true;
  }
  return normalizeRole(target?.role) === 'admin';
}
