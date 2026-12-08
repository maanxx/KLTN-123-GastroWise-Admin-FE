/**
 * Image value sent to the API when saving a dish.
 * Returns '' when no real image was provided; never substitutes a stock photo,
 * so placeholder images are not persisted as real dish data.
 */
export function normalizeMenuItemImage(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
