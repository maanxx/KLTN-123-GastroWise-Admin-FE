import React from 'react';
import { ShieldAlert } from 'lucide-react';

/** Inline error for a failed Admin API call (403 messages come from the backend). */
export function ApiErrorNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="m-4 flex items-start justify-between gap-3 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800"
    >
      <span className="flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
        {message}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="text-xs font-bold underline shrink-0">
          Thử lại
        </button>
      )}
    </div>
  );
}
