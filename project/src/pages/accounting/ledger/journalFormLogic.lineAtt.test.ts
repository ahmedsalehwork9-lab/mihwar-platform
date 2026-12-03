import { describe, it, expect } from 'vitest';
import { duplicateLine, moveLine, type JLine } from './journalFormLogic';

type L = JLine & { files?: File[]; atts?: { id: number }[] };
const base = (over: Partial<L> = {}): L => ({ account_id: 5, debit: '100', credit: '', branch_id: '', note: 'x', party_id: null, ...over });

describe('per-line attachments survive line operations correctly', () => {
  it('duplicateLine does not copy attachments or amounts', () => {
    const f = new File(['a'], 'a.pdf', { type: 'application/pdf' });
    const out = duplicateLine([base({ files: [f], atts: [{ id: 1 }] })], 0) as L[];
    expect(out).toHaveLength(2);
    expect(out[1].files).toBeUndefined();
    expect(out[1].atts).toBeUndefined();
    expect(out[1].debit).toBe('');
    expect(out[0].files).toHaveLength(1);       // الأصل يحتفظ بمرفقاته
  });
  it('moveLine moves attachments together with their line', () => {
    const a = base({ note: 'A', atts: [{ id: 1 }] }), b = base({ note: 'B' });
    const out = moveLine([a, b], 0, 1) as L[];
    expect(out[1].note).toBe('A');
    expect(out[1].atts?.[0].id).toBe(1);
  });
});
