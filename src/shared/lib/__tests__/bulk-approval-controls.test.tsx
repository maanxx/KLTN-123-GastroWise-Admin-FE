import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BulkApproveDialog,
  BulkResultNotice,
  BulkSelectionBar,
  RowCheckbox,
  SelectAllCheckbox,
} from '../../../modules/data-quality/BulkApprovalControls';
import { BULK_FAILURE_PREVIEW_LIMIT } from '../../../modules/data-quality/bulk-approval';

type AnyElement = React.ReactElement<Record<string, unknown> & { children?: React.ReactNode }>;

function walk(node: React.ReactNode, visit: (el: AnyElement) => void): void {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (!React.isValidElement(node)) return;
  const el = node as AnyElement;
  visit(el);
  walk(el.props.children, visit);
}

function byTestId(tree: React.ReactNode, id: string): AnyElement {
  const found: AnyElement[] = [];
  walk(tree, (el) => {
    if (el.props['data-testid'] === id) found.push(el);
  });
  assert.equal(found.length, 1, `exactly one [data-testid=${id}]`);
  return found[0];
}

function click(el: AnyElement): void {
  (el.props.onClick as () => void)();
}

const countOf = (html: string, needle: string) => html.split(needle).length - 1;

describe('BulkSelectionBar', () => {
  it('is hidden when nothing is selected', () => {
    assert.equal(BulkSelectionBar({ count: 0, onApprove: () => {}, onClear: () => {} }), null);
  });

  it('shows the count and both actions', () => {
    const html = renderToStaticMarkup(<BulkSelectionBar count={3} onApprove={() => {}} onClear={() => {}} />);
    assert.match(html, /Đã chọn 3 quán/);
    assert.match(html, /Duyệt đã chọn/);
    assert.match(html, /Bỏ chọn/);
  });

  it('wires approve and clear', () => {
    const calls: string[] = [];
    const tree = BulkSelectionBar({ count: 2, onApprove: () => calls.push('approve'), onClear: () => calls.push('clear') });
    click(byTestId(tree, 'bulk-approve'));
    click(byTestId(tree, 'bulk-clear'));
    assert.deepEqual(calls, ['approve', 'clear']);
  });

  it('disables actions while busy', () => {
    const tree = BulkSelectionBar({ count: 2, disabled: true, onApprove: () => {}, onClear: () => {} });
    assert.equal(byTestId(tree, 'bulk-approve').props.disabled, true);
    assert.equal(byTestId(tree, 'bulk-clear').props.disabled, true);
  });
});

describe('selection checkboxes', () => {
  it('header checkbox reflects none / some / all', () => {
    const none = SelectAllCheckbox({ state: 'none', onToggle: () => {} }) as AnyElement;
    const some = SelectAllCheckbox({ state: 'some', onToggle: () => {} }) as AnyElement;
    const all = SelectAllCheckbox({ state: 'all', onToggle: () => {} }) as AnyElement;
    assert.equal(none.props.checked, false);
    assert.equal(some.props.checked, false);
    assert.equal(some.props['aria-checked'], 'mixed');
    assert.equal(all.props.checked, true);
    assert.match(String(all.props['aria-label']), /trên trang này/);
  });

  it('header checkbox sets the DOM indeterminate flag only for a partial page', () => {
    for (const [state, expected] of [['some', true], ['all', false], ['none', false]] as const) {
      const el = SelectAllCheckbox({ state, onToggle: () => {} }) as AnyElement;
      const fake = { indeterminate: !expected };
      (el.props as unknown as { ref: (node: unknown) => void }).ref(fake);
      assert.equal(fake.indeterminate, expected, state);
    }
  });

  it('row checkbox names the restaurant and calls onToggle', () => {
    let toggled = 0;
    const el = RowCheckbox({ name: 'Phở A', checked: true, onToggle: () => (toggled += 1) }) as AnyElement;
    assert.equal(el.props['aria-label'], 'Chọn quán Phở A');
    assert.equal(el.props.checked, true);
    (el.props.onChange as () => void)();
    assert.equal(toggled, 1);
  });
});

