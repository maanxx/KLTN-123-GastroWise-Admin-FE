import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PermissionManagerDialog,
  type PermissionDialogProps,
} from '../../../modules/users/PermissionManagerDialog';
import { ADMIN_PERMISSIONS } from '../permissions';

const CATALOG: string[] = [...ADMIN_PERMISSIONS];

interface Calls {
  toggle: Array<[string, boolean]>;
  toggleGroup: Array<[string, boolean]>;
  save: number;
  retry: number;
  close: number;
}

function setup(overrides: Partial<PermissionDialogProps> = {}) {
  const calls: Calls = { toggle: [], toggleGroup: [], save: 0, retry: 0, close: 0 };
  const props: PermissionDialogProps = {
    targetName: 'Admin Một',
    targetEmail: 'admin1@example.test',
    status: 'ready',
    catalog: CATALOG,
    initial: [],
    selected: [],
    onToggle: (p, e) => calls.toggle.push([p, e]),
    onToggleGroup: (m, e) => calls.toggleGroup.push([m, e]),
    onSave: () => {
      calls.save += 1;
    },
    onRetry: () => {
      calls.retry += 1;
    },
    onClose: () => {
      calls.close += 1;
    },
    ...overrides,
  };
  return { props, calls };
}

/* ---- minimal element-tree helpers (the dialog is a pure, hook-free component) ---- */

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

function findAll(tree: React.ReactNode, match: (el: AnyElement) => boolean): AnyElement[] {
  const found: AnyElement[] = [];
  walk(tree, (el) => {
    if (match(el)) found.push(el);
  });
  return found;
}

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) return textOf((node as AnyElement).props.children);
  return '';
}

function tree(props: PermissionDialogProps): React.ReactNode {
  return PermissionManagerDialog(props);
}

function button(t: React.ReactNode, label: string): AnyElement {
  const matches = findAll(
    t,
    (el) => el.type === 'button' && (textOf(el).trim() === label || el.props['aria-label'] === label),
  );
  assert.equal(matches.length, 1, `exactly one "${label}" button`);
  return matches[0];
}

function buttons(t: React.ReactNode, label: string): AnyElement[] {
  return findAll(t, (el) => el.type === 'button' && textOf(el).trim() === label);
}

function checkbox(t: React.ReactNode, name: string): AnyElement {
  const matches = findAll(t, (el) => el.type === 'input' && el.props.name === name);
  assert.equal(matches.length, 1, `exactly one checkbox ${name}`);
  return matches[0];
}

function click(el: AnyElement): void {
  (el.props.onClick as () => void)();
}

function change(el: AnyElement, checked: boolean): void {
  (el.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked } });
}

/* ---- render ---- */

