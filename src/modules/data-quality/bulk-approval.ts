// Bulk approval for the data-quality review queue. Reuses the single-record
// endpoint PATCH /restaurants/:id/review once per selected restaurant: the BE
// checks data_quality.approve and "still awaiting review" (409) per record and
// writes one audit entry each, so no bulk endpoint is needed.

import { needsAdminReview, type ReviewQueueItem } from '../../shared/lib/data-quality';
import type { AdminPermission } from '../../shared/lib/permissions';

export const BULK_APPROVE_PERMISSION: AdminPermission = 'data_quality.approve';
export const BULK_FAILURE_PREVIEW_LIMIT = 5;

export type SelectionState = 'none' | 'some' | 'all';

export interface BulkItemRef {
  id: string;
  name: string;
}

export interface BulkFailure extends BulkItemRef {
  message: string;
}

export interface BulkApprovalResult {
  total: number;
  succeeded: BulkItemRef[];
  failed: BulkFailure[];
}

export function canBulkApprove(can: (permission: AdminPermission) => boolean): boolean {
  return can(BULK_APPROVE_PERMISSION);
}

// Only records still in the queue's "awaiting review" state may be selected.
export function isBulkApprovable(item: ReviewQueueItem): boolean {
  return Boolean(item?._id) && needsAdminReview(item);
}

export function selectableIds(items: readonly ReviewQueueItem[]): string[] {
  return items.filter(isBulkApprovable).map((item) => item._id);
}

// Drops ids that left the list or are no longer awaiting review.
export function pruneSelection(
  selected: ReadonlySet<string>,
  items: readonly ReviewQueueItem[],
): Set<string> {
  const allowed = new Set(selectableIds(items));
  return new Set([...selected].filter((id) => allowed.has(id)));
}

export function toggleSelection(
  selected: ReadonlySet<string>,
  item: ReviewQueueItem,
): Set<string> {
  const next = new Set(selected);
  if (next.has(item._id)) {
    next.delete(item._id);
  } else if (isBulkApprovable(item)) {
    next.add(item._id);
  }
  return next;
}

export function getPageSelectionState(
  selected: ReadonlySet<string>,
  items: readonly ReviewQueueItem[],
): SelectionState {
  const ids = selectableIds(items);
  const count = ids.filter((id) => selected.has(id)).length;
  if (count === 0) return 'none';
  return count === ids.length ? 'all' : 'some';
}

// Header checkbox: selects every approvable row of the current page only,
// never the whole queue; clears them when the page is already fully selected.
export function togglePageSelection(
  selected: ReadonlySet<string>,
  items: readonly ReviewQueueItem[],
): Set<string> {
  const ids = selectableIds(items);
  const next = new Set(selected);
  if (getPageSelectionState(selected, items) === 'all') {
    ids.forEach((id) => next.delete(id));
  } else {
    ids.forEach((id) => next.add(id));
  }
  return next;
}

export function toBulkItemRefs(
  selected: ReadonlySet<string>,
  items: readonly ReviewQueueItem[],
): BulkItemRef[] {
  return items
    .filter((item) => selected.has(item._id) && isBulkApprovable(item))
    .map((item) => ({ id: item._id, name: item.tenQuan?.trim() || item._id }));
}

// Approves one record at a time; a failure is recorded and the loop moves on.
export async function runBulkApproval(
  targets: readonly BulkItemRef[],
  approveOne: (id: string) => Promise<unknown>,
  describeError: (error: unknown) => string,
  onProgress?: (done: number, total: number) => void,
): Promise<BulkApprovalResult> {
  const result: BulkApprovalResult = { total: targets.length, succeeded: [], failed: [] };
  for (const [index, target] of targets.entries()) {
    try {
      await approveOne(target.id);
      result.succeeded.push(target);
    } catch (error) {
      result.failed.push({ ...target, message: describeError(error) });
    }
    onProgress?.(index + 1, targets.length);
  }
  return result;
}

export function describeBulkResult(result: BulkApprovalResult): string {
  const ok = result.succeeded.length;
  const failed = result.failed.length;
  if (failed === 0) return `Đã duyệt ${ok}/${result.total} quán.`;
  if (ok === 0) return `Không duyệt được quán nào (${failed}/${result.total} thất bại).`;
  return `Đã duyệt ${ok}/${result.total} quán, ${failed} quán thất bại.`;
}

export function bulkResultTone(result: BulkApprovalResult): 'success' | 'partial' | 'error' {
  if (result.failed.length === 0) return 'success';
  return result.succeeded.length === 0 ? 'error' : 'partial';
}

export interface ExecuteBulkApprovalOptions {
  targets: readonly BulkItemRef[];
  canApprove: boolean;
  approveOne: (id: string) => Promise<unknown>;
  describeError: (error: unknown) => string;
  refresh: () => Promise<unknown>;
  onProgress?: (done: number, total: number) => void;
}

export const MISSING_APPROVE_PERMISSION_MESSAGE = `Bạn cần quyền ${BULK_APPROVE_PERMISSION} để duyệt quán.`;

// Without data_quality.approve nothing is sent. The queue is always reloaded
// afterwards, even if something throws, so the list reflects the server.
export async function executeBulkApproval(options: ExecuteBulkApprovalOptions): Promise<BulkApprovalResult> {
  const { targets, canApprove, approveOne, describeError, refresh, onProgress } = options;
  try {
    if (!canApprove) {
      return {
        total: targets.length,
        succeeded: [],
        failed: targets.map((t) => ({ ...t, message: MISSING_APPROVE_PERMISSION_MESSAGE })),
      };
    }
    return await runBulkApproval(targets, approveOne, describeError, onProgress);
  } finally {
    await refresh();
  }
}
