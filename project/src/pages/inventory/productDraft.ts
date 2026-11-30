// productDraft.ts — مسودة نموذج «إضافة صنف» تُحفظ محليًا تلقائيًا أثناء الكتابة وتُستعاد عند الفتح لاحقًا.
export type ProductDraft<F, A> = { v: 1; savedAt: string; form: F; attrs: A };
export const productDraftKey = (shopId: number | string | null | undefined): string => `mihwar_inv_draft_v1:${shopId ?? 'x'}`;

export function loadProductDraft<F, A>(store: Pick<Storage, 'getItem'>, key: string): ProductDraft<F, A> | null {
  try {
    const raw = store.getItem(key); if (!raw) return null;
    const d = JSON.parse(raw) as ProductDraft<F, A>;
    return d && d.v === 1 && d.form ? d : null;
  } catch { return null; }
}
export function saveProductDraft<F, A>(store: Pick<Storage, 'setItem'>, key: string, form: F, attrs: A): boolean {
  try { store.setItem(key, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), form, attrs } satisfies ProductDraft<F, A>)); return true; } catch { return false; }
}
export function clearProductDraft(store: Pick<Storage, 'removeItem'>, key: string): void { try { store.removeItem(key); } catch { /* ignore */ } }
/** هل في النموذج ما يستحق الحفظ؟ (لا نحفظ نموذجًا فارغًا) */
export function isMeaningful(form: Record<string, string>): boolean {
  return ['product_name', 'product_code', 'brand', 'model', 'price', 'quantity'].some((k) => (form[k] ?? '').trim() !== '');
}

/** الكود التالي: يكمل أعلى رقم من نمط P-0001 الموجود، وإلا يبدأ من P-0001. */
export function nextProductCode(existing: string[]): string {
  let max = 0;
  for (const c of existing) { const m = /^P-(\d+)$/i.exec((c ?? '').trim()); if (m) max = Math.max(max, Number(m[1])); }
  return `P-${String(max + 1).padStart(4, '0')}`;
}
