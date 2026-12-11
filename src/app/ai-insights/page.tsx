'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, MessageSquareHeart, Zap, Download, Printer, BarChart2, Heart, Star, EyeOff, Pin, RefreshCw } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { apiClient } from '@/shared/lib/axios';
import { useAdminAuth } from '@/shared/components/layout/AdminLayout';
import { ADMIN_RESTAURANT_COUNT_PARAMS, getDashboardAccess } from '@/shared/lib/dashboard-access';
import {
  LOADING,
  TOP_FAVORITES_LIMIT,
  buildInsightsCsvRows,
  forbidden,
  metricError,
  parseListTotal,
  parseReviewStats,
  parseTopFavorites,
  toCsv,
  type InsightsReport,
} from '@/shared/lib/insights';
import { MetricNotice, MetricValue } from '@/shared/components/ui/MetricState';

const INITIAL: InsightsReport = { restaurants: LOADING, reviewStats: LOADING, topFavorites: LOADING };

export default function AiInsightsPage() {
  const { currentUser } = useAdminAuth();
  const access = getDashboardAccess(currentUser);
  const [report, setReport] = useState<InsightsReport>(INITIAL);
  const isLoading = Object.values(report).some((m) => m.state === 'loading');

  const fetchMetrics = useCallback(async () => {
    setReport(INITIAL);
    const [restRes, statsRes, favRes] = await Promise.allSettled([
      // The restaurant count needs restaurants.read on top of analytics.read.
      access.restaurants
        ? apiClient.get('/admin/restaurants', { params: ADMIN_RESTAURANT_COUNT_PARAMS })
        : Promise.resolve(null),
      apiClient.get('/reviews/stats'),
      apiClient.get('/favorites/top', { params: { limit: TOP_FAVORITES_LIMIT } }),
    ]);
    setReport({
      restaurants: !access.restaurants
        ? forbidden('restaurants.read')
        : restRes.status === 'rejected'
          ? metricError(restRes.reason)
          : parseListTotal(restRes.value?.data),
      reviewStats: statsRes.status === 'rejected' ? metricError(statsRes.reason) : parseReviewStats(statsRes.value.data),
      topFavorites: favRes.status === 'rejected' ? metricError(favRes.reason) : parseTopFavorites(favRes.value.data),
    });
  }, [access.restaurants]);

  useEffect(() => {
    if (access.analytics) fetchMetrics();
  }, [access.analytics, fetchMetrics]);

  const handleExportCSV = () => {
    const csvContent = toCsv(buildInsightsCsvRows(report, new Date()));
    const blob = new Blob(['﻿' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `GastroWise_AI_Insights_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const { restaurants, reviewStats, topFavorites } = report;
  const stats = reviewStats.state === 'ok' ? reviewStats.value : null;
  const topOne = topFavorites.state === 'ok' ? topFavorites.value[0] : null;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 print:p-0">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 rounded-3xl p-8 text-white shadow-xl relative overflow-hidden print:bg-slate-900 print:text-black">
        <div className="absolute top-0 right-0 p-8 opacity-20 pointer-events-none">
          <Sparkles className="w-64 h-64" />
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full text-xs font-bold mb-4 border border-white/20">
              <Zap className="w-4 h-4 text-yellow-300 fill-yellow-300" /> Số liệu tổng hợp từ API
            </div>
            <h1 className="font-heading text-3xl md:text-4xl font-extrabold mb-2">
              AI Business Insights & Report Center
            </h1>
            <p className="text-indigo-100 text-sm md:text-base leading-relaxed">
              Tổng hợp đánh giá đã được AI phân tích cảm xúc và mức độ yêu thích của khách hàng trên hệ thống GastroWise.
            </p>
          </div>

          {access.analytics && (
            <div className="flex flex-wrap md:flex-col gap-3 shrink-0 print:hidden">
              <Button
                onClick={handleExportCSV}
                disabled={isLoading}
                data-testid="ai-insights-export-csv"
                className="bg-white text-indigo-700 hover:bg-indigo-50 font-bold shadow-md"
                icon={<Download className="w-4 h-4 text-indigo-600" />}
              >
                Xuất Báo Cáo CSV
              </Button>
              <Button
                onClick={() => window.print()}
                disabled={isLoading}
                variant="ghost"
                className="bg-white/20 text-white hover:bg-white/30 border border-white/30 font-semibold"
                icon={<Printer className="w-4 h-4" />}
              >
                In / Báo Cáo PDF
              </Button>
              <Button
                onClick={fetchMetrics}
                disabled={isLoading}
                variant="ghost"
                className="bg-white/10 text-white hover:bg-white/20 border border-white/20 font-semibold"
                icon={<RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />}
              >
                Tải lại
              </Button>
            </div>
          )}
        </div>
      </div>

      {!access.analytics && (
        <div
          data-testid="ai-insights-no-access"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
        >
          Bạn cần quyền analytics.read để xem số liệu AI Insights. Liên hệ Super Admin để được cấp quyền.
        </div>
      )}

      {access.analytics && (
        <>
          {/* Metrics Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4" data-testid="ai-insights-restaurants">
              <div className="p-3.5 bg-indigo-50 text-indigo-600 rounded-2xl">
                <BarChart2 className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Nhà hàng hệ thống</div>
                <div className="text-2xl font-extrabold text-slate-900 font-heading mt-0.5">
                  <MetricValue metric={restaurants} render={(v) => v.toLocaleString('vi-VN')} />
                </div>
                {restaurants.state === 'ok' ? (
                  <div className="text-[11px] text-slate-500 font-medium mt-0.5">Tất cả trạng thái</div>
                ) : (
                  <MetricNotice metric={restaurants} className="mt-0.5" />
                )}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4" data-testid="ai-insights-reviews">
              <div className="p-3.5 bg-purple-50 text-purple-600 rounded-2xl">
                <MessageSquareHeart className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Đánh giá được phân tích</div>
                <div className="text-2xl font-extrabold text-slate-900 font-heading mt-0.5">
                  <MetricValue metric={reviewStats} render={(s) => s.totalReviews.toLocaleString('vi-VN')} />
                </div>
                {stats ? (
                  <div className="text-[11px] text-emerald-600 font-bold mt-0.5">{stats.positivePercent}% tích cực</div>
                ) : (
                  <MetricNotice metric={reviewStats} className="mt-0.5" />
                )}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4" data-testid="ai-insights-rating">
              <div className="p-3.5 bg-amber-50 text-amber-600 rounded-2xl">
                <Star className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Điểm đánh giá trung bình</div>
                <div className="text-2xl font-extrabold text-slate-900 font-heading mt-0.5">
                  <MetricValue
                    metric={reviewStats}
                    render={(s) => (s.avgRating === null ? <span className="text-sm text-slate-400">—</span> : s.avgRating.toFixed(1))}
                  />
                </div>
                {stats ? (
                  <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                    {stats.avgRating === null ? 'Chưa có điểm' : `Trên ${stats.totalReviews} đánh giá`}
                  </div>
                ) : (
                  <MetricNotice metric={reviewStats} className="mt-0.5" />
                )}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4" data-testid="ai-insights-top-favorite">
              <div className="p-3.5 bg-rose-50 text-rose-600 rounded-2xl">
                <Heart className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-xs text-slate-500 font-semibold">Quán được lưu nhiều nhất</div>
                {topOne ? (
                  <>
                    <div className="text-sm font-bold text-slate-900 line-clamp-1 mt-1">{topOne.name}</div>
                    <div className="text-[11px] text-rose-600 font-bold mt-0.5">{topOne.saves} lượt lưu</div>
                  </>
                ) : (
                  <>
                    <div className="mt-1">
                      <MetricValue metric={topFavorites} render={() => null} />
                    </div>
                    <MetricNotice metric={topFavorites} className="mt-0.5" />
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Sentiment breakdown */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm" data-testid="ai-insights-sentiment">
              <div className="flex items-center gap-3 mb-6">
                <div className="bg-rose-100 p-2.5 rounded-xl">
                  <MessageSquareHeart className="w-6 h-6 text-rose-600" />
                </div>
                <div>
                  <h2 className="font-heading text-xl font-bold text-slate-900">Phân bố cảm xúc đánh giá</h2>
                  <p className="text-xs text-slate-500">Nhãn AI sentiment trên toàn bộ đánh giá</p>
                </div>
              </div>

              {stats ? (
                <div className="space-y-4">
                  {[
                    { label: 'Tích cực', count: stats.positiveCount, pct: stats.positivePercent, bar: 'bg-emerald-500' },
                    { label: 'Trung tính', count: stats.neutralCount, pct: stats.neutralPercent, bar: 'bg-amber-500' },
                    { label: 'Tiêu cực', count: stats.negativeCount, pct: stats.negativePercent, bar: 'bg-rose-500' },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex justify-between text-sm font-semibold text-slate-700">
                        <span>{row.label}</span>
                        <span>
                          {row.count} đánh giá · {row.pct}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full ${row.bar}`} style={{ width: `${Math.min(100, Math.max(0, row.pct))}%` }} />
                      </div>
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                      <Pin className="w-4 h-4 text-indigo-500" /> {stats.featuredCount} đánh giá nổi bật
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                      <EyeOff className="w-4 h-4 text-slate-500" /> {stats.hiddenCount} đánh giá bị ẩn
                    </div>
                  </div>
                </div>
              ) : reviewStats.state === 'loading' ? (
                <div className="h-40 bg-slate-50 animate-pulse rounded-xl" />
              ) : (
                <div className="h-40 flex items-center justify-center">
                  <MetricNotice metric={reviewStats} className="text-sm" />
                </div>
              )}
            </div>

            {/* Top favorites list */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm" data-testid="ai-insights-favorites">
              <div className="flex items-center gap-3 mb-6">
                <div className="bg-primary-100 p-2.5 rounded-xl">
                  <Heart className="w-6 h-6 text-primary-600" />
                </div>
                <div>
                  <h2 className="font-heading text-xl font-bold text-slate-900">Quán được khách lưu nhiều nhất</h2>
                  <p className="text-xs text-slate-500">Theo số lượt lưu quán trên Web & Mobile</p>
                </div>
              </div>

              {topFavorites.state === 'ok' ? (
                <ol className="space-y-2">
                  {topFavorites.value.map((item, i) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <span className="text-sm font-semibold text-slate-800 truncate">
                        {i + 1}. {item.name}
                      </span>
                      <span className="text-xs font-bold text-rose-600 shrink-0">{item.saves} lượt lưu</span>
                    </li>
                  ))}
                </ol>
              ) : topFavorites.state === 'loading' ? (
                <div className="h-40 bg-slate-50 animate-pulse rounded-xl" />
              ) : (
                <div className="h-40 flex items-center justify-center">
                  <MetricNotice metric={topFavorites} className="text-sm" />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
