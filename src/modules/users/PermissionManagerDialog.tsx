'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, ShieldAlert, X } from 'lucide-react';
import {
  diffPermissions,
  findPageAccessWarnings,
  groupPermissionCatalog,
  hasPermissionChanges,
} from './permission-editor';

export type PermissionDialogStatus = 'loading' | 'ready' | 'saving' | 'error' | 'forbidden';

export interface PermissionDialogProps {
  targetName: string;
  targetEmail?: string;
  status: PermissionDialogStatus;
  /** Backend catalog (`GET /admin/permissions`). */
  catalog: readonly string[];
  /** Permissions currently stored on the account. */
  initial: readonly string[];
  /** Permissions currently ticked in the form. */
  selected: readonly string[];
  errorMessage?: string | null;
  successMessage?: string | null;
  catalogWarning?: string | null;
  onToggle: (permission: string, enabled: boolean) => void;
  onToggleGroup: (module: string, enabled: boolean) => void;
  onSave: () => void;
  onRetry: () => void;
  onClose: () => void;
}

export function PermissionManagerDialog(props: PermissionDialogProps) {
  const {
    targetName,
    targetEmail,
    status,
    catalog,
    initial,
    selected,
    errorMessage,
    successMessage,
    catalogWarning,
  } = props;
  const groups = groupPermissionCatalog(catalog);
  const chosen = new Set(selected);
  const { added, removed } = diffPermissions(initial, selected);
  const changed = hasPermissionChanges(initial, selected);
  const warnings = findPageAccessWarnings(selected, catalog);
  // A failed save keeps the form (and the ticked boxes) so the user can retry.
  const showEditor = catalog.length > 0 && status !== 'loading' && status !== 'forbidden';
  const editable = showEditor && status !== 'saving';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="permission-dialog-title"
      data-testid="permission-dialog"
      data-status={status}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm"
    >
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
          <div>
            <h3
              id="permission-dialog-title"
              className="font-heading text-lg font-bold text-slate-900 flex items-center gap-2"
            >
              <KeyRound className="w-5 h-5 text-primary-600" /> Phân quyền quản trị
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {targetName}
              {targetEmail ? ` · ${targetEmail}` : ''} · {selected.length}/{catalog.length} quyền
            </p>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            aria-label="Đóng"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-4 overflow-y-auto space-y-4 flex-1">
          {status === 'loading' && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-primary-600" /> Đang tải danh mục quyền...
            </div>
          )}

          {status === 'forbidden' && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800"
            >
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                Máy chủ từ chối (403): chỉ Super Admin được quản lý quyền.
                {errorMessage ? ` ${errorMessage}` : ''}
              </span>
            </div>
          )}

          {status === 'error' && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800"
            >
              <span className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                {errorMessage || 'Không thể tải hoặc lưu quyền.'}
              </span>
              <button
                type="button"
                onClick={props.onRetry}
                className="text-xs font-bold underline shrink-0"
              >
                Thử lại
              </button>
            </div>
          )}

          {successMessage && status === 'ready' && (
            <div
              role="status"
              className="flex items-start gap-2 p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> {successMessage}
            </div>
          )}

          {catalogWarning && showEditor && (
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
              {catalogWarning}
            </div>
          )}

          {showEditor && (
            <>
              <p className="text-xs text-slate-500">
                Tài khoản admin mới không có quyền nào. Chỉ những quyền được chọn dưới đây có hiệu lực, từ
                request kế tiếp của tài khoản đó.
              </p>
              {groups.map((group) => {
                const checkedCount = group.permissions.filter((p) => chosen.has(p.name)).length;
                const allChecked = checkedCount === group.permissions.length;
                return (
                  <fieldset
                    key={group.module}
                    className="border border-slate-200 rounded-2xl p-3"
                    data-module={group.module}
                  >
                    <legend className="px-1 text-xs font-bold text-slate-700">
                      {group.label}{' '}
                      <span className="font-medium text-slate-400">
                        ({checkedCount}/{group.permissions.length})
                      </span>
                    </legend>
                    <div className="flex justify-end -mt-1 mb-1">
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => props.onToggleGroup(group.module, !allChecked)}
                        className="text-[11px] font-semibold text-primary-700 hover:underline disabled:opacity-50"
                      >
                        {allChecked ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {group.permissions.map((entry) => (
                        <label
                          key={entry.name}
                          className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            name={entry.name}
                            checked={chosen.has(entry.name)}
                            disabled={!editable}
                            onChange={(e) => props.onToggle(entry.name, e.target.checked)}
                            className="mt-0.5 w-4 h-4 rounded text-primary-600"
                          />
                          <span>
                            <code className="text-[11px] text-slate-500">{entry.name}</code>
                            <span className="block">{entry.label}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}

              {warnings.length > 0 && (
                <ul className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 list-disc pl-6 space-y-1">
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}

              {changed && (
                <p className="text-xs text-slate-600" data-testid="permission-diff">
                  {added.length > 0 && <span className="text-emerald-700">+ {added.join(', ')} </span>}
                  {removed.length > 0 && <span className="text-rose-700">− {removed.join(', ')}</span>}
                </p>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button
            type="button"
            onClick={props.onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
          >
            Đóng
          </button>
          {showEditor && (
            <button
              type="button"
              onClick={props.onSave}
              disabled={!editable || !changed}
              className="px-4 py-2 text-sm font-semibold text-white bg-primary-600 hover:bg-primary-700 rounded-xl disabled:opacity-50 inline-flex items-center gap-2"
            >
              {status === 'saving' && <Loader2 className="w-4 h-4 animate-spin" />}
              {status === 'saving' ? 'Đang lưu...' : 'Lưu quyền'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
