import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BULK_APPROVE_PERMISSION,
  MISSING_APPROVE_PERMISSION_MESSAGE,
  bulkResultTone,
  canBulkApprove,
  describeBulkResult,
  executeBulkApproval,
  getPageSelectionState,
  isBulkApprovable,
  pruneSelection,
  runBulkApproval,
  selectableIds,
  toBulkItemRefs,
  togglePageSelection,
  toggleSelection,
} from '../../../modules/data-quality/bulk-approval';
import { ADMIN_PERMISSIONS } from '../permissions';
import type { ReviewQueueItem } from '../data-quality';

function item(id: string, overrides: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  return { _id: id, tenQuan: `Quán ${id}`, status: 'pending', requiresManualReview: true, ...overrides };
}

const PAGE = [item('a'), item('b'), item('c')];
const ids = (set: ReadonlySet<string>) => [...set].sort();

describe('bulk approval: eligibility', () => {
  it('accepts records still awaiting review (pending or flagged)', () => {
    assert.equal(isBulkApprovable(item('x', { status: 'pending', requiresManualReview: false })), true);
    assert.equal(isBulkApprovable(item('x', { status: 'open', requiresManualReview: true })), true);
  });

  it('refuses records that are no longer awaiting review', () => {
    assert.equal(isBulkApprovable(item('x', { status: 'open', requiresManualReview: false })), false);
    assert.equal(
      isBulkApprovable(item('x', { status: 'closed', requiresManualReview: false, reviewStatus: 'rejected' })),
      false,
    );
    assert.equal(isBulkApprovable({ _id: '' } as ReviewQueueItem), false);
  });

  it('lists only approvable ids of the given page', () => {
    const page = [...PAGE, item('d', { status: 'open', requiresManualReview: false })];
    assert.deepEqual(selectableIds(page), ['a', 'b', 'c']);
  });
});

describe('bulk approval: selection', () => {
  it('toggles one row on and off', () => {
    const on = toggleSelection(new Set(), PAGE[0]);
    assert.deepEqual(ids(on), ['a']);
    assert.deepEqual(ids(toggleSelection(on, PAGE[0])), []);
  });

  it('does not select a row that is not awaiting review', () => {
    const done = item('z', { status: 'open', requiresManualReview: false });
    assert.deepEqual(ids(toggleSelection(new Set(), done)), []);
  });

  it('header checkbox selects only the current page, not the whole queue', () => {
    const all = togglePageSelection(new Set(), PAGE);
    assert.deepEqual(ids(all), ['a', 'b', 'c']);
    assert.equal(all.size, PAGE.length);
  });

  it('header checkbox completes a partial selection, then clears a full one', () => {
    const partial = new Set(['a']);
    assert.equal(getPageSelectionState(partial, PAGE), 'some');
    const full = togglePageSelection(partial, PAGE);
    assert.equal(getPageSelectionState(full, PAGE), 'all');
    assert.deepEqual(ids(togglePageSelection(full, PAGE)), []);
  });

  it('reports none/some/all for the header state', () => {
    assert.equal(getPageSelectionState(new Set(), PAGE), 'none');
    assert.equal(getPageSelectionState(new Set(['b']), PAGE), 'some');
    assert.equal(getPageSelectionState(new Set(['a', 'b', 'c']), PAGE), 'all');
    assert.equal(getPageSelectionState(new Set(['a']), []), 'none');
  });

  it('drops ids that left the list or were already processed', () => {
    const selected = new Set(['a', 'b', 'gone']);
    const refreshed = [item('a'), item('b', { status: 'open', requiresManualReview: false })];
    assert.deepEqual(ids(pruneSelection(selected, refreshed)), ['a']);
  });

  it('builds targets in list order with a readable name', () => {
    const page = [item('a'), item('b', { tenQuan: '  ' }), item('c')];
    assert.deepEqual(toBulkItemRefs(new Set(['c', 'b']), page), [
      { id: 'b', name: 'b' },
      { id: 'c', name: 'Quán c' },
    ]);
  });
});

