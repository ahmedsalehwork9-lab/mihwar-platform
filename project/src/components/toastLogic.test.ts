import { describe, it, expect } from 'vitest';
import { detectTone, stripCheckMark, durationFor, normalizeMessage, pushToast, removeToast, MAX_VISIBLE, type ToastItem } from './toastLogic';

describe('detectTone', () => {
  it('success', () => {
    expect(detectTone('✓ تم حفظ التسوية')).toBe('success');
    expect(detectTone('تم تحديث الاسم بنجاح')).toBe('success');
    expect(detectTone('Name updated successfully')).toBe('success');
    expect(detectTone('✓ Invoice saved')).toBe('success');
  });
  it('error', () => {
    expect(detectTone('تعذّر الحفظ: network')).toBe('error');
    expect(detectTone('Save failed: x')).toBe('error');
    expect(detectTone('Could not delete the invoice.')).toBe('error');
    expect(detectTone('حدث خطأ')).toBe('error');
  });
  it('warn: validation and partial success', () => {
    expect(detectTone('أدخل اسم الأصل.')).toBe('warn');
    expect(detectTone('Select a branch.')).toBe('warn');
    expect(detectTone('اسمح بالنوافذ المنبثقة للطباعة')).toBe('warn');
    expect(detectTone('✓ تم حفظ 3 فاتورة · فشل 1')).toBe('warn');
  });
  it('info fallback', () => { expect(detectTone('Allow')).not.toBe('error'); expect(detectTone('hello')).toBe('info'); });
});

describe('durationFor', () => {
  it('errors last longer than success, long text longer than short, capped', () => {
    expect(durationFor('error', 'x')).toBeGreaterThan(durationFor('success', 'x'));
    expect(durationFor('info', 'x'.repeat(300))).toBeGreaterThan(durationFor('info', 'x'));
    expect(durationFor('error', 'x'.repeat(5000))).toBeLessThanOrEqual(16000);
  });
});

describe('normalizeMessage', () => {
  it('handles string, Error, null, objects', () => {
    expect(normalizeMessage('  hi ')).toBe('hi');
    expect(normalizeMessage(new Error(' boom '))).toBe('boom');
    expect(normalizeMessage(null)).toBe('');
    expect(normalizeMessage(undefined)).toBe('');
    expect(normalizeMessage(42)).toBe('42');
  });
});

describe('pushToast / removeToast', () => {
  it('merges identical visible messages with a counter', () => {
    let l: ToastItem[] = [];
    l = pushToast(l, 'a', 'info', 1); l = pushToast(l, 'a', 'info', 2);
    expect(l).toHaveLength(1); expect(l[0].count).toBe(2); expect(l[0].stamp).toBe(2);
  });
  it('keeps same text with different tone separate', () => {
    let l: ToastItem[] = [];
    l = pushToast(l, 'a', 'info', 1); l = pushToast(l, 'a', 'error', 2);
    expect(l).toHaveLength(2);
  });
  it('limits visible items, dropping the oldest', () => {
    let l: ToastItem[] = [];
    for (let i = 0; i < MAX_VISIBLE + 3; i++) l = pushToast(l, 'm' + i, 'info', i);
    expect(l).toHaveLength(MAX_VISIBLE);
    expect(l[0].msg).toBe('m3');
  });
  it('removes by id', () => {
    let l: ToastItem[] = [];
    l = pushToast(l, 'a', 'info', 1); l = pushToast(l, 'b', 'info', 2);
    expect(removeToast(l, l[0].id).map((x) => x.msg)).toEqual(['b']);
  });
});

describe('stripCheckMark', () => {
  it('removes a leading check mark only', () => {
    expect(stripCheckMark('✓ تم الحفظ')).toBe('تم الحفظ');
    expect(stripCheckMark('تم ✓ الحفظ')).toBe('تم ✓ الحفظ');
    expect(stripCheckMark('✓')).toBe('✓');
  });
});