describe('BulkApproveDialog', () => {
  const targets = [
    { id: 'a', name: 'Phở A' },
    { id: 'b', name: 'Bún B' },
  ];

  it('states how many restaurants will be approved and lists them', () => {
    const html = renderToStaticMarkup(
      <BulkApproveDialog targets={targets} isSubmitting={false} progress={null} onConfirm={() => {}} onCancel={() => {}} />,
    );
    assert.match(html, /Duyệt 2 quán đã chọn\?/);
    assert.match(html, /Xác nhận duyệt 2 quán/);
    assert.equal(countOf(html, 'data-testid="bulk-approve-target"'), 2);
    assert.match(html, /Phở A/);
    assert.match(html, /role="dialog"/);
  });

  it('calls onConfirm from the confirm button', () => {
    const calls: string[] = [];
    const tree = BulkApproveDialog({
      targets,
      isSubmitting: false,
      progress: null,
      onConfirm: () => calls.push('confirm'),
      onCancel: () => calls.push('cancel'),
    });
    click(byTestId(tree, 'bulk-approve-confirm'));
    assert.deepEqual(calls, ['confirm']);
  });

  it('blocks a second submit and shows progress while running', () => {
    const tree = BulkApproveDialog({ targets, isSubmitting: true, progress: { done: 1, total: 2 }, onConfirm: () => {}, onCancel: () => {} });
    assert.equal(byTestId(tree, 'bulk-approve-confirm').props.disabled, true);
    const html = renderToStaticMarkup(tree as React.ReactElement);
    assert.match(html, /Đang duyệt 1\/2/);
  });

  it('cannot confirm an empty selection', () => {
    const tree = BulkApproveDialog({ targets: [], isSubmitting: false, progress: null, onConfirm: () => {}, onCancel: () => {} });
    assert.equal(byTestId(tree, 'bulk-approve-confirm').props.disabled, true);
  });
});

describe('BulkResultNotice', () => {
  it('reports full success as a status', () => {
    const html = renderToStaticMarkup(
      <BulkResultNotice result={{ total: 2, succeeded: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], failed: [] }} onClose={() => {}} />,
    );
    assert.match(html, /Đã duyệt 2\/2 quán\./);
    assert.match(html, /role="status"/);
    assert.match(html, /data-tone="success"/);
    assert.equal(countOf(html, 'bulk-result-failure'), 0);
  });

  it('reports partial failure with each failed restaurant and its reason', () => {
    const html = renderToStaticMarkup(
      <BulkResultNotice
        result={{
          total: 3,
          succeeded: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
          failed: [{ id: 'c', name: 'Quán C', message: 'This restaurant is not awaiting review.' }],
        }}
        onClose={() => {}}
      />,
    );
    assert.match(html, /Đã duyệt 2\/3 quán, 1 quán thất bại\./);
    assert.match(html, /role="alert"/);
    assert.match(html, /data-tone="partial"/);
    assert.match(html, /Quán C/);
    assert.match(html, /not awaiting review/);
  });

  it('caps the failure list and counts the rest', () => {
    const failed = Array.from({ length: BULK_FAILURE_PREVIEW_LIMIT + 2 }, (_, i) => ({ id: `f${i}`, name: `F${i}`, message: 'lỗi' }));
    const html = renderToStaticMarkup(
      <BulkResultNotice result={{ total: failed.length, succeeded: [], failed }} onClose={() => {}} />,
    );
    assert.equal(countOf(html, 'data-testid="bulk-result-failure"'), BULK_FAILURE_PREVIEW_LIMIT);
    assert.match(html, /và 2 quán khác/);
    assert.match(html, /data-tone="error"/);
  });
});