describe('bulk approval: RBAC', () => {
  it('requires data_quality.approve', () => {
    assert.equal(BULK_APPROVE_PERMISSION, 'data_quality.approve');
    assert.ok((ADMIN_PERMISSIONS as readonly string[]).includes(BULK_APPROVE_PERMISSION));
    assert.equal(canBulkApprove((p) => p === 'data_quality.approve'), true);
  });

  it('is denied with only preview or reject', () => {
    assert.equal(canBulkApprove((p) => p === 'data_quality.preview' || p === 'data_quality.reject'), false);
  });

  it('sends nothing without the permission, but still refreshes', async () => {
    const calls: string[] = [];
    let refreshed = 0;
    const result = await executeBulkApproval({
      targets: [{ id: 'a', name: 'A' }],
      canApprove: false,
      approveOne: async (id) => calls.push(id),
      describeError: () => 'x',
      refresh: async () => {
        refreshed += 1;
      },
    });
    assert.deepEqual(calls, []);
    assert.equal(refreshed, 1);
    assert.deepEqual(result.failed, [{ id: 'a', name: 'A', message: MISSING_APPROVE_PERMISSION_MESSAGE }]);
  });
});

describe('bulk approval: execution and partial failure', () => {
  const targets = [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
    { id: 'c', name: 'C' },
  ];

  it('approves every target once, in order, one at a time', async () => {
    const calls: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const result = await runBulkApproval(
      targets,
      async (id) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        calls.push(id);
        inFlight -= 1;
      },
      () => 'x',
    );
    assert.deepEqual(calls, ['a', 'b', 'c']);
    assert.equal(maxInFlight, 1);
    assert.equal(result.succeeded.length, 3);
    assert.equal(result.failed.length, 0);
  });

  it('keeps going after a failure and reports each failure with its message', async () => {
    const calls: string[] = [];
    const progress: Array<[number, number]> = [];
    const result = await runBulkApproval(
      targets,
      async (id) => {
        calls.push(id);
        if (id === 'b') throw { response: { status: 409, data: { message: 'This restaurant is not awaiting review.' } } };
      },
      (err) => (err as { response: { data: { message: string } } }).response.data.message,
      (done, total) => progress.push([done, total]),
    );
    assert.deepEqual(calls, ['a', 'b', 'c']);
    assert.deepEqual(result.succeeded.map((t) => t.id), ['a', 'c']);
    assert.deepEqual(result.failed, [{ id: 'b', name: 'B', message: 'This restaurant is not awaiting review.' }]);
    assert.deepEqual(progress, [
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('refreshes the list after success and after partial failure', async () => {
    let refreshed = 0;
    const result = await executeBulkApproval({
      targets,
      canApprove: true,
      approveOne: async (id) => {
        if (id === 'a') throw new Error('boom');
      },
      describeError: (e) => (e as Error).message,
      refresh: async () => {
        refreshed += 1;
      },
    });
    assert.equal(refreshed, 1);
    assert.equal(result.succeeded.length, 2);
    assert.equal(result.failed[0].message, 'boom');
  });

  it('refreshes even when the error formatter itself throws', async () => {
    let refreshed = 0;
    await assert.rejects(
      executeBulkApproval({
        targets,
        canApprove: true,
        approveOne: async () => {
          throw new Error('boom');
        },
        describeError: () => {
          throw new Error('formatter');
        },
        refresh: async () => {
          refreshed += 1;
        },
      }),
    );
    assert.equal(refreshed, 1);
  });

  it('summarises success, partial and total failure', () => {
    const ok = { total: 2, succeeded: targets.slice(0, 2), failed: [] };
    const partial = { total: 3, succeeded: targets.slice(0, 2), failed: [{ ...targets[2], message: 'x' }] };
    const none = { total: 1, succeeded: [], failed: [{ ...targets[0], message: 'x' }] };
    assert.equal(describeBulkResult(ok), 'Đã duyệt 2/2 quán.');
    assert.equal(describeBulkResult(partial), 'Đã duyệt 2/3 quán, 1 quán thất bại.');
    assert.equal(describeBulkResult(none), 'Không duyệt được quán nào (1/1 thất bại).');
    assert.deepEqual([bulkResultTone(ok), bulkResultTone(partial), bulkResultTone(none)], ['success', 'partial', 'error']);
  });
});