describe('PermissionManagerDialog render', () => {
  it('renders an accessible dialog with one checkbox per catalog permission', () => {
    const { props } = setup({ selected: ['menu.read', 'users.read'], initial: ['menu.read', 'users.read'] });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-modal="true"/);
    assert.match(html, /aria-labelledby="permission-dialog-title"/);
    assert.match(html, /data-status="ready"/);
    assert.match(html, /Admin Một · admin1@example\.test · 2\/22 quyền/);
    assert.equal((html.match(/type="checkbox"/g) ?? []).length, CATALOG.length);
    for (const p of CATALOG) {
      assert.ok(html.includes(`name="${p}"`), p);
    }
  });

  it('ticks exactly the selected permissions', () => {
    const { props } = setup({ selected: ['menu.read'], initial: ['menu.read'] });
    const t = tree(props);
    for (const p of CATALOG) {
      assert.equal(checkbox(t, p).props.checked, p === 'menu.read', p);
    }
  });

  it('shows one fieldset per module with its count', () => {
    const { props } = setup({ selected: ['menu.read', 'menu.update'], initial: [] });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.equal((html.match(/<fieldset/g) ?? []).length, 9);
    assert.match(html, /data-module="menu"/);
    assert.match(html, /Thực đơn <span[^>]*>\(2\/4\)<\/span>/);
  });

  it('loading: shows a spinner text, no checkbox and no save button', () => {
    const { props } = setup({ status: 'loading', catalog: [] });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.match(html, /Đang tải danh mục quyền/);
    assert.doesNotMatch(html, /type="checkbox"/);
    assert.doesNotMatch(html, /Lưu quyền/);
  });

  it('forbidden (403): explains that only Super Admin manages permissions and hides the editor', () => {
    const { props } = setup({ status: 'forbidden', errorMessage: 'Forbidden resource' });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.match(html, /role="alert"/);
    assert.match(html, /chỉ Super Admin được quản lý quyền\. Forbidden resource/);
    assert.doesNotMatch(html, /type="checkbox"/);
    assert.doesNotMatch(html, /Lưu quyền/);
  });

  it('load error (no catalog): shows the error and a retry, but no editor', () => {
    const { props } = setup({ status: 'error', catalog: [], errorMessage: 'Network Error' });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.match(html, /Network Error/);
    assert.match(html, /Thử lại/);
    assert.doesNotMatch(html, /type="checkbox"/);
  });

  it('save error (catalog loaded): keeps the ticked boxes so the user can retry', () => {
    const { props } = setup({
      status: 'error',
      initial: [],
      selected: ['menu.read'],
      errorMessage: 'Không thể lưu quyền.',
    });
    const t = tree(props);
    assert.equal(checkbox(t, 'menu.read').props.checked, true);
    assert.equal(checkbox(t, 'menu.read').props.disabled, false);
    assert.equal(button(t, 'Lưu quyền').props.disabled, false);
  });

  it('saving: every control is disabled and the button says so', () => {
    const { props } = setup({ status: 'saving', initial: [], selected: ['menu.read'] });
    const t = tree(props);
    for (const p of CATALOG) {
      assert.equal(checkbox(t, p).props.disabled, true, p);
    }
    for (const b of [...buttons(t, 'Chọn cả nhóm'), ...buttons(t, 'Bỏ chọn nhóm')]) {
      assert.equal(b.props.disabled, true);
    }
    assert.equal(button(t, 'Đang lưu...').props.disabled, true);
  });

  it('shows the success message only when ready', () => {
    const ready = setup({ successMessage: 'Đã lưu 1 quyền.' });
    assert.match(renderToStaticMarkup(<PermissionManagerDialog {...ready.props} />), /role="status"[^>]*>.*Đã lưu 1 quyền\./);
    const saving = setup({ status: 'saving', successMessage: 'Đã lưu 1 quyền.' });
    assert.doesNotMatch(renderToStaticMarkup(<PermissionManagerDialog {...saving.props} />), /Đã lưu 1 quyền\./);
  });

  it('shows the catalog mismatch warning next to the editor', () => {
    const { props } = setup({ catalogWarning: 'Danh mục quyền của máy chủ khác bản của Portal' });
    assert.match(renderToStaticMarkup(<PermissionManagerDialog {...props} />), /Danh mục quyền của máy chủ khác bản của Portal/);
  });

  it('shows the added / removed diff and page-access warnings', () => {
    const { props } = setup({ initial: ['users.read'], selected: ['menu.update'] });
    const html = renderToStaticMarkup(<PermissionManagerDialog {...props} />);
    assert.match(html, /data-testid="permission-diff"/);
    assert.match(html, /\+ menu\.update/);
    assert.match(html, /− users\.read/);
    assert.match(html, /menu\.update: thiếu menu\.read/);
  });

  it('shows no diff and disables save when nothing changed', () => {
    const { props } = setup({ initial: ['menu.read'], selected: ['menu.read'] });
    const t = tree(props);
    assert.equal(findAll(t, (el) => el.props['data-testid'] === 'permission-diff').length, 0);
    assert.equal(button(t, 'Lưu quyền').props.disabled, true);
  });

  it('enables save to revoke everything (selection emptied)', () => {
    const { props } = setup({ initial: ['menu.read'], selected: [] });
    const t = tree(props);
    assert.equal(button(t, 'Lưu quyền').props.disabled, false);
    assert.match(renderToStaticMarkup(<PermissionManagerDialog {...props} />), /− menu\.read/);
  });
});

/* ---- interaction ---- */

describe('PermissionManagerDialog interaction', () => {
  it('ticking and unticking a checkbox reports the permission and its new state', () => {
    const { props, calls } = setup({ initial: ['menu.read'], selected: ['menu.read'] });
    const t = tree(props);
    change(checkbox(t, 'users.read'), true);
    change(checkbox(t, 'menu.read'), false);
    assert.deepEqual(calls.toggle, [
      ['users.read', true],
      ['menu.read', false],
    ]);
  });

  it('group button selects a partly selected module and clears a fully selected one', () => {
    const { props, calls } = setup({
      selected: ['menu.read', 'menu.create', 'menu.update', 'menu.delete', 'users.read'],
    });
    const t = tree(props);
    const fieldsets = findAll(t, (el) => el.type === 'fieldset');
    const menu = fieldsets.find((f) => f.props['data-module'] === 'menu')!;
    const users = fieldsets.find((f) => f.props['data-module'] === 'users')!;
    click(button(menu, 'Bỏ chọn nhóm'));
    click(button(users, 'Chọn cả nhóm'));
    assert.deepEqual(calls.toggleGroup, [
      ['menu', false],
      ['users', true],
    ]);
  });

  it('save, close (header and footer) and retry call their handlers', () => {
    const { props, calls } = setup({ initial: [], selected: ['menu.read'] });
    const t = tree(props);
    click(button(t, 'Lưu quyền'));
    const footerClose = findAll(t, (el) => el.type === 'button' && textOf(el).trim() === 'Đóng');
    assert.equal(footerClose.length, 1);
    const headerClose = findAll(t, (el) => el.type === 'button' && el.props['aria-label'] === 'Đóng');
    assert.equal(headerClose.length, 1);
    click(footerClose[0]);
    click(headerClose[0]);
    assert.equal(calls.save, 1);
    assert.equal(calls.close, 2);

    const failed = setup({ status: 'error', catalog: [] });
    click(button(tree(failed.props), 'Thử lại'));
    assert.equal(failed.calls.retry, 1);
    assert.equal(failed.calls.save, 0);
  });

  it('the dialog itself never changes the selection: it only reports clicks', () => {
    const selected = ['menu.read'];
    const { props } = setup({ initial: [], selected });
    const t = tree(props);
    change(checkbox(t, 'users.manage'), true);
    click(button(t, 'Lưu quyền'));
    assert.deepEqual(selected, ['menu.read']);
  });
});
