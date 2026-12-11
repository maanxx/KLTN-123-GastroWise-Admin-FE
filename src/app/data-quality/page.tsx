'use client';

import React, { useEffect, useState } from 'react';
import { ClipboardCheck, FileSearch, ShieldAlert } from 'lucide-react';
import { useAdminAuth } from '@/shared/components/layout/AdminLayout';
import { PreviewPanel } from '@/modules/data-quality/PreviewPanel';
import { ReviewQueuePanel } from '@/modules/data-quality/ReviewQueuePanel';

type TabKey = 'preview' | 'review';

export default function DataQualityPage() {
  const { can } = useAdminAuth();
  const [tab, setTab] = useState<TabKey>('preview');

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (requested === 'review') setTab('review');
  }, []);

  const selectTab = (next: TabKey) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url.toString());
  };

  // The route guard already requires data_quality.preview; kept as a second check.
  if (!can('data_quality.preview')) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <ShieldAlert className="h-10 w-10 text-rose-500 mb-3" />
        Bạn cần quyền data_quality.preview để truy cập trang này.
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'preview', label: 'Kiểm tra dữ liệu nhập', icon: <FileSearch className="h-4 w-4" /> },
    { key: 'review', label: 'Hàng chờ duyệt', icon: <ClipboardCheck className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-extrabold text-slate-900">Chất lượng dữ liệu & Duyệt quán</h1>
        <p className="text-sm text-slate-500 mt-1">
          Kiểm tra dữ liệu trước khi nhập, phát hiện quán trùng lặp và duyệt các quán đang chờ.
        </p>
      </div>
      <div className="flex gap-2 border-b border-slate-200" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => selectTab(t.key)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'preview' ? <PreviewPanel /> : <ReviewQueuePanel />}
    </div>
  );
}
