'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Badge } from '@/shared/components/ui/Badge';
import { apiClient } from '@/shared/lib/axios';
import { extractApiErrorMessage } from '@/shared/lib/auth';
import {
  ReviewHistoryEntry,
  describeAuditAction,
  describeReviewActor,
} from '@/shared/lib/data-quality';

export function formatReviewDateTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN');
}

interface ReviewHistoryModalProps {
  restaurantId: string;
  restaurantName?: string;
  onClose: () => void;
}

export function ReviewHistoryModal({ restaurantId, restaurantName, onClose }: ReviewHistoryModalProps) {
  const [entries, setEntries] = useState<ReviewHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    apiClient
      .get(`/restaurants/${restaurantId}/review-history`)
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        setEntries(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) setError(extractApiErrorMessage(err, 'Không thể tải lịch sử duyệt.'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-4">
          <h3 className="font-heading text-lg font-extrabold text-slate-900">
            Lịch sử duyệt: {restaurantName ?? restaurantId}
          </h3>
          <button onClick={onClose} aria-label="Đóng"><X className="h-5 w-5 text-slate-400" /></button>
        </div>
        {isLoading ? (
          <div className="flex items-center gap-2 py-8 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /> Đang tải...</div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>
        ) : entries.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-400">Chưa có quyết định duyệt nào.</div>
        ) : (
          <ol className="space-y-3">
            {entries.map((entry) => (
              <li key={entry._id} className="rounded-xl border border-slate-200 p-3 text-xs text-slate-700" data-testid="review-history-entry">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Badge variant={entry.action === 'RESTAURANT_REVIEW_APPROVE' ? 'success' : 'danger'}>
                    {describeAuditAction(entry.action)}
                  </Badge>
                  <span className="font-semibold">{describeReviewActor(entry)}</span>
                  <span className="text-slate-400">{formatReviewDateTime(entry.createdAt)}</span>
                </div>
                <div>
                  Trạng thái: <span className="font-mono">{entry.details?.previousStatus ?? '—'}</span> →{' '}
                  <span className="font-mono">{entry.details?.newStatus ?? '—'}</span>
                  {entry.details?.previousQuarantineReason && (
                    <span className="ml-2 text-slate-500">(cách ly trước đó: {entry.details.previousQuarantineReason})</span>
                  )}
                </div>
                {entry.details?.note && <div className="mt-1 italic">“{entry.details.note}”</div>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
