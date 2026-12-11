'use client';

import React, { useState, useEffect } from 'react';
import {
  Users, Utensils, Sparkles,
  Clock, MessageSquare, SmilePlus, Frown, Meh, Route, Heart, Star,
  MapPin, ChevronRight, ImageOff,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { apiClient } from '@/shared/lib/axios';
import { ADMIN_RESTAURANT_COUNT_PARAMS, getDashboardAccess } from '@/shared/lib/dashboard-access';
import {
  LOADING,
  TOP_FAVORITES_LIMIT,
  buildItineraryActivity,
  forbidden,
  metricError,
  parseItineraryTotal,
  parseListTotal,
  parseReviewStats,
  parseTopFavorites,
  type ActivityPoint,
  type Metric,
  type ReviewStats,
  type TopFavorite,
} from '@/shared/lib/insights';
import { MetricNotice, MetricValue } from '@/shared/components/ui/MetricState';
import { useAdminAuth } from '@/shared/components/layout/AdminLayout';

interface RecentReviewSnippet {
  _id: string;
  userName?: string;
  noiDung?: string;
  aiSentimentLabel?: string;
}

interface RecentUserSnippet {
  _id?: string;
  id?: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  picture?: string;
  email?: string;
  role?: string;
}

interface DashboardData {
  restaurants: Metric<number>;
  users: Metric<number>;
  recentUsers: Metric<RecentUserSnippet[]>;
  reviewTotal: Metric<number>;
  recentReviews: Metric<RecentReviewSnippet[]>;
  reviewStats: Metric<ReviewStats>;
  itineraries: Metric<number>;
  activity: Metric<ActivityPoint[]>;
  topFavorites: Metric<TopFavorite[]>;
}

const ALL_LOADING: DashboardData = {
  restaurants: LOADING,
  users: LOADING,
  recentUsers: LOADING,
  reviewTotal: LOADING,
  recentReviews: LOADING,
  reviewStats: LOADING,
  itineraries: LOADING,
  activity: LOADING,
  topFavorites: LOADING,
};

function sentimentOf(label?: string): 'pos' | 'neg' | 'neu' | null {
  const lbl = (label || '').toUpperCase();
  if (!lbl) return null;
  if (lbl.includes('POS') || lbl === 'LABEL_2') return 'pos';
  if (lbl.includes('NEG') || lbl === 'LABEL_0') return 'neg';
  return 'neu';
}

function settle<T>(
  result: PromiseSettledResult<{ data: unknown } | null>,
  parse: (body: unknown) => Metric<T>,
): Metric<T> {
  if (result.status === 'rejected') return metricError(result.reason);
  return result.value ? parse(result.value.data) : LOADING;
}

export default function DashboardPage() {
  const { currentUser, isOwner } = useAdminAuth();
  const access = getDashboardAccess(currentUser);
  const accessKey = JSON.stringify(access);
  const [data, setData] = useState<DashboardData>(ALL_LOADING);
  const isLoading = Object.values(data).some((m) => m.state === 'loading');

  useEffect(() => {
    let cancelled = false;
    async function fetchAllStats() {
      setData(ALL_LOADING);
      const skip = Promise.resolve(null);
      const [restaurantsRes, usersRes, reviewsRes, itinerariesRes, favoritesRes, reviewStatsRes] =
        await Promise.allSettled([
          access.restaurants ? apiClient.get('/admin/restaurants', { params: ADMIN_RESTAURANT_COUNT_PARAMS }) : skip,
          access.users ? apiClient.get('/users', { params: { limit: 5 } }) : skip,
          access.reviews ? apiClient.get('/admin/reviews', { params: { limit: 5 } }) : skip,
          access.itineraries ? apiClient.get('/itineraries/all') : skip,
          access.analytics ? apiClient.get('/favorites/top', { params: { limit: TOP_FAVORITES_LIMIT } }) : skip,
          access.reviewStats ? apiClient.get('/reviews/stats') : skip,
        ]);
      if (cancelled) return;

      const listOf = <T,>(body: unknown): Metric<T[]> => {
        const list = (body as { data?: unknown } | null)?.data;
        return Array.isArray(list)
          ? { state: 'ok', value: list as T[] }
          : { state: 'error', message: 'Phản hồi danh sách không đúng định dạng.' };
      };

      setData({
        restaurants: access.restaurants ? settle(restaurantsRes, parseListTotal) : forbidden('restaurants.read'),
        users: access.users ? settle(usersRes, parseListTotal) : forbidden('users.read'),
        recentUsers: access.users ? settle(usersRes, (b) => listOf<RecentUserSnippet>(b)) : forbidden('users.read'),
        reviewTotal: access.reviews ? settle(reviewsRes, parseListTotal) : forbidden('reviews.read'),
        recentReviews: access.reviews
          ? settle(reviewsRes, (b) => listOf<RecentReviewSnippet>(b))
          : forbidden('reviews.read'),
        reviewStats: access.reviewStats ? settle(reviewStatsRes, parseReviewStats) : forbidden('analytics.read'),
        itineraries: access.itineraries ? settle(itinerariesRes, parseItineraryTotal) : forbidden('itineraries.read'),
        activity: access.activity
          ? settle(itinerariesRes, (b) => buildItineraryActivity(b))
          : forbidden(access.analytics ? 'itineraries.read' : 'analytics.read'),
        topFavorites: access.analytics ? settle(favoritesRes, parseTopFavorites) : forbidden('analytics.read'),
      });
    }
    fetchAllStats();
    return () => {
      cancelled = true;
    };
    // Refetch only when the set of allowed widgets changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessKey]);

  const { reviewStats } = data;
  const stats = reviewStats.state === 'ok' ? reviewStats.value : null;
  // Aggregated count (analytics.read) first; the review list total (reviews.read) otherwise.
  const reviewCount: Metric<number> =
    reviewStats.state === 'ok'
      ? { state: 'ok', value: reviewStats.value.totalReviews }
      : access.reviewStats && (reviewStats.state !== 'error' || !access.reviews)
        ? (reviewStats as Metric<number>)
        : data.reviewTotal;

  const sentimentPieData = stats
    ? [
        { name: `Tích cực (${stats.positiveCount})`, value: stats.positiveCount, color: '#10b981' },
        { name: `Trung tính (${stats.neutralCount})`, value: stats.neutralCount, color: '#f59e0b' },
        { name: `Tiêu cực (${stats.negativeCount})`, value: stats.negativeCount, color: '#ef4444' },
      ].filter((slice) => slice.value > 0)
    : [];

  const statCards = [
    {
      name: isOwner ? 'Nhà hàng của bạn' : 'Nhà hàng (CMS)',
      metric: data.restaurants,
      change: isOwner ? 'Quán bạn sở hữu' : 'Tất cả trạng thái',
      visible: access.restaurants,
      icon: Utensils,
      color: 'text-emerald-600',
      bg: 'bg-emerald-50',
      border: 'border-emerald-100',
    },
    {
      name: 'Người dùng (CRM)',
      metric: data.users,
      change: 'Tổng tài khoản',
      icon: Users,
      color: 'text-blue-600',
      bg: 'bg-blue-50',
      border: 'border-blue-100',
      visible: access.users,
    },
    {
      name: 'Đánh giá (Reviews)',
      metric: reviewCount,
      change: stats ? `${stats.positiveCount} tích cực / ${stats.negativeCount} tiêu cực` : 'Tổng số đánh giá',
      visible: access.reviewStats || access.reviews,
      icon: MessageSquare,
      color: 'text-amber-600',
      bg: 'bg-amber-50',
      border: 'border-amber-100',
    },
    {
      name: 'Lộ trình AI (Itineraries)',
      metric: data.itineraries,
      change: 'Tổng lộ trình đã tạo',
      icon: Route,
      color: 'text-purple-600',
      bg: 'bg-purple-50',
      border: 'border-purple-100',
      visible: access.itineraries,
    },
  ].filter((card) => card.visible);

  const sentimentCards = [
    { key: 'pos', label: 'AI Sentiment Tích cực', count: stats?.positiveCount, pct: stats?.positivePercent, icon: SmilePlus, tone: 'emerald' },
    { key: 'neu', label: 'AI Sentiment Trung tính', count: stats?.neutralCount, pct: stats?.neutralPercent, icon: Meh, tone: 'amber' },
    { key: 'neg', label: 'AI Sentiment Tiêu cực', count: stats?.negativeCount, pct: stats?.negativePercent, icon: Frown, tone: 'rose' },
  ] as const;
  const toneClass = {
    emerald: { box: 'bg-emerald-50 border-emerald-200', icon: 'bg-emerald-100 text-emerald-600', title: 'text-emerald-600', value: 'text-emerald-700', sub: 'text-emerald-500' },
    amber: { box: 'bg-amber-50 border-amber-200', icon: 'bg-amber-100 text-amber-600', title: 'text-amber-600', value: 'text-amber-700', sub: 'text-amber-500' },
    rose: { box: 'bg-rose-50 border-rose-200', icon: 'bg-rose-100 text-rose-600', title: 'text-rose-600', value: 'text-rose-700', sub: 'text-rose-500' },
  };

  const hasAnyWidget = Object.values(access).some(Boolean);

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="bg-primary-100 text-primary-700 text-xs font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" /> GastroWise Admin
            </span>
            {!isLoading && hasAnyWidget && (
              <span className="text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 font-semibold px-2.5 py-0.5 rounded-full">
                ● Dữ liệu từ API
              </span>
            )}
          </div>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Tổng Quan Hệ Thống
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs font-semibold text-slate-600 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-slate-400" />
            Hôm nay: {new Date().toLocaleDateString('vi-VN')}
          </div>
        </div>
      </div>

      {/* Stats Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {statCards.map((stat) => (
          <div
            key={stat.name}
            data-testid="dashboard-stat-card"
            className={`bg-white p-6 rounded-2xl border shadow-sm flex items-start justify-between transition-all hover:shadow-md ${stat.border}`}
          >
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{stat.name}</p>
              <h3 className="font-heading text-3xl font-extrabold text-slate-900 mt-2">
                <MetricValue metric={stat.metric} render={(v) => v.toLocaleString('vi-VN')} />
              </h3>
              {stat.metric.state === 'ok' ? (
                <p className="text-xs font-semibold text-slate-500 mt-2">{stat.change}</p>
              ) : (
                <MetricNotice metric={stat.metric} className="mt-2" />
              )}
            </div>
            <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${stat.bg} ${stat.color} shadow-sm`}>
              <stat.icon className="h-6 w-6" />
            </div>
          </div>
        ))}
      </div>

      {!hasAnyWidget && (
        <div
          data-testid="dashboard-no-widgets"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
        >
          Tài khoản chưa được cấp quyền xem số liệu nào trên Tổng quan. Liên hệ Super Admin để được cấp quyền
          (ví dụ: restaurants.read, reviews.read, analytics.read).
        </div>
      )}

      {/* Sentiment AI Stats Row (aggregates: analytics.read, Q71) */}
      {access.reviewStats && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4" data-testid="dashboard-sentiment-row">
          {sentimentCards.map((card) => {
            const t = toneClass[card.tone];
            return (
              <div key={card.key} className={`${t.box} border rounded-2xl p-4 flex items-center gap-4`}>
                <div className={`${t.icon} p-3 rounded-xl`}>
                  <card.icon className="h-6 w-6" />
                </div>
                <div>
                  <p className={`text-xs font-bold uppercase ${t.title}`}>{card.label}</p>
                  <p className={`text-2xl font-extrabold ${t.value}`}>
                    <MetricValue metric={reviewStats} render={() => card.count} />
                  </p>
                  {stats ? (
                    <p className={`text-xs ${t.sub}`}>{card.pct}% trên tổng {stats.totalReviews} đánh giá</p>
                  ) : (
                    <MetricNotice metric={reviewStats} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Charts Grid */}
      {(access.analytics || access.reviewStats) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Itinerary activity: created_at of GET /itineraries/all (no booking data exists) */}
          {access.analytics && (
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6" data-testid="dashboard-activity">
              <div className="mb-6">
                <h2 className="font-heading text-lg font-bold text-slate-900">
                  Lượt tạo Lộ trình AI (7 ngày qua)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">Đếm theo ngày tạo (created_at) của lộ trình</p>
              </div>
              {data.activity.state === 'ok' ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.activity.value} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorItn" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', color: '#fff', border: 'none' }}
                        labelStyle={{ fontWeight: 'bold', color: '#94a3b8' }}
                      />
                      <Area type="monotone" dataKey="itineraries" name="Lộ trình được tạo" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorItn)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 w-full flex items-center justify-center">
                  {data.activity.state === 'loading' ? (
                    <span className="w-full h-full bg-slate-50 animate-pulse rounded-xl" />
                  ) : (
                    <MetricNotice metric={data.activity} className="text-sm" />
                  )}
                </div>
              )}
            </div>
          )}

          {/* Sentiment Pie Chart */}
          {access.reviewStats && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6" data-testid="dashboard-sentiment-pie">
              <h2 className="font-heading text-lg font-bold text-slate-900 mb-1">
                Phân Tích AI Sentiment
              </h2>
              <p className="text-xs text-slate-500 mb-4">Tỷ lệ cảm xúc trên toàn bộ đánh giá</p>
              <div className="h-64 w-full">
                {stats && sentimentPieData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={sentimentPieData} cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={5} dataKey="value">
                        {sentimentPieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', color: '#fff', border: 'none' }}
                        formatter={(val: unknown) => [`${String(val)} review`, '']}
                      />
                      <Legend iconType="circle" layout="vertical" verticalAlign="middle" align="right" wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center">
                    {reviewStats.state === 'loading' ? (
                      <span className="w-full h-full bg-slate-50 animate-pulse rounded-xl" />
                    ) : (
                      <MetricNotice metric={reviewStats} className="text-sm" />
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top favorited restaurants (analytics.read) */}
      {access.analytics && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6" data-testid="dashboard-top-favorites">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="bg-rose-100 text-rose-700 p-1.5 rounded-xl">
                  <Heart className="w-5 h-5 fill-rose-500 text-rose-500" />
                </span>
                <h2 className="font-heading text-lg font-bold text-slate-900">
                  Top Quán Ăn Được Lưu Nhiều Nhất
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Số lượt lưu quán (Heart Bookmark) của khách hàng trên Web & Mobile
              </p>
            </div>
            {access.restaurants && (
              <a
                href="/restaurants"
                className="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1 hover:underline shrink-0"
              >
                Quản lý tất cả quán ăn <ChevronRight className="w-4 h-4" />
              </a>
            )}
          </div>

          {data.topFavorites.state !== 'ok' ? (
            <div className="py-10 flex justify-center">
              {data.topFavorites.state === 'loading' ? (
                <span className="w-full h-24 bg-slate-50 animate-pulse rounded-xl" />
              ) : (
                <MetricNotice metric={data.topFavorites} className="text-sm" />
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.topFavorites.value.map((item, idx) => {
                const rank = idx + 1;
                const rankBadge =
                  rank === 1
                    ? { bg: 'bg-amber-400 text-amber-950 shadow-amber-200', label: '🥇 Top 1' }
                    : rank === 2
                      ? { bg: 'bg-slate-300 text-slate-800 shadow-slate-200', label: '🥈 Top 2' }
                      : rank === 3
                        ? { bg: 'bg-amber-600 text-white shadow-amber-300', label: '🥉 Top 3' }
                        : { bg: 'bg-slate-100 text-slate-600', label: `#${rank}` };

                return (
                  <div
                    key={item.id}
                    className="group relative bg-slate-50/70 hover:bg-slate-50 border border-slate-200/80 rounded-2xl p-4 transition-all hover:shadow-md flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <span className={`text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm ${rankBadge.bg}`}>
                          {rankBadge.label}
                        </span>
                        <span className="flex items-center gap-1 text-xs font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full">
                          <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                          {item.saves} lượt lưu
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        {item.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.avatarUrl}
                            alt={item.name}
                            className="w-14 h-14 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0"
                          />
                        ) : (
                          <div
                            className="w-14 h-14 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0"
                            title="Quán chưa có ảnh"
                          >
                            <ImageOff className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-sm text-slate-900 truncate group-hover:text-primary-600 transition-colors">
                            {item.name}
                          </h4>
                          <div className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{item.address ?? 'Chưa có địa chỉ'}</span>
                          </div>
                          <div className="flex items-center gap-1 text-amber-500 text-xs font-bold mt-1">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>{item.rating === null ? 'Chưa có điểm' : item.rating.toFixed(1)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {item.tags.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-200/60 flex flex-wrap gap-1">
                        {item.tags.slice(0, 2).map((t) => (
                          <span key={t} className="text-[10px] font-medium text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recent Data Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Review list (detail data: reviews.read) */}
        {access.reviews && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden" data-testid="dashboard-recent-reviews">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-heading font-bold text-slate-900 flex items-center gap-2">
                  <MessageSquare className="h-5 w-5 text-primary-600" /> Đánh giá Gần đây
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Đánh giá nổi bật trước, sau đó mới nhất</p>
              </div>
              <a href="/reviews" className="text-xs text-primary-600 font-semibold hover:underline">Xem tất cả →</a>
            </div>
            <div className="divide-y divide-slate-50">
              {data.recentReviews.state === 'loading' ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="px-6 py-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 bg-slate-100 rounded animate-pulse w-3/4" />
                      <div className="h-2.5 bg-slate-100 rounded animate-pulse w-1/2" />
                    </div>
                  </div>
                ))
              ) : data.recentReviews.state !== 'ok' ? (
                <div className="px-6 py-8 flex justify-center">
                  <MetricNotice metric={data.recentReviews} className="text-sm" />
                </div>
              ) : data.recentReviews.value.length === 0 ? (
                <div className="px-6 py-8 text-center text-sm text-slate-400">Chưa có đánh giá nào</div>
              ) : (
                data.recentReviews.value.slice(0, 5).map((r) => {
                  const sentiment = sentimentOf(r.aiSentimentLabel);
                  const author = r.userName?.trim() || null;
                  return (
                    <div key={r._id} className="px-6 py-3 flex items-start gap-3 hover:bg-slate-50/50">
                      <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 font-bold flex items-center justify-center text-xs shrink-0">
                        {(author || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`font-semibold text-sm truncate ${author ? 'text-slate-900' : 'text-slate-400 italic'}`}>
                            {author ?? 'Không có tên'}
                          </span>
                          <span
                            title={sentiment ? r.aiSentimentLabel : 'Chưa phân tích cảm xúc'}
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              sentiment === 'pos' ? 'bg-emerald-100 text-emerald-700'
                                : sentiment === 'neg' ? 'bg-rose-100 text-rose-700'
                                  : sentiment === 'neu' ? 'bg-amber-100 text-amber-700'
                                    : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {sentiment === 'pos' ? '😊' : sentiment === 'neg' ? '😡' : sentiment === 'neu' ? '😐' : 'Chưa phân tích'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">&ldquo;{r.noiDung}&rdquo;</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Recent Users (users.read) */}
        {access.users && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-heading font-bold text-slate-900 flex items-center gap-2">
                <Users className="h-5 w-5 text-blue-600" /> Người dùng Mới nhất
              </h3>
              <a href="/users" className="text-xs text-primary-600 font-semibold hover:underline">Quản lý →</a>
            </div>
            <div className="divide-y divide-slate-50">
              {data.recentUsers.state === 'loading' ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="px-6 py-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 bg-slate-100 rounded animate-pulse w-3/4" />
                      <div className="h-2.5 bg-slate-100 rounded animate-pulse w-1/2" />
                    </div>
                  </div>
                ))
              ) : data.recentUsers.state !== 'ok' ? (
                <div className="px-6 py-8 flex justify-center">
                  <MetricNotice metric={data.recentUsers} className="text-sm" />
                </div>
              ) : data.recentUsers.value.length === 0 ? (
                <div className="px-6 py-8 text-center text-sm text-slate-400">Chưa có người dùng nào</div>
              ) : (
                data.recentUsers.value.map((u) => {
                  const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username || u.email || 'Chưa có tên';
                  return (
                    <div key={u._id || u.id} className="px-6 py-3 flex items-center gap-3 hover:bg-slate-50/50">
                      {u.picture ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={u.picture} alt={name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0">
                          {name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">{name}</div>
                        <div className="text-xs text-slate-500 truncate">{u.email}</div>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        u.role === 'admin' || u.role === 'super_admin' ? 'bg-rose-100 text-rose-700' :
                        u.role === 'owner' ? 'bg-indigo-100 text-indigo-700' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {u.role}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
