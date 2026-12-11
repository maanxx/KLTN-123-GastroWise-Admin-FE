import { ADMIN_PERMISSIONS } from '../../shared/lib/permissions';

/**
 * Pure logic of the Super Admin permission editor. The catalog shown to the
 * user always comes from `GET /admin/permissions` (backend contract, BE #54);
 * the local list in `permissions.ts` is only used to label entries and to warn
 * when the two disagree.
 */

export const PERMISSION_MODULE_LABELS: Record<string, string> = {
  restaurants: 'Nhà hàng',
  menu: 'Thực đơn',
  reviews: 'Đánh giá',
  users: 'Người dùng',
  data_quality: 'Chất lượng dữ liệu & Duyệt quán',
  contacts: 'Liên hệ',
  itineraries: 'Lộ trình AI',
  analytics: 'Phân tích',
  system: 'Hệ thống',
};

export const PERMISSION_LABELS: Record<string, string> = {
  'restaurants.read': 'Xem danh sách nhà hàng (mọi trạng thái)',
  'restaurants.create': 'Tạo nhà hàng',
  'restaurants.update': 'Sửa thông tin nhà hàng',
  'restaurants.delete': 'Xoá nhà hàng',
  'restaurants.approve': 'Công bố, xác minh, gắn nổi bật, đổi trạng thái',
  'menu.read': 'Xem thực đơn',
  'menu.create': 'Thêm món',
  'menu.update': 'Sửa món',
  'menu.delete': 'Xoá món',
  'reviews.read': 'Xem đánh giá',
  'reviews.moderate': 'Kiểm duyệt, sửa, xoá đánh giá',
  'users.read': 'Xem người dùng',
  'users.manage': 'Quản lý tài khoản user/owner (vai trò, khoá, xoá)',
  'data_quality.preview': 'Kiểm tra dữ liệu, xem hàng chờ và lịch sử duyệt',
  'data_quality.approve': 'Duyệt quán',
  'data_quality.reject': 'Từ chối quán',
  'contacts.read': 'Xem liên hệ',
  'contacts.manage': 'Xử lý, xoá liên hệ',
  'itineraries.read': 'Xem mọi lộ trình',
  'itineraries.manage': 'Sửa trạng thái, xoá lộ trình của người khác',
  'analytics.read': 'Xem số liệu tổng quan, AI Insights, xuất ma trận tương tác',
  'system.maintenance': 'Tác vụ bảo trì (đồng bộ CF, quét lại sentiment)',
};

export interface PermissionEntry {
  name: string;
  label: string;
  /** Present in the Portal's copy of the catalog. */
  known: boolean;
}

export interface PermissionGroup {
  module: string;
  label: string;
  permissions: PermissionEntry[];
}

export function permissionModule(name: string): string {
  const dot = name.indexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

const LOCAL_CATALOG: ReadonlySet<string> = new Set(ADMIN_PERMISSIONS);

/** Reads `{ permissions: string[] }` from `GET /admin/permissions`. */
export function parsePermissionCatalog(data: unknown): string[] {
  const list = (data as { permissions?: unknown })?.permissions;
  if (!Array.isArray(list) || !list.every((p) => typeof p === 'string' && p.length > 0)) {
    throw new Error('Danh mục quyền từ máy chủ không đúng định dạng.');
  }
  return Array.from(new Set(list as string[]));
}

/** Differences between the backend catalog and the Portal's copy. */
export function compareWithLocalCatalog(serverCatalog: readonly string[]): {
  unknownToPortal: string[];
  missingOnServer: string[];
} {
  const server = new Set(serverCatalog);
  return {
    unknownToPortal: serverCatalog.filter((p) => !LOCAL_CATALOG.has(p)),
    missingOnServer: ADMIN_PERMISSIONS.filter((p) => !server.has(p)),
  };
}

/** Groups the catalog by module, keeping the backend order. */
export function groupPermissionCatalog(catalog: readonly string[]): PermissionGroup[] {
  const groups: PermissionGroup[] = [];
  for (const name of catalog) {
    const moduleKey = permissionModule(name);
    let group = groups.find((g) => g.module === moduleKey);
    if (!group) {
      group = {
        module: moduleKey,
        label: PERMISSION_MODULE_LABELS[moduleKey] ?? moduleKey,
        permissions: [],
      };
      groups.push(group);
    }
    group.permissions.push({
      name,
      label: PERMISSION_LABELS[name] ?? name,
      known: LOCAL_CATALOG.has(name),
    });
  }
  return groups;
}

/** Keeps entries of the catalog only, without duplicates, in catalog order. */
export function sortByCatalog(selected: readonly string[], catalog: readonly string[]): string[] {
  const chosen = new Set(selected);
  return catalog.filter((p) => chosen.has(p));
}

export function togglePermission(
  selected: readonly string[],
  name: string,
  enabled: boolean,
  catalog: readonly string[],
): string[] {
  const next = new Set(selected);
  if (enabled) next.add(name);
  else next.delete(name);
  return sortByCatalog([...next], catalog);
}

export function setGroupPermissions(
  selected: readonly string[],
  group: PermissionGroup,
  enabled: boolean,
  catalog: readonly string[],
): string[] {
  const next = new Set(selected);
  for (const entry of group.permissions) {
    if (enabled) next.add(entry.name);
    else next.delete(entry.name);
  }
  return sortByCatalog([...next], catalog);
}

export function diffPermissions(
  before: readonly string[],
  after: readonly string[],
): { added: string[]; removed: string[] } {
  const b = new Set(before);
  const a = new Set(after);
  return {
    added: after.filter((p) => !b.has(p)),
    removed: before.filter((p) => !a.has(p)),
  };
}

export function hasPermissionChanges(before: readonly string[], after: readonly string[]): boolean {
  const { added, removed } = diffPermissions(before, after);
  return added.length > 0 || removed.length > 0;
}

/**
 * Body of `PATCH /users/:id/permissions`: the WHOLE list (replace semantics,
 * `[]` revokes everything). Only names of the backend catalog are sent.
 */
export function buildPermissionsPayload(
  selected: readonly string[],
  catalog: readonly string[],
): { permissions: string[] } {
  return { permissions: sortByCatalog(selected, catalog) };
}

/**
 * Actions whose Portal page also needs a read permission. The backend accepts
 * any combination; this only warns the Super Admin, it never adds anything.
 */
const PAGE_ACCESS_PERMISSION: Record<string, string> = {
  restaurants: 'restaurants.read',
  menu: 'menu.read',
  reviews: 'reviews.read',
  users: 'users.read',
  data_quality: 'data_quality.preview',
  contacts: 'contacts.read',
  itineraries: 'itineraries.read',
};

export function findPageAccessWarnings(
  selected: readonly string[],
  catalog: readonly string[],
): string[] {
  const chosen = new Set(selected);
  const warnings: string[] = [];
  for (const [moduleKey, readPermission] of Object.entries(PAGE_ACCESS_PERMISSION)) {
    if (!catalog.includes(readPermission) || chosen.has(readPermission)) continue;
    const actions = selected.filter(
      (p) => permissionModule(p) === moduleKey && p !== readPermission,
    );
    if (actions.length > 0) {
      warnings.push(
        `${actions.join(', ')}: thiếu ${readPermission} nên không mở được trang ${
          PERMISSION_MODULE_LABELS[moduleKey] ?? moduleKey
        } trong Portal.`,
      );
    }
  }
  return warnings;
}
