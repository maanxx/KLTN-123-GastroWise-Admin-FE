'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  EyeOff,
  Loader2,
  Lock,
  MessageSquareHeart,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { ApiErrorNotice } from '@/shared/components/ui/ApiErrorNotice';
import { apiClient } from '@/shared/lib/axios';
import { buildAdminRestaurantListParams } from '@/shared/lib/data-quality';
import { useAdminAuth } from '@/shared/components/layout/AdminLayout';
import {
  OWNER_REVIEWS_SEARCH_MAX,
  buildFeaturePayload,
  buildOwnerReviewsQuery,
  buildPinPayload,
  describeOwnerReviewError,
  describeOwnerReviewStatus,
  isOwnerReviewReadOnly,
  parseOwnerReview,
  parseOwnerReviewsResponse,
  type OwnerReview,
  type OwnerReviewStatus,
  type OwnerReviewStatusFilter,
  type OwnerReviewsPage,
} from '@/modules/owner-reviews/owner-reviews';

interface OwnedRestaurant {
  id: string;
  name: string;
}

const STATUS_OPTIONS: { value: OwnerReviewStatusFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'active', label: 'Đang hiển thị' },
  { value: 'hidden', label: 'Đã bị ẩn' },
  { value: 'pending', label: 'Chờ duyệt' },
];

const STATUS_BADGE: Record<OwnerReviewStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  hidden: 'bg-slate-100 text-slate-600 border-slate-300',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
};

function formatDate(iso: string | null): string {
  if (!iso) return 'Không rõ thời gian';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Không rõ thời gian' : d.toLocaleString('vi-VN');
}

