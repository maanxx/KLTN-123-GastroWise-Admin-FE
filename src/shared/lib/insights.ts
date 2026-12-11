import { extractApiErrorMessage, getApiErrorStatus } from './auth';

/**
 * Real-data helpers for the Dashboard and AI Insights (Q73): every figure is
 * either a value read from the API or an explicit state. A missing or failed
 * figure is never replaced by 0, a default or a sample value.
 */
export type Metric<T> =
  | { state: 'loading' }
  | { state: 'ok'; value: T }
  | { state: 'empty'; reason: string }
  | { state: 'error'; message: string }
  | { state: 'forbidden'; permission: string };

export const LOADING: Metric<never> = { state: 'loading' };

export function forbidden(permission: string): Metric<never> {
  return { state: 'forbidden', permission };
}

export function metricError(error: unknown, fallback = 'Không tải được dữ liệu.'): Metric<never> {
  const status = getApiErrorStatus(error);
  const detail = extractApiErrorMessage(error, '');
  if (status === 403) {
    return { state: 'error', message: `Không có quyền (403)${detail ? `: ${detail}` : '.'}` };
  }
  if (error instanceof Error && !status && error.message) {
    return { state: 'error', message: error.message };
  }
  return { state: 'error', message: detail || fallback };
}

/** Short text for a non-ok metric (cards, tables, CSV). */
export function describeMetricState(metric: Metric<unknown>): string {
  switch (metric.state) {
    case 'loading':
      return 'Đang tải';
    case 'empty':
      return metric.reason;
    case 'error':
      return `Lỗi: ${metric.message}`;
    case 'forbidden':
      return `Cần quyền ${metric.permission}`;
    default:
      return '';
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/* ------------------------------------------------------------------ */
/* GET /reviews/stats                                                   */
/* ------------------------------------------------------------------ */

export interface ReviewStats {
  totalReviews: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePercent: number;
  neutralPercent: number;
  negativePercent: number;
  avgRating: number | null;
  featuredCount: number;
  hiddenCount: number;
}

export const NO_REVIEWS_REASON = 'Chưa có đánh giá nào';

/**
 * The backend answers an empty review collection with invented figures
 * (85% / 5% / 10%, avgRating 4.8). `totalReviews === 0` is therefore treated
 * as "no data" and every other field of that answer is ignored.
 */
export function parseReviewStats(body: unknown): Metric<ReviewStats> {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || !isCount(b.totalReviews)) {
    return { state: 'error', message: 'Phản hồi thống kê đánh giá không đúng định dạng.' };
  }
  if (b.totalReviews === 0) {
    return { state: 'empty', reason: NO_REVIEWS_REASON };
  }
  const counts = ['positiveCount', 'neutralCount', 'negativeCount', 'featuredCount', 'hiddenCount'] as const;
  const percents = ['positivePercent', 'neutralPercent', 'negativePercent'] as const;
  if (!counts.every((k) => isCount(b[k])) || !percents.every((k) => isFiniteNumber(b[k]))) {
    return { state: 'error', message: 'Phản hồi thống kê đánh giá không đúng định dạng.' };
  }
  const avg = b.avgRating;
  return {
    state: 'ok',
    value: {
      totalReviews: b.totalReviews,
      positiveCount: b.positiveCount as number,
      neutralCount: b.neutralCount as number,
      negativeCount: b.negativeCount as number,
      positivePercent: b.positivePercent as number,
      neutralPercent: b.neutralPercent as number,
      negativePercent: b.negativePercent as number,
      avgRating: isFiniteNumber(avg) && avg > 0 ? avg : null,
      featuredCount: b.featuredCount as number,
      hiddenCount: b.hiddenCount as number,
    },
  };
}

/* ------------------------------------------------------------------ */
/* GET /favorites/top                                                   */
/* ------------------------------------------------------------------ */

export interface TopFavorite {
  id: string;
  name: string;
  address: string | null;
  avatarUrl: string | null;
  rating: number | null;
  tags: string[];
  saves: number;
}

export const TOP_FAVORITES_LIMIT = 5;
export const NO_FAVORITES_REASON = 'Chưa có lượt lưu quán nào';

/**
 * When nobody has saved a restaurant, the backend returns the best-rated
 * restaurants with invented save counts `max(1, 24 - 3i)` (24, 21, 18...).
 * A list matching that exact sequence is not real data (Q74).
 */
export function isFabricatedFavorites(items: readonly { count?: unknown }[]): boolean {
  return items.length > 0 && items.every((item, i) => item.count === Math.max(1, 24 - 3 * i));
}

export function parseTopFavorites(body: unknown): Metric<TopFavorite[]> {
  if (!Array.isArray(body)) {
    return { state: 'error', message: 'Phản hồi top yêu thích không đúng định dạng.' };
  }
  if (body.length === 0 || isFabricatedFavorites(body as { count?: unknown }[])) {
    return { state: 'empty', reason: NO_FAVORITES_REASON };
  }
  const items: TopFavorite[] = [];
  for (const raw of body as Record<string, unknown>[]) {
    const id = typeof raw?._id === 'string' ? raw._id : null;
    const name = typeof raw?.tenQuan === 'string' && raw.tenQuan.trim() ? raw.tenQuan : null;
    if (!id || !name || !isCount(raw.count) || raw.count < 1) {
      return { state: 'error', message: 'Phản hồi top yêu thích không đúng định dạng.' };
    }
    const tags = typeof raw.tags === 'string' ? raw.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
    items.push({
      id,
      name,
      address: typeof raw.diaChi === 'string' && raw.diaChi.trim() ? raw.diaChi : null,
      avatarUrl: typeof raw.avatarUrl === 'string' && raw.avatarUrl.trim() ? raw.avatarUrl : null,
      rating: isFiniteNumber(raw.diemTrungBinh) && raw.diemTrungBinh > 0 ? raw.diemTrungBinh : null,
      tags,
      saves: raw.count,
    });
  }
  return { state: 'ok', value: items };
}

/* ------------------------------------------------------------------ */
/* Itinerary activity (GET /itineraries/all, created_at)                */
/* ------------------------------------------------------------------ */

export interface ActivityPoint {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  /** `dd/MM` for the chart axis. */
  label: string;
  itineraries: number;
}

export const ACTIVITY_DAYS = 7;

function localDayKey(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Itineraries created per local day over the last `days` days (today
 * included). Only `created_at` is used; there is no booking data in the
 * backend, so no booking series exists.
 */
export function buildItineraryActivity(
  body: unknown,
  now: Date = new Date(),
  days: number = ACTIVITY_DAYS,
): Metric<ActivityPoint[]> {
  const list = Array.isArray(body)
    ? body
    : Array.isArray((body as { data?: unknown } | null)?.data)
      ? ((body as { data: unknown[] }).data)
      : null;
  if (!list) {
    return { state: 'error', message: 'Phản hồi danh sách lộ trình không đúng định dạng.' };
  }
  const points: ActivityPoint[] = [];
  const index = new Map<string, ActivityPoint>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const point: ActivityPoint = {
      date: localDayKey(day),
      label: `${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}`,
      itineraries: 0,
    };
    points.push(point);
    index.set(point.date, point);
  }
  for (const item of list as Record<string, unknown>[]) {
    const raw = item?.created_at ?? item?.createdAt;
    if (typeof raw !== 'string' && !(raw instanceof Date)) continue;
    const created = new Date(raw);
    if (Number.isNaN(created.getTime())) continue;
    const point = index.get(localDayKey(created));
    if (point) point.itineraries += 1;
  }
  if (points.every((p) => p.itineraries === 0)) {
    return { state: 'empty', reason: `Không có lộ trình nào được tạo trong ${days} ngày qua` };
  }
  return { state: 'ok', value: points };
}

/** Number of itineraries in `GET /itineraries/all` (array, or `{ data }` / `{ total }`). */
export function parseItineraryTotal(body: unknown): Metric<number> {
  if (Array.isArray(body)) return { state: 'ok', value: body.length };
  const b = body as { total?: unknown; data?: unknown } | null;
  if (b && isCount(b.total)) return { state: 'ok', value: b.total };
  if (b && Array.isArray(b.data)) return { state: 'ok', value: b.data.length };
  return { state: 'error', message: 'Phản hồi danh sách lộ trình không đúng định dạng.' };
}

/** Total from a paginated list (`{ meta: { total } }`, `{ total }`); otherwise an error, never 0. */
export function parseListTotal(body: unknown): Metric<number> {
  const b = body as { meta?: { total?: unknown }; total?: unknown; totalUsers?: unknown } | null;
  const total = b?.meta?.total ?? b?.total ?? b?.totalUsers;
  if (isCount(total)) return { state: 'ok', value: total };
  return { state: 'error', message: 'Phản hồi không có tổng số.' };
}

/* ------------------------------------------------------------------ */
/* CSV                                                                  */
/* ------------------------------------------------------------------ */

/** RFC 4180 cell; also neutralises spreadsheet formulas (=, +, -, @). */
export function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly unknown[])[]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function metricCsvValue<T>(metric: Metric<T>, format: (value: T) => string | number): string | number {
  return metric.state === 'ok' ? format(metric.value) : describeMetricState(metric);
}

