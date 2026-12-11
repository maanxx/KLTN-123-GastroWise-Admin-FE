import { extractApiErrorMessage, getApiErrorStatus } from '../../shared/lib/auth';

/**
 * Owner Reviews (BE PR #55, `apps/core-service/src/owner-reviews`).
 *
 * GET   /admin/owner/reviews       query: page (1-1000), limit (1-100), search (<=100),
 *                                  status (all|active|hidden|pending), restaurantId (Mongo id)
 *                                  -> { data, total, page, limit, totalPages }
 * PATCH /admin/owner/reviews/:id   body: { isFeatured?: boolean, pinnedAt?: ISO string | null }
 *                                  (any other key -> 400) -> the updated review
 *
 * The backend resolves the owner from the token (Restaurant.ownerId === caller);
 * the Portal never sends an owner id and never filters for security itself.
 * Both endpoints are `@Roles('owner')`.
 */

export const OWNER_REVIEW_STATUSES = ['all', 'active', 'hidden', 'pending'] as const;
export type OwnerReviewStatusFilter = (typeof OWNER_REVIEW_STATUSES)[number];
export type OwnerReviewStatus = 'active' | 'hidden' | 'pending';

export const OWNER_REVIEWS_PAGE_SIZE = 10;
export const OWNER_REVIEWS_SEARCH_MAX = 100;

export interface OwnerReviewFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: OwnerReviewStatusFilter;
  restaurantId?: string;
}

export interface OwnerReviewQuery {
  page: number;
  limit: number;
  search?: string;
  status?: Exclude<OwnerReviewStatusFilter, 'all'>;
  restaurantId?: string;
}

const MONGO_ID = /^[0-9a-fA-F]{24}$/;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.trunc(value) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Query for `GET /admin/owner/reviews`, limited to the keys the DTO accepts
 * and to valid values (so the backend never answers 400 for a UI choice).
 */
export function buildOwnerReviewsQuery(filters: OwnerReviewFilters = {}): OwnerReviewQuery {
  const query: OwnerReviewQuery = {
    page: clampInt(filters.page, 1, 1000, 1),
    limit: clampInt(filters.limit, 1, 100, OWNER_REVIEWS_PAGE_SIZE),
  };
  const search = typeof filters.search === 'string' ? filters.search.trim() : '';
  if (search) query.search = search.slice(0, OWNER_REVIEWS_SEARCH_MAX);
  if (filters.status && filters.status !== 'all' && OWNER_REVIEW_STATUSES.includes(filters.status)) {
    query.status = filters.status;
  }
  if (typeof filters.restaurantId === 'string' && MONGO_ID.test(filters.restaurantId)) {
    query.restaurantId = filters.restaurantId;
  }
  return query;
}

export interface OwnerReview {
  id: string;
  restaurantId: string;
  restaurantName: string | null;
  author: string | null;
  rating: number | null;
  content: string;
  status: OwnerReviewStatus;
  isFeatured: boolean;
  pinnedAt: string | null;
  createdAt: string | null;
  sentimentLabel: string | null;
}

export interface OwnerReviewsPage {
  items: OwnerReview[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function idOf(value: unknown): string | null {
  if (typeof value === 'string' && value) return value;
  if (value && typeof value === 'object') {
    const raw = (value as { _id?: unknown; toString?: () => string })._id;
    if (typeof raw === 'string' && raw) return raw;
  }
  return null;
}

function statusOf(value: unknown): OwnerReviewStatus {
  // Schema default is 'active' (documents created before the field existed).
  if (value === undefined || value === null) return 'active';
  if (value === 'active' || value === 'hidden' || value === 'pending') return value;
  throw new Error(`Trạng thái review không hợp lệ: ${String(value)}`);
}

/** One review document from #55 (restaurantId populated with tenQuan, diaChi). */
export function parseOwnerReview(raw: unknown): OwnerReview {
  const r = raw as Record<string, unknown> | null;
  const id = r ? idOf(r._id) ?? str(r.id) : null;
  if (!r || !id) throw new Error('Review thiếu _id.');
  const restaurantId = idOf(r.restaurantId);
  if (!restaurantId) throw new Error('Review thiếu restaurantId.');
  const populated =
    r.restaurantId && typeof r.restaurantId === 'object'
      ? (r.restaurantId as Record<string, unknown>)
      : null;
  const rating = typeof r.diemReview === 'number' && Number.isFinite(r.diemReview) ? r.diemReview : null;
  return {
    id,
    restaurantId,
    restaurantName: str(populated?.tenQuan) ?? str(r.tenQuan),
    author: str(r.userName),
    rating,
    content: typeof r.noiDung === 'string' ? r.noiDung : '',
    status: statusOf(r.status),
    isFeatured: r.isFeatured === true,
    pinnedAt: str(r.pinnedAt),
    createdAt: str(r.createdAt),
    sentimentLabel: str(r.aiSentimentLabel),
  };
}

/** `{ data, total, page, limit, totalPages }`; anything else is an error, never an empty list. */
export function parseOwnerReviewsResponse(body: unknown): OwnerReviewsPage {
  const b = body as Record<string, unknown> | null;
  const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  if (!b || !Array.isArray(b.data) || !isCount(b.total) || !isCount(b.page) || !isCount(b.limit) || !isCount(b.totalPages)) {
    throw new Error('Phản hồi danh sách đánh giá không đúng định dạng.');
  }
  return {
    items: b.data.map(parseOwnerReview),
    total: b.total as number,
    page: b.page as number,
    limit: b.limit as number,
    totalPages: b.totalPages as number,
  };
}

/** Hidden reviews stay visible to the owner but are read-only (Q72). */
export function isOwnerReviewReadOnly(review: Pick<OwnerReview, 'status'>): boolean {
  return review.status === 'hidden';
}

export function describeOwnerReviewStatus(status: OwnerReviewStatus): {
  label: string;
  hint: string;
} {
  switch (status) {
    case 'hidden':
      return {
        label: 'Đã bị ẩn',
        hint: 'Quản trị viên đã ẩn đánh giá này khỏi trang công khai. Chủ quán chỉ được xem.',
      };
    case 'pending':
      return { label: 'Chờ duyệt', hint: 'Đánh giá chưa được công khai.' };
    default:
      return { label: 'Đang hiển thị', hint: 'Đánh giá đang hiển thị công khai.' };
  }
}

/** Body of PATCH: exactly one allowed key. */
export function buildPinPayload(pin: boolean, now: Date = new Date()): { pinnedAt: string | null } {
  return { pinnedAt: pin ? now.toISOString() : null };
}

export function buildFeaturePayload(featured: boolean): { isFeatured: boolean } {
  return { isFeatured: featured };
}

/** Message for a failed owner-review call (403 / 404 / 400 / network). */
export function describeOwnerReviewError(error: unknown, fallback: string): string {
  const status = getApiErrorStatus(error);
  const detail = extractApiErrorMessage(error, '');
  switch (status) {
    case 403:
      return `Không có quyền: ${detail || 'đánh giá này không thuộc nhà hàng của bạn, hoặc tài khoản không phải chủ quán.'}`;
    case 404:
      return `Không tìm thấy đánh giá${detail ? `: ${detail}` : '.'} Có thể đánh giá đã bị xoá; hãy tải lại danh sách.`;
    case 400:
      return `Yêu cầu không hợp lệ${detail ? `: ${detail}` : '.'}`;
    default:
      return detail || fallback;
  }
}
