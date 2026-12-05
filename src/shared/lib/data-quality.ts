// Types mirror the M13.3 core-service contract (BE PR #50):
// POST /restaurants/data-quality/validate, GET /restaurants/admin/review-queue,
// PATCH /restaurants/:id/review, GET /restaurants/:id/review-history.

export type RecordDecision = 'valid' | 'review_required' | 'rejected';
export type RecordPlannedAction = 'insert' | 'update' | 'skip';
export type DuplicateCertainty = 'exact' | 'suspected';
export type DuplicateScope = 'existing_db' | 'intra_batch';
export type DuplicateMatchKey =
  | 'external_id'
  | 'slug'
  | 'url'
  | 'name_address'
  | 'accent_insensitive_name_address'
  | 'same_phone'
  | 'similar_name_nearby';

export interface DuplicateMatch {
  certainty: DuplicateCertainty;
  scope: DuplicateScope;
  matchedBy: DuplicateMatchKey[];
  matchedDocId?: string;
  matchedRecordIndex?: number;
  matchedName?: string;
  matchedAddress?: string;
  matchedStatus?: string;
  distanceMeters?: number;
  nameSimilarity?: number;
}

export interface RecordFieldIssue {
  field: string;
  errorCode: string;
  severity: 'error' | 'warning' | 'info';
  reason: string;
}

export interface RecordReviewDecision {
  recordIndex: number;
  sourceId?: string;
  tenQuan?: string;
  diaChi?: string;
  decision: RecordDecision;
  plannedAction: RecordPlannedAction;
  reasons: string[];
  fieldIssues: RecordFieldIssue[];
  missingOptionalFields: string[];
  duplicateMatches: DuplicateMatch[];
}

export interface RecordDecisionSummary {
  valid: number;
  reviewRequired: number;
  rejected: number;
  exactDuplicates: number;
  suspectedDuplicates: number;
}

export interface DataQualityPreviewResponse {
  batchId?: string;
  source?: string;
  dryRun?: boolean;
  validationStatus?: 'PASSED' | 'PASSED_WITH_WARNINGS' | 'FAILED' | string;
  dataQualitySummary?: {
    totalInputRecords?: number;
    duplicateCandidates?: {
      confirmedDuplicatesCount?: number;
      suspectedCount?: number;
    };
  } & Record<string, unknown>;
  decisionSummary?: RecordDecisionSummary;
  recordDecisions?: RecordReviewDecision[];
  duplicateLookup?: {
    existingRestaurantsCompared: number;
    nearbyRadiusMeters: number;
    truncated: boolean;
  };
}

export interface ReviewQueueItem {
  _id: string;
  tenQuan?: string;
  diaChi?: string;
  giaCa?: string;
  gioMoCua?: string;
  contactPhone?: string;
  avatarUrl?: string;
  tags?: string;
  status?: string;
  requiresManualReview?: boolean;
  quarantineReason?: string;
  reviewStatus?: string;
  externalSource?: string;
  externalSourceId?: string;
  ingestionBatchId?: string;
  ownerId?: string;
  lat?: number;
  lon?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReviewQueueResponse {
  data: ReviewQueueItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReviewHistoryEntry {
  _id: string;
  action: string;
  adminId?: { _id?: string; fullName?: string; username?: string; role?: string } | string | null;
  details?: {
    restaurantName?: string;
    actorRole?: string;
    previousStatus?: string | null;
    previousRequiresManualReview?: boolean;
    previousQuarantineReason?: string | null;
    previousReviewStatus?: string | null;
    newStatus?: string;
    newReviewStatus?: string;
    note?: string | null;
  };
  createdAt?: string;
}

export type ReviewDecisionInput = 'approve' | 'reject';

export const PREVIEW_SOURCES = [
  'foody_shopeefood',
  'shopeefood',
  'foody',
  'partner_csv',
  'gastrowise',
] as const;
export type PreviewSource = (typeof PREVIEW_SOURCES)[number];

// Matches ValidateRestaurantDataQualityDto.rawContent @MaxLength(2 MiB).
export const MAX_PREVIEW_FILE_BYTES = 2 * 1024 * 1024;
export const PREVIEW_REQUEST_TIMEOUT_MS = 60_000;
export const REVIEW_NOTE_MAX_LENGTH = 500;
export const REVIEW_QUEUE_PAGE_SIZE = 20;

// BE #50 hides non-public restaurants from GET /restaurants unless an
// authenticated admin explicitly asks for status=all.
export function buildAdminRestaurantListParams(): {
  page: number;
  limit: number;
  status: 'all';
} {
  return { page: 1, limit: 100, status: 'all' };
}

// Dashboard counters read `total` from a 1-item page; same visibility rule.
export function buildAdminRestaurantCountParams(): { limit: number; status: 'all' } {
  return { limit: 1, status: 'all' };
}

export function validatePreviewFile(file: { name: string; size: number }): string | null {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.json') && !lower.endsWith('.jsonl')) {
    return 'Chỉ hỗ trợ tệp .json hoặc .jsonl.';
  }
  if (file.size <= 0) {
    return 'Tệp rỗng.';
  }
  if (file.size > MAX_PREVIEW_FILE_BYTES) {
    return 'Tệp vượt quá 2 MB. Hãy chia nhỏ dữ liệu trước khi kiểm tra.';
  }
  return null;
}

export function detectPreviewFormat(fileName: string): 'json' | 'jsonl' | 'auto' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jsonl')) return 'jsonl';
  if (lower.endsWith('.json')) return 'json';
  return 'auto';
}

