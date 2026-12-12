'use client';

import React from 'react';
import { CheckCheck, Loader2, X } from 'lucide-react';
import { Button } from '../../shared/components/ui/Button';
import {
  BULK_FAILURE_PREVIEW_LIMIT,
  bulkResultTone,
  describeBulkResult,
  type BulkApprovalResult,
  type BulkItemRef,
  type SelectionState,
} from './bulk-approval';

export interface BulkProgress {
  done: number;
  total: number;
}

const CHECKBOX_CLASS =
  'h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40';

export interface SelectAllCheckboxProps {
  state: SelectionState;
  disabled?: boolean;
  onToggle: () => void;
}

export function SelectAllCheckbox({ state, disabled, onToggle }: SelectAllCheckboxProps) {
  return (
    <input
      type="checkbox"
      data-testid="bulk-select-page"
      aria-label="Chọn tất cả quán trên trang này"
      title="Chọn tất cả quán trên trang này"
      checked={state === 'all'}
      aria-checked={state === 'some' ? 'mixed' : state === 'all'}
      ref={(el) => {
        if (el) el.indeterminate = state === 'some';
      }}
      disabled={disabled}
      onChange={onToggle}
      className={CHECKBOX_CLASS}
    />
  );
}

export interface RowCheckboxProps {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export function RowCheckbox({ name, checked, disabled, onToggle }: RowCheckboxProps) {
  return (
    <input
      type="checkbox"
      data-testid="bulk-select-row"
      aria-label={`Chọn quán ${name}`}
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
      className={CHECKBOX_CLASS}
    />
  );
}

export interface BulkSelectionBarProps {
  count: number;
  disabled?: boolean;
  onApprove: () => void;
  onClear: () => void;
}

export function BulkSelectionBar({ count, disabled, onApprove, onClear }: BulkSelectionBarProps) {
  if (count <= 0) return null;
  return (
    <div
      data-testid="bulk-selection-bar"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm"
    >
      <span className="font-semibold text-primary-800" data-testid="bulk-selected-count">
        Đã chọn {count} quán
      </span>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onClear} disabled={disabled} data-testid="bulk-clear">
          Bỏ chọn
        </Button>
        <Button
          size="sm"
          icon={<CheckCheck className="h-3.5 w-3.5" />}
          onClick={onApprove}
          disabled={disabled}
          data-testid="bulk-approve"
        >
          Duyệt đã chọn
        </Button>
      </div>
    </div>
  );
}

export interface BulkApproveDialogProps {
  targets: readonly BulkItemRef[];
  isSubmitting: boolean;
  progress: BulkProgress | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function BulkApproveDialog({ targets, isSubmitting, progress, onConfirm, onCancel }: BulkApproveDialogProps) {
  const count = targets.length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        data-testid="bulk-approve-dialog"
        className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
      >
        <h3 className="font-heading text-lg font-extrabold text-slate-900">Duyệt {count} quán đã chọn?</h3>
        <p className="text-sm text-slate-600">
          Mỗi quán sẽ chuyển sang &quot;open&quot;, gỡ cờ duyệt và hiển thị công khai. Các quán được duyệt lần lượt; quán
          nào lỗi sẽ được báo riêng và không làm dừng các quán còn lại.
        </p>
        <ul className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
          {targets.map((target) => (
            <li key={target.id} data-testid="bulk-approve-target">{target.name}</li>
          ))}
        </ul>
        {progress && (
          <p role="status" className="text-xs text-slate-500" data-testid="bulk-approve-progress">
            Đang duyệt {progress.done}/{progress.total}...
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={isSubmitting}>Huỷ</Button>
          <Button
            onClick={onConfirm}
            disabled={isSubmitting || count === 0}
            icon={isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            data-testid="bulk-approve-confirm"
          >
            Xác nhận duyệt {count} quán
          </Button>
        </div>
      </div>
    </div>
  );
}

const TONE_CLASS: Record<ReturnType<typeof bulkResultTone>, string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  partial: 'border-amber-200 bg-amber-50 text-amber-800',
  error: 'border-rose-200 bg-rose-50 text-rose-700',
};

export interface BulkResultNoticeProps {
  result: BulkApprovalResult;
  onClose: () => void;
}

export function BulkResultNotice({ result, onClose }: BulkResultNoticeProps) {
  const tone = bulkResultTone(result);
  const shown = result.failed.slice(0, BULK_FAILURE_PREVIEW_LIMIT);
  const hidden = result.failed.length - shown.length;
  return (
    <div
      role={tone === 'success' ? 'status' : 'alert'}
      data-testid="bulk-result"
      data-tone={tone}
      className={`rounded-xl border p-3 text-sm ${TONE_CLASS[tone]}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold" data-testid="bulk-result-summary">{describeBulkResult(result)}</span>
        <button onClick={onClose} aria-label="Đóng thông báo"><X className="h-4 w-4" /></button>
      </div>
      {shown.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs">
          {shown.map((failure) => (
            <li key={failure.id} data-testid="bulk-result-failure">
              <span className="font-semibold">{failure.name}</span>: {failure.message}
            </li>
          ))}
          {hidden > 0 && <li>... và {hidden} quán khác.</li>}
        </ul>
      )}
    </div>
  );
}
