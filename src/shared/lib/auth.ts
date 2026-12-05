export const ADMIN_ACCESS_TOKEN_KEY = 'gastrowise_admin_access_token';
export const ADMIN_USER_KEY = 'gastrowise_admin_user';

const LEGACY_STORAGE_KEYS = [
  'token',
  'admin_token',
  'accessToken',
  'refreshToken',
  'user',
] as const;

export const ALLOWED_PORTAL_ROLES = ['super_admin', 'admin', 'owner'] as const;
export type PortalRole = (typeof ALLOWED_PORTAL_ROLES)[number];
export type CanonicalUserRole = 'user' | 'owner' | 'admin' | 'super_admin';

export const ADMIN_ONLY_ROUTE_PREFIXES = [
  '/users',
  '/itineraries',
  '/contacts',
  '/data-quality',
] as const;

export interface AdminPortalUser {
  id?: string;
  _id?: string;
  username?: string;
  email?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  status?: string;
  picture?: string;
}

export const AUTH_UNAUTHORIZED_EVENT = 'gastrowise:auth-unauthorized';

export function isAllowedPortalRole(
  role?: string | null,
): role is PortalRole {
  return role === 'super_admin' || role === 'admin' || role === 'owner';
}

export function isSuperAdminRole(role?: string | null): boolean {
  return role === 'super_admin';
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function canManageTargetUser(
  actorRole?: string | null,
  targetRole?: string | null,
): boolean {
  if (!isAdminRole(actorRole)) {
    return false;
  }
  if (actorRole !== 'super_admin' && targetRole === 'super_admin') {
    return false;
  }
  return true;
}

export function getAssignableRoles(
  actorRole?: string | null,
): readonly CanonicalUserRole[] {
  if (actorRole === 'super_admin') {
    return ['user', 'owner', 'admin', 'super_admin'];
  }
  if (actorRole === 'admin') {
    return ['user', 'owner', 'admin'];
  }
  return [];
}

export function canAccessAdminRoute(
  pathname: string,
  role?: string | null,
): boolean {
  if (!isAllowedPortalRole(role)) {
    return false;
  }
  const requiresAdmin = ADMIN_ONLY_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (requiresAdmin) {
    return isAdminRole(role);
  }
  return true;
}

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const token = window.localStorage.getItem(ADMIN_ACCESS_TOKEN_KEY);
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export function getStoredUser(): AdminPortalUser | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(ADMIN_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as AdminPortalUser) : null;
  } catch {
    return null;
  }
}

export function setAuthSession(accessToken: string, user: AdminPortalUser): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    for (const legacyKey of LEGACY_STORAGE_KEYS) {
      window.localStorage.removeItem(legacyKey);
    }
    window.localStorage.setItem(ADMIN_ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage write errors in restricted contexts
  }
}

export function clearAuthStorage(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(ADMIN_ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(ADMIN_USER_KEY);
    for (const legacyKey of LEGACY_STORAGE_KEYS) {
      window.localStorage.removeItem(legacyKey);
    }
  } catch {
    // Ignore storage removal errors
  }
}

export function extractApiErrorMessage(
  error: unknown,
  fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.',
): string {
  const err = error as {
    response?: { data?: { message?: unknown } };
    message?: unknown;
  };
  const msg = err?.response?.data?.message ?? err?.message;
  if (Array.isArray(msg)) {
    const joined = msg.filter((m) => typeof m === 'string' && m.trim()).join(', ');
    if (joined) return joined;
  }
  if (typeof msg === 'string' && msg.trim()) {
    return msg;
  }
  return fallback;
}
