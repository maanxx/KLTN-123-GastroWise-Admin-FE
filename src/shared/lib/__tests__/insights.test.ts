import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_FAVORITES_REASON,
  NO_REVIEWS_REASON,
  buildInsightsCsvRows,
  buildItineraryActivity,
  describeMetricState,
  escapeCsvCell,
  forbidden,
  isFabricatedFavorites,
  metricError,
  parseItineraryTotal,
  parseListTotal,
  parseReviewStats,
  parseTopFavorites,
  toCsv,
  type Metric,
  type ReviewStats,
} from '../insights';

const REAL_STATS = {
  totalReviews: 20,
  positiveCount: 12,
  neutralCount: 5,
  negativeCount: 3,
  positivePercent: 60,
  neutralPercent: 25,
  negativePercent: 15,
  avgRating: 4.1,
  featuredCount: 2,
  hiddenCount: 1,
};

/** What GET /reviews/stats answers when the collection is empty (BE fallback). */
const BE_EMPTY_STATS = {
  totalReviews: 0,
  positiveCount: 0,
  negativeCount: 0,
  neutralCount: 0,
  positivePercent: 85,
  negativePercent: 5,
  neutralPercent: 10,
  avgRating: 4.8,
  featuredCount: 0,
  hiddenCount: 0,
};

function fav(id: string, count: number, extra: Record<string, unknown> = {}) {
  return { _id: id, tenQuan: `Quán ${id}`, count, diaChi: 'Q1', avatarUrl: '', diemTrungBinh: 4.2, tags: 'Lẩu, Nướng', ...extra };
}

describe('parseReviewStats', () => {
  it('returns the real figures', () => {
    assert.deepEqual(parseReviewStats(REAL_STATS), { state: 'ok', value: REAL_STATS });
  });

  it('treats totalReviews 0 as empty and ignores the invented 85/5/10% and 4.8', () => {
    const metric = parseReviewStats(BE_EMPTY_STATS);
    assert.deepEqual(metric, { state: 'empty', reason: NO_REVIEWS_REASON });
  });

  it('keeps a missing average missing', () => {
    const metric = parseReviewStats({ ...REAL_STATS, avgRating: null });
    assert.equal(metric.state === 'ok' && metric.value.avgRating, null);
  });

  it('reports malformed answers as errors, never as 0', () => {
    for (const body of [null, {}, { totalReviews: '20' }, { ...REAL_STATS, positiveCount: undefined }, []]) {
      assert.equal(parseReviewStats(body).state, 'error', JSON.stringify(body));
    }
  });
});

describe('parseTopFavorites (Q74)', () => {
  it('detects the backend fallback signature 24, 21, 18...', () => {
    assert.equal(isFabricatedFavorites([24, 21, 18, 15, 12].map((c, i) => fav(String(i), c))), true);
    assert.equal(isFabricatedFavorites([{ count: 24 }]), true);
    assert.equal(isFabricatedFavorites([24, 21, 17].map((c, i) => fav(String(i), c))), false);
    assert.equal(isFabricatedFavorites([]), false);
  });

  it('shows the fallback list as "no data", not as saves', () => {
    const body = [24, 21, 18, 15, 12].map((c, i) => fav(String(i), c));
    assert.deepEqual(parseTopFavorites(body), { state: 'empty', reason: NO_FAVORITES_REASON });
    assert.deepEqual(parseTopFavorites([]), { state: 'empty', reason: NO_FAVORITES_REASON });
  });

  it('maps real favorites without placeholders (no picsum, no 5.0, no default address)', () => {
    const metric = parseTopFavorites([fav('a', 3), fav('b', 1, { diaChi: '', diemTrungBinh: 0, tags: undefined })]);
    assert.equal(metric.state, 'ok');
    if (metric.state !== 'ok') return;
    assert.deepEqual(metric.value[0], {
      id: 'a', name: 'Quán a', address: 'Q1', avatarUrl: null, rating: 4.2, tags: ['Lẩu', 'Nướng'], saves: 3,
    });
    assert.deepEqual(metric.value[1], {
      id: 'b', name: 'Quán b', address: null, avatarUrl: null, rating: null, tags: [], saves: 1,
    });
  });

  it('reports malformed answers as errors', () => {
    assert.equal(parseTopFavorites({ data: [] }).state, 'error');
    assert.equal(parseTopFavorites([fav('a', 0)]).state, 'error');
    assert.equal(parseTopFavorites([{ _id: 'a', count: 2 }]).state, 'error');
  });
});

describe('buildItineraryActivity (Q75: created_at only, no booking series)', () => {
  const now = new Date(2026, 11, 11, 15, 0, 0);

  it('counts itineraries per local day for the last 7 days', () => {
    const body = [
      { created_at: new Date(2026, 11, 11, 9).toISOString() },
      { created_at: new Date(2026, 11, 11, 23, 59).toISOString() },
      { created_at: new Date(2026, 11, 5, 0, 1).toISOString() },
      { created_at: new Date(2026, 11, 4, 23, 59).toISOString() }, // 8 days ago: out of range
      { created_at: 'not a date' },
      {},
    ];
    const metric = buildItineraryActivity(body, now);
    assert.equal(metric.state, 'ok');
    if (metric.state !== 'ok') return;
    assert.equal(metric.value.length, 7);
    assert.equal(metric.value[0].label, '05/12');
    assert.equal(metric.value[6].label, '11/12');
    assert.deepEqual(metric.value.map((p) => p.itineraries), [1, 0, 0, 0, 0, 0, 2]);
    assert.ok(metric.value.every((p) => Object.keys(p).sort().join() === 'date,itineraries,label'));
  });

  it('is empty (not a zero chart) when nothing was created in range', () => {
    assert.equal(buildItineraryActivity([], now).state, 'empty');
    assert.equal(buildItineraryActivity([{ created_at: '2020-01-01T00:00:00Z' }], now).state, 'empty');
  });

  it('accepts { data: [] } and rejects other shapes', () => {
    assert.equal(buildItineraryActivity({ data: [] }, now).state, 'empty');
    assert.equal(buildItineraryActivity(null, now).state, 'error');
    assert.equal(buildItineraryActivity({ total: 3 }, now).state, 'error');
  });
});

