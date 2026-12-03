import { describe, it, expect } from 'vitest';
import { findOrphanAccounts } from './orphanAccounts';
import type { GLAccount } from '../../lib/accountingDb';

const acc = (id: number, code: string, parent_id: number | null, over: Partial<GLAccount> = {}): GLAccount =>
  ({ id, code, name: 'n' + code, type: 'asset', parent_id, is_group: false, is_active: true, ...over } as unknown as GLAccount);

describe('findOrphanAccounts', () => {
  const root = acc(1, '1103', null, { is_group: true });
  const accounts = [
    root,
    acc(2, '110301', 1),
    acc(3, '110302', 1, { is_group: true }),
    acc(4, '11030201', 3),
    acc(5, '11030203', 3),
    acc(6, '1104', null, { is_group: true }),
    acc(7, '110401', 6),
    acc(8, '110399', 1, { is_active: false }),
  ];
  it('returns active leaf accounts under the root at any depth without a party', () => {
    const r = findOrphanAccounts(root, accounts, new Set([4]));
    expect(r.map((a) => a.code)).toEqual(['110301', '11030203']);
  });
  it('ignores groups, inactive, other trees and the root itself', () => {
    const r = findOrphanAccounts(root, accounts, new Set());
    expect(r.map((a) => a.code)).not.toContain('110302');
    expect(r.map((a) => a.code)).not.toContain('110399');
    expect(r.map((a) => a.code)).not.toContain('110401');
    expect(r.map((a) => a.code)).not.toContain('1103');
  });
  it('null root gives nothing; everything linked gives nothing', () => {
    expect(findOrphanAccounts(null, accounts, new Set())).toEqual([]);
    expect(findOrphanAccounts(root, accounts, new Set([2, 4, 5]))).toEqual([]);
  });
});
