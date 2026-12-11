import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OWNER_REVIEWS_PAGE_SIZE,
  buildFeaturePayload,
  buildOwnerReviewsQuery,
  buildPinPayload,
  describeOwnerReviewError,
  describeOwnerReviewStatus,
  isOwnerReviewReadOnly,
  parseOwnerReview,
  parseOwnerReviewsResponse,
} from '../../../modules/owner-reviews/owner-reviews';

const RID = '64b7f0c2a1b2c3d4e5f60718';
const REST = '64b7f0c2a1b2c3d4e5f60001';

function apiError(status: number, message?: string) {
  return { isAxiosError: true, response: { status, data: message ? { message } : {} } };
}

function review(overrides: Record<string, unknown> = {}) {
  return {
    _id: RID,
    restaurantId: { _id: REST, tenQuan: 'Quán A', diaChi: '1 Lê Lợi' },
    userName: 'Lan',
    noiDung: 'Ngon',
    diemReview: 4,
    aiSentimentLabel: 'POSITIVE',
    status: 'active',
    isFeatured: false,
    pinnedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('buildOwnerReviewsQuery (QueryOwnerReviewsDto)', () => {
  it('defaults to page 1 and the page size, with no other key', () => {
    assert.deepEqual(buildOwnerReviewsQuery(), { page: 1, limit: OWNER_REVIEWS_PAGE_SIZE });
  });

  it('never sends an owner id, whatever the caller passes', () => {
    const query = buildOwnerReviewsQuery({ ownerId: 'x', userId: 'y' } as never);
    assert.deepEqual(Object.keys(query).sort(), ['limit', 'page']);
  });

  it('clamps page/limit to the DTO ranges', () => {
    assert.deepEqual(buildOwnerReviewsQuery({ page: 0, limit: 0 }), { page: 1, limit: 1 });
    assert.deepEqual(buildOwnerReviewsQuery({ page: 5000, limit: 500 }), { page: 1000, limit: 100 });
    assert.deepEqual(buildOwnerReviewsQuery({ page: 2.7, limit: Number.NaN }), { page: 2, limit: OWNER_REVIEWS_PAGE_SIZE });
  });

  it('trims search, drops blanks and cuts it to 100 characters', () => {
    assert.equal(buildOwnerReviewsQuery({ search: '  ngon  ' }).search, 'ngon');
    assert.equal(buildOwnerReviewsQuery({ search: '   ' }).search, undefined);
    assert.equal(buildOwnerReviewsQuery({ search: 'a'.repeat(150) }).search?.length, 100);
  });

  it('sends status only for active/hidden/pending ("all" means no filter)', () => {
    assert.equal(buildOwnerReviewsQuery({ status: 'all' }).status, undefined);
    assert.equal(buildOwnerReviewsQuery({ status: 'hidden' }).status, 'hidden');
    assert.equal(buildOwnerReviewsQuery({ status: 'pending' }).status, 'pending');
    assert.equal(buildOwnerReviewsQuery({ status: 'deleted' as never }).status, undefined);
  });

  it('sends restaurantId only when it is a Mongo id', () => {
    assert.equal(buildOwnerReviewsQuery({ restaurantId: REST }).restaurantId, REST);
    assert.equal(buildOwnerReviewsQuery({ restaurantId: 'abc' }).restaurantId, undefined);
    assert.equal(buildOwnerReviewsQuery({ restaurantId: '' }).restaurantId, undefined);
  });
});

describe('parseOwnerReview', () => {
  it('maps the #55 document (populated restaurant)', () => {
    assert.deepEqual(parseOwnerReview(review({ isFeatured: true, pinnedAt: '2026-12-02T00:00:00.000Z' })), {
      id: RID,
      restaurantId: REST,
      restaurantName: 'Quán A',
      author: 'Lan',
      rating: 4,
      content: 'Ngon',
      status: 'active',
      isFeatured: true,
      pinnedAt: '2026-12-02T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      sentimentLabel: 'POSITIVE',
    });
  });

  it('keeps missing values missing (no invented author, rating or name)', () => {
    const r = parseOwnerReview(review({ userName: '', diemReview: undefined, restaurantId: REST }));
    assert.equal(r.author, null);
    assert.equal(r.rating, null);
    assert.equal(r.restaurantName, null);
    assert.equal(r.restaurantId, REST);
  });

  it('reads a missing status as the schema default "active" and keeps hidden', () => {
    assert.equal(parseOwnerReview(review({ status: undefined })).status, 'active');
    assert.equal(parseOwnerReview(review({ status: 'hidden' })).status, 'hidden');
  });

  it('rejects malformed documents instead of guessing', () => {
    assert.throws(() => parseOwnerReview(null));
    assert.throws(() => parseOwnerReview(review({ _id: undefined })));
    assert.throws(() => parseOwnerReview(review({ restaurantId: null })));
    assert.throws(() => parseOwnerReview(review({ status: 'deleted' })));
  });
});

describe('parseOwnerReviewsResponse', () => {
  it('reads { data, total, page, limit, totalPages }', () => {
    const page = parseOwnerReviewsResponse({ data: [review()], total: 11, page: 2, limit: 10, totalPages: 2 });
    assert.equal(page.items.length, 1);
    assert.deepEqual({ ...page, items: [] }, { items: [], total: 11, page: 2, limit: 10, totalPages: 2 });
  });

  it('accepts the empty answer for an owner without restaurants', () => {
    assert.deepEqual(parseOwnerReviewsResponse({ data: [], total: 0, page: 1, limit: 10, totalPages: 0 }).items, []);
  });

  it('throws on any other shape (never an empty list)', () => {
    assert.throws(() => parseOwnerReviewsResponse([]));
    assert.throws(() => parseOwnerReviewsResponse({ data: [] }));
    assert.throws(() => parseOwnerReviewsResponse({ data: 'x', total: 0, page: 1, limit: 10, totalPages: 0 }));
    assert.throws(() => parseOwnerReviewsResponse({ data: [], total: -1, page: 1, limit: 10, totalPages: 0 }));
  });
});

describe('read-only rule and status labels (Q72)', () => {
  it('hidden reviews are read-only; active and pending are not', () => {
    assert.equal(isOwnerReviewReadOnly({ status: 'hidden' }), true);
    assert.equal(isOwnerReviewReadOnly({ status: 'active' }), false);
    assert.equal(isOwnerReviewReadOnly({ status: 'pending' }), false);
  });

  it('labels each status distinctly', () => {
    const labels = (['active', 'hidden', 'pending'] as const).map((s) => describeOwnerReviewStatus(s).label);
    assert.deepEqual(labels, ['Đang hiển thị', 'Đã bị ẩn', 'Chờ duyệt']);
  });
});

describe('PATCH payloads: exactly one allowed key', () => {
  it('pin sends pinnedAt = now (ISO), unpin sends null', () => {
    const now = new Date('2026-12-11T08:00:00.000Z');
    assert.deepEqual(buildPinPayload(true, now), { pinnedAt: '2026-12-11T08:00:00.000Z' });
    assert.deepEqual(buildPinPayload(false, now), { pinnedAt: null });
  });

  it('feature sends isFeatured only', () => {
    assert.deepEqual(buildFeaturePayload(true), { isFeatured: true });
    assert.deepEqual(buildFeaturePayload(false), { isFeatured: false });
  });

  it('never carries status or other moderation keys', () => {
    for (const body of [buildPinPayload(true), buildPinPayload(false), buildFeaturePayload(true)]) {
      assert.equal(Object.keys(body).length, 1);
      assert.ok(!('status' in body));
    }
  });
});

describe('describeOwnerReviewError', () => {
  it('explains 403, 404 and 400 with the backend message', () => {
    assert.match(describeOwnerReviewError(apiError(403, 'Nhà hàng không thuộc quyền sở hữu của bạn.'), 'x'), /^Không có quyền: Nhà hàng không thuộc/);
    assert.match(describeOwnerReviewError(apiError(403), 'x'), /không thuộc nhà hàng của bạn/);
    assert.match(describeOwnerReviewError(apiError(404), 'x'), /^Không tìm thấy đánh giá/);
    assert.match(describeOwnerReviewError(apiError(400, 'property status should not exist'), 'x'), /^Yêu cầu không hợp lệ: property status/);
  });

  it('falls back to the given text when there is no message', () => {
    assert.equal(describeOwnerReviewError(new Error(''), 'Lỗi mạng'), 'Lỗi mạng');
  });
});
