'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, History, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { Badge } from '@/shared/components/ui/Badge';
import { apiClient } from '@/shared/lib/axios';
import { extractApiErrorMessage } from '@/shared/lib/auth';
import { useAdminAuth } from '@/shared/components/layout/AdminLayout';
import {
  REVIEW_NOTE_MAX_LENGTH,
  REVIEW_QUEUE_PAGE_SIZE,
  ReviewDecisionInput,
  ReviewQueueItem,
  ReviewQueueResponse,
  buildReviewPayload,
  getRestaurantReviewBadge,
  normalizeReviewQueueResponse,
  validateReviewInput,
} from '@/shared/lib/data-quality';
import { ReviewHistoryModal, formatReviewDateTime } from './ReviewHistoryModal';
import {
  BulkApprovalResult,
  BulkItemRef,
  canBulkApprove,
  executeBulkApproval,
  getPageSelectionState,
  isBulkApprovable,
  pruneSelection,
  toBulkItemRefs,
  togglePageSelection,
  toggleSelection,
} from './bulk-approval';
import {
  BulkApproveDialog,
  BulkProgress,
  BulkResultNotice,
  BulkSelectionBar,
  RowCheckbox,
  SelectAllCheckbox,
} from './BulkApprovalControls';

function describeOrigin(item: ReviewQueueItem): string {
  if (item.externalSource) {
    return item.externalSourceId ? `${item.externalSource} · ${item.externalSourceId}` : item.externalSource;
  }
  if (item.ownerId) return 'Chủ quán gửi';
  return '—';
}