export interface InsightsReport {
  restaurants: Metric<number>;
  reviewStats: Metric<ReviewStats>;
  topFavorites: Metric<TopFavorite[]>;
}

/** Rows of the AI Insights CSV: real values, or the state of each figure. */
export function buildInsightsCsvRows(report: InsightsReport, exportedAt: Date): (string | number)[][] {
  const { restaurants, reviewStats, topFavorites } = report;
  const stat = <K extends keyof ReviewStats>(key: K, suffix = '') =>
    metricCsvValue(reviewStats, (s) => {
      const v = s[key];
      return v === null ? 'Chưa có số liệu' : `${v}${suffix}`;
    });
  const rows: (string | number)[][] = [
    ['BÁO CÁO AI BUSINESS INSIGHTS - GASTROWISE ADMIN'],
    ['Ngày xuất báo cáo', exportedAt.toLocaleString('vi-VN')],
    [],
    ['Chỉ số', 'Giá trị'],
    ['Tổng số nhà hàng', metricCsvValue(restaurants, (v) => v)],
    ['Tổng số đánh giá', stat('totalReviews')],
    ['Đánh giá tích cực', stat('positiveCount')],
    ['Đánh giá trung tính', stat('neutralCount')],
    ['Đánh giá tiêu cực', stat('negativeCount')],
    ['Tỷ lệ tích cực', stat('positivePercent', '%')],
    ['Tỷ lệ tiêu cực', stat('negativePercent', '%')],
    ['Điểm trung bình', stat('avgRating')],
    ['Đánh giá nổi bật', stat('featuredCount')],
    ['Đánh giá bị ẩn', stat('hiddenCount')],
    [],
    ['Top quán được lưu nhiều nhất', 'Lượt lưu'],
  ];
  if (topFavorites.state === 'ok') {
    topFavorites.value.forEach((item, i) => rows.push([`${i + 1}. ${item.name}`, item.saves]));
  } else {
    rows.push([describeMetricState(topFavorites), '']);
  }
  return rows;
}