describe('totals', () => {
  it('parseListTotal reads meta.total / total and never invents 0 or data.length', () => {
    assert.deepEqual(parseListTotal({ data: [{}], meta: { total: 178 } }), { state: 'ok', value: 178 });
    assert.deepEqual(parseListTotal({ total: 0 }), { state: 'ok', value: 0 });
    assert.deepEqual(parseListTotal({ totalUsers: 9 }), { state: 'ok', value: 9 });
    assert.equal(parseListTotal({ data: [{}] }).state, 'error');
    assert.equal(parseListTotal({ meta: { total: '7' } }).state, 'error');
    assert.equal(parseListTotal(null).state, 'error');
  });

  it('parseItineraryTotal reads arrays, { total } and { data }', () => {
    assert.deepEqual(parseItineraryTotal([{}, {}]), { state: 'ok', value: 2 });
    assert.deepEqual(parseItineraryTotal({ total: 4 }), { state: 'ok', value: 4 });
    assert.deepEqual(parseItineraryTotal({ data: [{}] }), { state: 'ok', value: 1 });
    assert.equal(parseItineraryTotal('x').state, 'error');
  });
});

describe('metric states', () => {
  it('describes every non-ok state explicitly', () => {
    assert.equal(describeMetricState({ state: 'loading' }), 'Đang tải');
    assert.equal(describeMetricState(forbidden('restaurants.read')), 'Cần quyền restaurants.read');
    assert.equal(describeMetricState({ state: 'empty', reason: 'Chưa có' }), 'Chưa có');
    assert.equal(describeMetricState({ state: 'error', message: 'timeout' }), 'Lỗi: timeout');
  });

  it('metricError keeps the backend message and marks 403', () => {
    assert.deepEqual(metricError({ response: { status: 403, data: { message: 'Thiếu quyền' } } }), {
      state: 'error',
      message: 'Không có quyền (403): Thiếu quyền',
    });
    assert.deepEqual(metricError({ response: { status: 500, data: {} } }, 'Hỏng'), { state: 'error', message: 'Hỏng' });
  });
});

describe('CSV', () => {
  it('escapes commas, quotes, newlines and formula prefixes', () => {
    assert.equal(escapeCsvCell('Quán A, Q1'), '"Quán A, Q1"');
    assert.equal(escapeCsvCell('Nói "ngon"'), '"Nói ""ngon"""');
    assert.equal(escapeCsvCell('a\nb'), '"a\nb"');
    assert.equal(escapeCsvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(escapeCsvCell(12), '12');
    assert.equal(escapeCsvCell(null), '');
    assert.equal(toCsv([['a', 'b,c'], [1]]), 'a,"b,c"\r\n1');
  });

  const exportedAt = new Date(2026, 11, 11, 10, 0, 0);
  const flat = (rows: (string | number)[][]) => rows.flat().map(String).join('|');

  it('writes the real figures', () => {
    const rows = buildInsightsCsvRows(
      {
        restaurants: { state: 'ok', value: 178 },
        reviewStats: { state: 'ok', value: REAL_STATS },
        topFavorites: { state: 'ok', value: [{ id: 'a', name: 'Quán A, Q1', address: null, avatarUrl: null, rating: null, tags: [], saves: 3 }] },
      },
      exportedAt,
    );
    const text = flat(rows);
    assert.match(text, /Tổng số nhà hàng\|178/);
    assert.match(text, /Tổng số đánh giá\|20/);
    assert.match(text, /Tỷ lệ tích cực\|60%/);
    assert.match(text, /1\. Quán A, Q1\|3/);
    assert.match(toCsv(rows), /"1\. Quán A, Q1",3/);
  });

  it('writes states instead of numbers and contains none of the old fake figures', () => {
    const rows = buildInsightsCsvRows(
      {
        restaurants: forbidden('restaurants.read'),
        reviewStats: parseReviewStats(BE_EMPTY_STATS) as Metric<ReviewStats>,
        topFavorites: { state: 'error', message: 'timeout' },
      },
      exportedAt,
    );
    const text = flat(rows);
    assert.match(text, /Tổng số nhà hàng\|Cần quyền restaurants\.read/);
    assert.match(text, /Tổng số đánh giá\|Chưa có đánh giá nào/);
    assert.match(text, /Lỗi: timeout/);
    for (const fake of ['89%', '15%', '85', '4.8', '+28.4%', 'Đang tăng trưởng ổn định', 'Vượt chỉ tiêu', 'GMV']) {
      assert.ok(!text.includes(fake), fake);
    }
    assert.ok(!/\|0(\||$)/.test(text), 'no figure is replaced by 0');
  });
});