export function ReviewQueuePanel() {
  const { can } = useAdminAuth();
  const canApprove = can('data_quality.approve');
  const canReject = can('data_quality.reject');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<ReviewQueueResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [action, setAction] = useState<{ item: ReviewQueueItem; decision: ReviewDecisionInput } | null>(null);
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [historyFor, setHistoryFor] = useState<ReviewQueueItem | null>(null);

  const canBulk = canBulkApprove(can);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkTargets, setBulkTargets] = useState<BulkItemRef[] | null>(null);
  const [bulkProgress, setBulkProgress] = useState<BulkProgress | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkApprovalResult | null>(null);
  const isBulkRunning = bulkProgress !== null;

  const fetchQueue = useCallback(async (targetPage: number) => {
    setIsLoading(true);
    setLoadError(null);
    // Any reload (page change, refresh, after a decision) starts a fresh selection.
    setSelected(new Set());
    try {
      const res = await apiClient.get('/restaurants/admin/review-queue', {
        params: { page: targetPage, limit: REVIEW_QUEUE_PAGE_SIZE },
      });
      const normalized = normalizeReviewQueueResponse(res.data);
      if (normalized.data.length === 0 && targetPage > 1 && normalized.totalPages < targetPage) {
        setPage(Math.max(1, normalized.totalPages));
        return;
      }
      setQueue(normalized);
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, 'Không thể tải hàng chờ duyệt.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQueue(page);
  }, [fetchQueue, page]);

  const openAction = (item: ReviewQueueItem, decision: ReviewDecisionInput) => {
    setAction({ item, decision });
    setNote('');
    setActionError(null);
  };

  const submitAction = async () => {
    if (!action) return;
    if (!(action.decision === 'approve' ? canApprove : canReject)) {
      setActionError(`Bạn cần quyền data_quality.${action.decision} để thực hiện thao tác này.`);
      return;
    }
    const inputError = validateReviewInput(action.decision, note);
    if (inputError) {
      setActionError(inputError);
      return;
    }
    setIsSubmitting(true);
    setActionError(null);
    try {
      await apiClient.patch(
        `/restaurants/${action.item._id}/review`,
        buildReviewPayload(action.decision, note),
      );
      setNotice(
        `${action.decision === 'approve' ? 'Đã duyệt' : 'Đã từ chối'} "${action.item.tenQuan ?? action.item._id}".`,
      );
      setAction(null);
      await fetchQueue(page);
    } catch (err) {
      setActionError(extractApiErrorMessage(err, 'Không thể lưu quyết định duyệt.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const items = useMemo(() => queue?.data ?? [], [queue]);
  const totalPages = Math.max(1, queue?.totalPages ?? 1);
  // Only ids still listed and still awaiting review count as selected.
  const effectiveSelection = useMemo(() => pruneSelection(selected, items), [selected, items]);
  const pageSelectionState = getPageSelectionState(effectiveSelection, items);
  const hasSelectableRows = items.some(isBulkApprovable);

  const openBulkApprove = () => {
    if (!canBulk) return;
    const targets = toBulkItemRefs(effectiveSelection, items);
    if (targets.length === 0) return;
    setBulkResult(null);
    setBulkTargets(targets);
  };

  const submitBulkApprove = async () => {
    if (!bulkTargets || isBulkRunning) return;
    setNotice(null);
    setBulkProgress({ done: 0, total: bulkTargets.length });
    try {
      const result = await executeBulkApproval({
        targets: bulkTargets,
        canApprove: canBulk,
        approveOne: (id) => apiClient.patch(`/restaurants/${id}/review`, buildReviewPayload('approve', '')),
        describeError: (err) => extractApiErrorMessage(err, 'Không thể duyệt quán này.'),
        refresh: () => fetchQueue(page),
        onProgress: (done, total) => setBulkProgress({ done, total }),
      });
      setBulkResult(result);
    } finally {
      setBulkProgress(null);
      setBulkTargets(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-600">
          Quán bị gắn cờ cần duyệt khi nhập dữ liệu hoặc do chủ quán gửi lên. Quán chỉ hiển thị công khai sau khi được duyệt.
          {queue && <span className="ml-1 font-semibold text-slate-800">Tổng: {queue.total}</span>}
          {!canApprove && !canReject && (
            <span className="block mt-1 text-xs text-amber-700" data-testid="review-queue-read-only">
              Chế độ chỉ xem: cần quyền data_quality.approve hoặc data_quality.reject để duyệt quán.
            </span>
          )}
        </div>
        <Button variant="outline" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={() => fetchQueue(page)} disabled={isLoading || isBulkRunning}>
          Tải lại
        </Button>
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
          <button onClick={() => setNotice(null)} aria-label="Đóng thông báo"><X className="h-4 w-4" /></button>
        </div>
      )}
      {bulkResult && <BulkResultNotice result={bulkResult} onClose={() => setBulkResult(null)} />}
      {canBulk && (
        <BulkSelectionBar
          count={effectiveSelection.size}
          disabled={isLoading || isBulkRunning}
          onApprove={openBulkApprove}
          onClear={() => setSelected(new Set())}
        />
      )}
      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> {loadError}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-primary-500" /> Đang tải hàng chờ duyệt...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-700">
                <tr>
                  {canBulk && (
                    <th className="w-10 px-4 py-3">
                      <SelectAllCheckbox
                        state={pageSelectionState}
                        disabled={!hasSelectableRows || isBulkRunning}
                        onToggle={() => setSelected((prev) => togglePageSelection(pruneSelection(prev, items), items))}
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">Nhà hàng</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Lý do cách ly</th>
                  <th className="px-4 py-3">Nguồn</th>
                  <th className="px-4 py-3">Cập nhật</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={canBulk ? 7 : 6} className="py-12 text-center text-slate-400">Không có quán nào đang chờ duyệt.</td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const badge = getRestaurantReviewBadge(item);
                    return (
                      <tr
                        key={item._id}
                        className={effectiveSelection.has(item._id) ? 'bg-primary-50/60' : 'hover:bg-slate-50/70'}
                      >
                        {canBulk && (
                          <td className="w-10 px-4 py-3">
                            <RowCheckbox
                              name={item.tenQuan || item._id}
                              checked={effectiveSelection.has(item._id)}
                              disabled={!isBulkApprovable(item) || isBulkRunning}
                              onToggle={() => setSelected((prev) => toggleSelection(pruneSelection(prev, items), item))}
                            />
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{item.tenQuan || '(không có tên)'}</div>
                          <div className="text-xs text-slate-500">{item.diaChi || '(không có địa chỉ)'}</div>
                          {(item.giaCa || item.contactPhone) && (
                            <div className="text-[11px] text-slate-400">
                              {[item.giaCa, item.contactPhone].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Badge>{item.status ?? 'không rõ'}</Badge>
                            {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{item.quarantineReason || '—'}</td>
                        <td className="px-4 py-3 text-xs">{describeOrigin(item)}</td>
                        <td className="px-4 py-3 text-xs">{formatReviewDateTime(item.updatedAt ?? item.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5 whitespace-nowrap">
                            {canApprove && (
                              <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={() => openAction(item, 'approve')}>
                                Duyệt
                              </Button>
                            )}
                            {canReject && (
                              <Button size="sm" variant="danger" icon={<X className="h-3.5 w-3.5" />} onClick={() => openAction(item, 'reject')}>
                                Từ chối
                              </Button>
                            )}
                            <Button size="sm" variant="outline" icon={<History className="h-3.5 w-3.5" />} onClick={() => setHistoryFor(item)}>
                              Lịch sử
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          <span>Trang {queue?.page ?? page} / {totalPages}</span>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" disabled={page <= 1 || isLoading || isBulkRunning} onClick={() => setPage((p) => p - 1)} aria-label="Trang trước">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages || isLoading || isBulkRunning} onClick={() => setPage((p) => p + 1)} aria-label="Trang sau">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-heading text-lg font-extrabold text-slate-900">
              {action.decision === 'approve' ? 'Duyệt quán' : 'Từ chối quán'}: {action.item.tenQuan ?? action.item._id}
            </h3>
            <p className="text-sm text-slate-600">
              {action.decision === 'approve'
                ? 'Quán sẽ chuyển sang "open", gỡ cờ duyệt và hiển thị công khai.'
                : 'Quán sẽ chuyển sang "closed" với lý do REJECTED_BY_ADMIN và không hiển thị công khai.'}
            </p>
            <label className="block text-xs font-semibold text-slate-600">
              {action.decision === 'reject' ? 'Lý do từ chối (bắt buộc)' : 'Ghi chú (tuỳ chọn)'}
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={REVIEW_NOTE_MAX_LENGTH}
                rows={4}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800"
              />
              <span className="block text-right text-[11px] text-slate-400">{note.length}/{REVIEW_NOTE_MAX_LENGTH}</span>
            </label>
            {actionError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{actionError}</div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAction(null)} disabled={isSubmitting}>Huỷ</Button>
              <Button
                variant={action.decision === 'approve' ? 'primary' : 'danger'}
                onClick={submitAction}
                disabled={isSubmitting}
                icon={isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
              >
                {action.decision === 'approve' ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {bulkTargets && (
        <BulkApproveDialog
          targets={bulkTargets}
          isSubmitting={isBulkRunning}
          progress={bulkProgress}
          onConfirm={submitBulkApprove}
          onCancel={() => setBulkTargets(null)}
        />
      )}

      {historyFor && (
        <ReviewHistoryModal
          restaurantId={historyFor._id}
          restaurantName={historyFor.tenQuan}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  );
}
