import { describe, it, expect } from 'vitest';
import { sellingFromMargin, marginFromSelling, profitInfo, sourceOf } from './productPricing';

describe('productPricing', () => {
  it('selling from margin', () => { expect(sellingFromMargin('5', '60')).toBe(8); expect(sellingFromMargin('', '60')).toBeNull(); expect(sellingFromMargin('5', '-1')).toBeNull(); });
  it('margin from selling', () => { expect(marginFromSelling('5', '8')).toBe(60); expect(marginFromSelling('0', '8')).toBeNull(); expect(marginFromSelling('8', '5')).toBe(-37.5); });
  it('profit info prefers explicit selling', () => {
    expect(profitInfo('5', '8', '')).toEqual({ selling: 8, profit: 3, marginPct: 60 });
    expect(profitInfo('5', '', '60')).toEqual({ selling: 8, profit: 3, marginPct: 60 });
    expect(profitInfo('5', '', '')).toBeNull();
    expect(profitInfo('', '8', '')).toBeNull();
  });
  it('source of', () => { expect(sourceOf('8', '')).toBe('selling'); expect(sourceOf('', '60')).toBe('margin'); expect(sourceOf('', '')).toBeNull(); });
});

import { nextProductCode, isMeaningful, loadProductDraft, saveProductDraft, clearProductDraft } from './productDraft';
describe('productDraft', () => {
  it('next code', () => { expect(nextProductCode([])).toBe('P-0001'); expect(nextProductCode(['P-0018', 'x', 'p-0021'])).toBe('P-0022'); });
  it('meaningful', () => { expect(isMeaningful({ product_name: '', product_code: ' ' })).toBe(false); expect(isMeaningful({ product_name: 'a' })).toBe(true); });
  it('save/load/clear', () => {
    const m = new Map<string, string>(); const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
    expect(saveProductDraft(st, 'k', { a: 1 }, [])).toBe(true);
    expect(loadProductDraft<{ a: number }, never[]>(st, 'k')?.form.a).toBe(1);
    clearProductDraft(st, 'k'); expect(loadProductDraft(st, 'k')).toBeNull();
    m.set('k', '{bad'); expect(loadProductDraft(st, 'k')).toBeNull();
  });
});