export function buildPreviewPayload(
  rawContent: string,
  fileName: string,
  source?: string,
): { rawContent: string; format: 'json' | 'jsonl' | 'auto'; source?: string } {
  const payload: { rawContent: string; format: 'json' | 'jsonl' | 'auto'; source?: string } = {
    rawContent,
    format: detectPreviewFormat(fileName),
  };
  const trimmedSource = source?.trim();
  if (trimmedSource) {
    payload.source = trimmedSource;
  }
  return payload;
}

export type DecisionFilter = 'all' | RecordDecision | 'duplicates';

export function filterRecordDecisions(
  decisions: readonly RecordReviewDecision[] | undefined,
  filter: DecisionFilter,
): RecordReviewDecision[] {
  const list = Array.isArray(decisions) ? decisions : [];
  if (filter === 'all') return [...list];
  if (filter === 'duplicates') {
    return list.filter((d) => Array.isArray(d.duplicateMatches) && d.duplicateMatches.length > 0);
  }
  return list.filter((d) => d.decision === filter);
}

export function formatDistanceMeters(value?: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  if (value >= 1000) return `${(value / 1000).toFixed(2)} km`;
  return `${Math.round(value)} m`;
}

export function formatSimilarity(value?: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const clamped = Math.min(1, Math.max(0, value));
  return `${Math.round(clamped * 100)}%`;
}

const MATCH_KEY_LABELS: Record<DuplicateMatchKey, string> = {
  external_id: 'Cùng ID nguồn',
  slug: 'Cùng slug',
  url: 'Cùng URL gốc',
  name_address: 'Cùng tên + địa chỉ',
  accent_insensitive_name_address: 'Cùng tên + địa chỉ (bỏ dấu)',
  same_phone: 'Cùng số điện thoại',
  similar_name_nearby: 'Tên giống, ở gần',
};

export function describeMatchKey(key: string): string {
  return MATCH_KEY_LABELS[key as DuplicateMatchKey] ?? key;
}

export function describeDuplicateScope(scope: string): string {
  if (scope === 'existing_db') return 'Trong CSDL';
  if (scope === 'intra_batch') return 'Trong tệp';
  return scope;
}

export const DECISION_LABELS: Record<RecordDecision, string> = {
  valid: 'Hợp lệ',
  review_required: 'Cần duyệt',
  rejected: 'Bị loại',
};

export function describeDecision(decision: string): string {
  return DECISION_LABELS[decision as RecordDecision] ?? decision;
}

export function validateReviewInput(decision: ReviewDecisionInput, note: string): string | null {
  const trimmed = note.trim();
  if (decision === 'reject' && trimmed.length === 0) {
    return 'Bắt buộc nhập lý do khi từ chối.';
  }
  if (trimmed.length > REVIEW_NOTE_MAX_LENGTH) {
    return `Ghi chú tối đa ${REVIEW_NOTE_MAX_LENGTH} ký tự.`;
  }
  return null;
}

export function buildReviewPayload(
  decision: ReviewDecisionInput,
  note: string,
): { decision: ReviewDecisionInput; note?: string } {
  const trimmed = note.trim();
  return trimmed ? { decision, note: trimmed } : { decision };
}

export function normalizeReviewQueueResponse(raw: unknown): ReviewQueueResponse {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReviewQueueResponse>;
  const data = Array.isArray(body.data) ? body.data : [];
  const toPositiveInt = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
  const limit = toPositiveInt(body.limit, REVIEW_QUEUE_PAGE_SIZE) || REVIEW_QUEUE_PAGE_SIZE;
  const total = toPositiveInt(body.total, data.length);
  return {
    data,
    total,
    page: toPositiveInt(body.page, 1) || 1,
    limit,
    totalPages: toPositiveInt(body.totalPages, Math.ceil(total / limit)),
  };
}

export function describeAuditAction(action: string): string {
  if (action === 'RESTAURANT_REVIEW_APPROVE') return 'Duyệt';
  if (action === 'RESTAURANT_REVIEW_REJECT') return 'Từ chối';
  return action;
}

export function describeReviewActor(entry: ReviewHistoryEntry): string {
  const admin = entry.adminId;
  const role = entry.details?.actorRole;
  if (admin && typeof admin === 'object') {
    const name = admin.fullName || admin.username || admin._id || 'Không rõ';
    const actorRole = admin.role || role;
    return actorRole ? `${name} (${actorRole})` : name;
  }
  if (typeof admin === 'string') {
    return role ? `${admin} (${role})` : admin;
  }
  return role ? `Không rõ (${role})` : 'Không rõ';
}

export interface RestaurantReviewFlags {
  status?: string | null;
  requiresManualReview?: boolean | null;
  reviewStatus?: string | null;
}

export type ReviewBadgeVariant = 'warning' | 'danger' | 'info';

export function getRestaurantReviewBadge(
  restaurant: RestaurantReviewFlags,
): { label: string; variant: ReviewBadgeVariant } | null {
  if (restaurant.requiresManualReview === true) {
    return { label: 'Cần duyệt', variant: 'warning' };
  }
  if (restaurant.status === 'pending') {
    return { label: 'Chờ duyệt', variant: 'info' };
  }
  if (restaurant.reviewStatus === 'rejected') {
    return { label: 'Đã từ chối', variant: 'danger' };
  }
  return null;
}

export function needsAdminReview(restaurant: RestaurantReviewFlags): boolean {
  return restaurant.requiresManualReview === true || restaurant.status === 'pending';
}

// A pending restaurant only changes status through the review flow, so the
// edit form must not send a status for it.
export function isStatusLockedForReview(restaurant?: RestaurantReviewFlags | null): boolean {
  return restaurant?.status === 'pending';
}

export function buildEditableStatusPayload(
  restaurant: RestaurantReviewFlags | null | undefined,
  formStatus: string,
): { status?: string } {
  return isStatusLockedForReview(restaurant) ? {} : { status: formStatus };
}
