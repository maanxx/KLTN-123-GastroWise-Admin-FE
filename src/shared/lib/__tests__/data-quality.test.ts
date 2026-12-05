import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PREVIEW_FILE_BYTES,
  REVIEW_NOTE_MAX_LENGTH,
  RecordReviewDecision,
  buildAdminRestaurantCountParams,
  buildAdminRestaurantListParams,
  buildEditableStatusPayload,
  buildPreviewPayload,
  buildReviewPayload,
  describeAuditAction,
  describeMatchKey,
  describeReviewActor,
  detectPreviewFormat,
  filterRecordDecisions,
  formatDistanceMeters,
  formatSimilarity,
  getRestaurantReviewBadge,
  isStatusLockedForReview,
  needsAdminReview,
  normalizeReviewQueueResponse,
  validatePreviewFile,
  validateReviewInput,
} from '../data-quality';

function decision(overrides: Partial<RecordReviewDecision>): RecordReviewDecision {
  return {
    recordIndex: 0,
    decision: 'valid',
    plannedAction: 'insert',
    reasons: [],
    fieldIssues: [],
    missingOptionalFields: [],
    duplicateMatches: [],
    ...overrides,
  };
}

describe('Admin restaurant list query (BE #50 visibility contract)', () => {
  it('always asks for status=all so closed/pending restaurants stay visible to admins', () => {
    assert.deepEqual(buildAdminRestaurantListParams(), { page: 1, limit: 100, status: 'all' });
  });

  it('dashboard restaurant counters also ask for status=all', () => {
    assert.deepEqual(buildAdminRestaurantCountParams(), { limit: 1, status: 'all' });
  });
});

describe('Preview file validation & payload', () => {
  it('accepts .json and .jsonl within the 2 MB DTO limit', () => {
    assert.equal(validatePreviewFile({ name: 'batch.json', size: 10 }), null);
    assert.equal(validatePreviewFile({ name: 'BATCH.JSONL', size: MAX_PREVIEW_FILE_BYTES }), null);
  });

  it('rejects unsupported extensions, empty and oversized files', () => {
    assert.match(validatePreviewFile({ name: 'batch.csv', size: 10 }) ?? '', /\.json/);
    assert.match(validatePreviewFile({ name: 'batch.json', size: 0 }) ?? '', /rỗng/);
    assert.match(
      validatePreviewFile({ name: 'batch.json', size: MAX_PREVIEW_FILE_BYTES + 1 }) ?? '',
      /2 MB/,
    );
  });

  it('detects the format from the file extension', () => {
    assert.equal(detectPreviewFormat('a.json'), 'json');
    assert.equal(detectPreviewFormat('a.JSONL'), 'jsonl');
    assert.equal(detectPreviewFormat('a.txt'), 'auto');
  });

  it('builds the validate payload and omits a blank source', () => {
    assert.deepEqual(buildPreviewPayload('[]', 'x.json', '  '), { rawContent: '[]', format: 'json' });
    assert.deepEqual(buildPreviewPayload('{}', 'x.jsonl', ' foody '), {
      rawContent: '{}',
      format: 'jsonl',
      source: 'foody',
    });
  });
});

describe('Record decision filtering & formatting', () => {
  const records = [
    decision({ recordIndex: 0, decision: 'valid' }),
    decision({
      recordIndex: 1,
      decision: 'review_required',
      duplicateMatches: [
        { certainty: 'suspected', scope: 'existing_db', matchedBy: ['similar_name_nearby'] },
      ],
    }),
    decision({ recordIndex: 2, decision: 'rejected' }),
  ];

  it('filters by decision and by presence of duplicate matches', () => {
    assert.equal(filterRecordDecisions(records, 'all').length, 3);
    assert.deepEqual(filterRecordDecisions(records, 'valid').map((r) => r.recordIndex), [0]);
    assert.deepEqual(filterRecordDecisions(records, 'review_required').map((r) => r.recordIndex), [1]);
    assert.deepEqual(filterRecordDecisions(records, 'rejected').map((r) => r.recordIndex), [2]);
    assert.deepEqual(filterRecordDecisions(records, 'duplicates').map((r) => r.recordIndex), [1]);
    assert.deepEqual(filterRecordDecisions(undefined, 'all'), []);
  });

  it('formats distance and similarity without inventing values', () => {
    assert.equal(formatDistanceMeters(42.4), '42 m');
    assert.equal(formatDistanceMeters(1500), '1.50 km');
    assert.equal(formatDistanceMeters(undefined), '—');
    assert.equal(formatDistanceMeters(-1), '—');
    assert.equal(formatSimilarity(0.734), '73%');
    assert.equal(formatSimilarity(1.4), '100%');
    assert.equal(formatSimilarity(undefined), '—');
  });

  it('labels known match keys and passes through unknown ones', () => {
    assert.equal(describeMatchKey('same_phone'), 'Cùng số điện thoại');
    assert.equal(describeMatchKey('future_key'), 'future_key');
  });
});

