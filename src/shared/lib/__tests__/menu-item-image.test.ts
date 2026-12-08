import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMenuItemImage } from '../menu-item-image';

describe('normalizeMenuItemImage (no fabricated dish photos)', () => {
  it('keeps a real image URL', () => {
    assert.equal(
      normalizeMenuItemImage('https://res.cloudinary.com/x/dish.jpg'),
      'https://res.cloudinary.com/x/dish.jpg',
    );
  });

  it('trims surrounding whitespace', () => {
    assert.equal(
      normalizeMenuItemImage('  https://res.cloudinary.com/x/dish.jpg '),
      'https://res.cloudinary.com/x/dish.jpg',
    );
  });

  for (const [label, value] of [
    ['empty string', ''],
    ['whitespace only', '   '],
    ['undefined', undefined],
    ['null', null],
    ['non-string', 42],
  ] as const) {
    it(`returns "" (no stock photo) when the image is ${label}`, () => {
      const result = normalizeMenuItemImage(value);
      assert.equal(result, '');
      assert.doesNotMatch(result, /unsplash|picsum/);
    });
  }
});