export default function OwnerReviewsPage() {
  const { isOwner } = useAdminAuth();

  const [restaurants, setRestaurants] = useState<OwnedRestaurant[] | null>(null);
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null);

  const [status, setStatus] = useState<OwnerReviewStatusFilter>('all');
  const [restaurantId, setRestaurantId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<OwnerReviewsPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Restaurant filter: GET /admin/restaurants is owner-scoped by the backend.
  useEffect(() => {
    if (!isOwner) return;
    apiClient
      .get('/admin/restaurants', { params: buildAdminRestaurantListParams() })
      .then((res) => {
        const list = (res.data as { data?: unknown })?.data;
        if (!Array.isArray(list)) throw new Error('Phản hồi danh sách nhà hàng không đúng định dạng.');
        setRestaurants(
          list
            .map((r: { _id?: unknown; tenQuan?: unknown }) => ({
              id: typeof r?._id === 'string' ? r._id : '',
              name: typeof r?.tenQuan === 'string' && r.tenQuan.trim() ? r.tenQuan : 'Nhà hàng chưa có tên',
            }))
            .filter((r) => r.id),
        );
      })
      .catch((err) => setRestaurantsError(describeOwnerReviewError(err, 'Không tải được danh sách nhà hàng.')));
  }, [isOwner]);

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiClient.get('/admin/owner/reviews', {
        params: buildOwnerReviewsQuery({ page, status, restaurantId, search }),
      });
      setResult(parseOwnerReviewsResponse(res.data));
    } catch (err) {
      setResult(null);
      setLoadError(describeOwnerReviewError(err, 'Không tải được danh sách đánh giá.'));
    } finally {
      setLoading(false);
    }
  }, [page, status, restaurantId, search]);

  useEffect(() => {
    if (isOwner) fetchReviews();
  }, [isOwner, fetchReviews]);

  const applySearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const patchReview = async (review: OwnerReview, body: Record<string, unknown>) => {
    if (isOwnerReviewReadOnly(review)) return;
    setBusyId(review.id);
    setActionError(null);
    try {
      const res = await apiClient.patch(`/admin/owner/reviews/${review.id}`, body);
      const updated = parseOwnerReview(res.data);
      setResult((prev) =>
        prev ? { ...prev, items: prev.items.map((item) => (item.id === updated.id ? updated : item)) } : prev,
      );
    } catch (err) {
      setActionError(describeOwnerReviewError(err, 'Không cập nhật được đánh giá.'));
    } finally {
      setBusyId(null);
    }
  };

  const noRestaurants = restaurants !== null && restaurants.length === 0;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <MessageSquareHeart className="w-6 h-6 text-primary-600" /> Đánh giá quán của tôi
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Đánh giá của khách về các nhà hàng bạn sở hữu. Bạn có thể ghim và đánh dấu nổi bật; việc ẩn hoặc xoá
            đánh giá do quản trị viên thực hiện.
          </p>
        </div>
        {result && (
          <span className="text-xs font-semibold text-slate-500" data-testid="owner-reviews-total">
            {result.total} đánh giá
          </span>
        )}
      </div>

      {/* Filters */}
      <form onSubmit={applySearch} className="flex flex-col md:flex-row gap-3" data-testid="owner-reviews-filters">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchInput}
            maxLength={OWNER_REVIEWS_SEARCH_MAX}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo nội dung hoặc tên người viết"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>
        <select
          aria-label="Lọc theo trạng thái"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value as OwnerReviewStatusFilter);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Lọc theo nhà hàng"
          value={restaurantId}
          disabled={!restaurants || restaurants.length === 0}
          onChange={(e) => {
            setPage(1);
            setRestaurantId(e.target.value);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white disabled:opacity-60"
        >
          <option value="">Tất cả nhà hàng của tôi</option>
          {(restaurants ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" icon={<Search className="w-4 h-4" />}>
          Tìm
        </Button>
      </form>

      {restaurantsError && <ApiErrorNotice message={`Bộ lọc nhà hàng: ${restaurantsError}`} />}
      {actionError && <ApiErrorNotice message={actionError} onRetry={() => setActionError(null)} />}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 flex justify-center text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : loadError ? (
          <ApiErrorNotice message={loadError} onRetry={fetchReviews} />
        ) : !result || result.items.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500" data-testid="owner-reviews-empty">
            {noRestaurants
              ? 'Tài khoản chưa sở hữu nhà hàng nào, nên chưa có đánh giá.'
              : search || status !== 'all' || restaurantId
                ? 'Không có đánh giá nào khớp bộ lọc.'
                : 'Nhà hàng của bạn chưa có đánh giá nào.'}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100" data-testid="owner-reviews-list">
            {result.items.map((review) => {
              const readOnly = isOwnerReviewReadOnly(review);
              const statusInfo = describeOwnerReviewStatus(review.status);
              const busy = busyId === review.id;
              return (
                <li
                  key={review.id}
                  data-testid="owner-review-row"
                  data-review-id={review.id}
                  data-status={review.status}
                  className={`p-5 flex flex-col md:flex-row gap-4 ${readOnly ? 'bg-slate-50/80' : ''}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-semibold ${review.author ? 'text-slate-900' : 'text-slate-400 italic'}`}>
                        {review.author ?? 'Không có tên'}
                      </span>
                      <span
                        title={statusInfo.hint}
                        data-testid="owner-review-status"
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${STATUS_BADGE[review.status]}`}
                      >
                        {review.status === 'hidden' && <EyeOff className="w-3 h-3" />}
                        {statusInfo.label}
                      </span>
                      {review.isFeatured && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Nổi bật
                        </span>
                      )}
                      {review.pinnedAt && (
                        <span
                          className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 flex items-center gap-1"
                          title={`Ghim lúc ${formatDate(review.pinnedAt)}`}
                        >
                          <Pin className="w-3 h-3" /> Đã ghim
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3">
                      <span>{review.restaurantName ?? 'Nhà hàng chưa có tên'}</span>
                      <span>{formatDate(review.createdAt)}</span>
                      <span className="flex items-center gap-0.5">
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                        {review.rating === null ? 'Chưa chấm điểm' : review.rating}
                      </span>
                    </div>
                    <p className={`text-sm mt-2 whitespace-pre-line ${readOnly ? 'text-slate-500' : 'text-slate-700'}`}>
                      {review.content || <span className="italic text-slate-400">Không có nội dung</span>}
                    </p>
                  </div>

                  <div className="flex md:flex-col gap-2 shrink-0 md:w-44">
                    {readOnly ? (
                      <p
                        data-testid="owner-review-readonly"
                        className="text-xs text-slate-500 flex items-start gap-1.5 bg-white border border-slate-200 rounded-lg p-2"
                      >
                        <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        Quản trị viên đã ẩn đánh giá này. Bạn chỉ được xem.
                      </p>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          data-testid="owner-review-pin"
                          onClick={() => patchReview(review, buildPinPayload(!review.pinnedAt))}
                          icon={review.pinnedAt ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        >
                          {review.pinnedAt ? 'Bỏ ghim' : 'Ghim'}
                        </Button>
                        <Button
                          size="sm"
                          variant={review.isFeatured ? 'secondary' : 'outline'}
                          disabled={busy}
                          data-testid="owner-review-feature"
                          onClick={() => patchReview(review, buildFeaturePayload(!review.isFeatured))}
                          icon={busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        >
                          {review.isFeatured ? 'Bỏ nổi bật' : 'Đánh dấu nổi bật'}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {result && result.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            Trang {result.page} / {result.totalPages}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}>
              Trước
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={loading || page >= result.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