describe('Review decision input', () => {
  it('requires a note when rejecting', () => {
    assert.match(validateReviewInput('reject', '   ') ?? '', /lý do/);
    assert.equal(validateReviewInput('reject', 'Trùng quán đã có'), null);
    assert.equal(validateReviewInput('approve', ''), null);
  });

  it('enforces the 500-character note limit', () => {
    assert.match(validateReviewInput('approve', 'x'.repeat(REVIEW_NOTE_MAX_LENGTH + 1)) ?? '', /500/);
    assert.equal(validateReviewInput('approve', 'x'.repeat(REVIEW_NOTE_MAX_LENGTH)), null);
  });

  it('trims the note and omits it when blank', () => {
    assert.deepEqual(buildReviewPayload('approve', '  '), { decision: 'approve' });
    assert.deepEqual(buildReviewPayload('reject', ' dữ liệu sai '), {
      decision: 'reject',
      note: 'dữ liệu sai',
    });
  });
});

describe('Review queue & history normalisation', () => {
  it('keeps the BE pagination shape and falls back safely on malformed bodies', () => {
    const ok = normalizeReviewQueueResponse({
      data: [{ _id: 'a' }],
      total: 41,
      page: 2,
      limit: 20,
      totalPages: 3,
    });
    assert.equal(ok.data.length, 1);
    assert.equal(ok.totalPages, 3);
    assert.equal(ok.page, 2);

    const broken = normalizeReviewQueueResponse(null);
    assert.deepEqual(broken, { data: [], total: 0, page: 1, limit: 20, totalPages: 0 });
  });

  it('describes audit actions and actors from populated or raw adminId', () => {
    assert.equal(describeAuditAction('RESTAURANT_REVIEW_APPROVE'), 'Duyệt');
    assert.equal(describeAuditAction('RESTAURANT_REVIEW_REJECT'), 'Từ chối');
    assert.equal(
      describeReviewActor({
        _id: '1',
        action: 'RESTAURANT_REVIEW_APPROVE',
        adminId: { fullName: 'Thiên', role: 'super_admin' },
      }),
      'Thiên (super_admin)',
    );
    assert.equal(
      describeReviewActor({
        _id: '2',
        action: 'RESTAURANT_REVIEW_REJECT',
        adminId: null,
        details: { actorRole: 'admin' },
      }),
      'Không rõ (admin)',
    );
  });
});

describe('Restaurant review badge', () => {
  it('flags manual review first, then pending, then rejected', () => {
    assert.deepEqual(getRestaurantReviewBadge({ requiresManualReview: true, status: 'pending' }), {
      label: 'Cần duyệt',
      variant: 'warning',
    });
    assert.equal(getRestaurantReviewBadge({ status: 'pending' })?.label, 'Chờ duyệt');
    assert.equal(
      getRestaurantReviewBadge({ status: 'closed', reviewStatus: 'rejected' })?.label,
      'Đã từ chối',
    );
    assert.equal(getRestaurantReviewBadge({ status: 'open' }), null);
  });

  it('needsAdminReview mirrors the BE review-queue filter', () => {
    assert.equal(needsAdminReview({ requiresManualReview: true, status: 'open' }), true);
    assert.equal(needsAdminReview({ status: 'pending' }), true);
    assert.equal(needsAdminReview({ status: 'closed', reviewStatus: 'rejected' }), false);
  });
});

describe('Edit form status', () => {
  it('locks the status of a pending restaurant and omits it from the payload', () => {
    const pending = { status: 'pending', requiresManualReview: true };
    assert.equal(isStatusLockedForReview(pending), true);
    assert.deepEqual(buildEditableStatusPayload(pending, 'open'), {});
  });

  it('keeps status editable for other restaurants and for new ones', () => {
    for (const restaurant of [null, undefined, { status: 'open' }, { status: 'closed' }]) {
      assert.equal(isStatusLockedForReview(restaurant), false);
      assert.deepEqual(buildEditableStatusPayload(restaurant, 'closed'), { status: 'closed' });
    }
  });
});
