import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Compiled to .temp/test-dist/shared/lib/__tests__, so walk back to the repo root.
const css = readFileSync(join(__dirname, '../../../../../src/app/globals.css'), 'utf8');

describe('admin global theme stays light', () => {
  it('declares a light color-scheme on :root', () => {
    assert.match(css, /:root\s*{[^}]*color-scheme:\s*light\s*;/);
  });

  it('keeps dark text as the foreground colour', () => {
    assert.match(css, /--foreground:\s*#0f172a\s*;/);
  });

  it('does not switch colours for a dark OS theme (inputs would turn white on white)', () => {
    assert.doesNotMatch(css, /prefers-color-scheme:\s*dark/);
    const foregrounds = css.match(/--foreground:\s*[^;]+;/g) ?? [];
    assert.equal(foregrounds.length, 1);
  });
});
