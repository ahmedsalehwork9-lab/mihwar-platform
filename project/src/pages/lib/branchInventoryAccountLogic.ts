// منطق نقي لاختيار حساب مخزون الفرع (بلا اتصال بقاعدة البيانات).
type Acc = { id: number; type?: string | null; name?: string | null; is_group?: boolean | null };

/** أول حساب مخزون مهيّأ للفرع موجود في الدليل (غير تجميعي). */
export function pickBranchInventoryAccount<A extends { id: number; is_group?: boolean | null }>(accounts: A[], branchIds: number[]): A | undefined {
  for (const id of branchIds) { const a = accounts.find((x) => x.id === id && !x.is_group); if (a) return a; }
  return undefined;
}

/** احتياطي آمن: يصلح فقط حين يوجد حساب مخزون واحد غير تجميعي في الدليل. مع عدة حسابات (فرع لكل حساب) لا نخمّن. */
export function soleInventoryAccount<A extends Acc>(accounts: A[]): A | undefined {
  const c = accounts.filter((a) => a.type === "asset" && !a.is_group && /مخزون|inventory/i.test(String(a.name ?? "")));
  return c.length === 1 ? c[0] : undefined;
}

/** حساب مخزون الفرع: المهيّأ له، وإلا الوحيد في الدليل، وإلا لا شيء (يختاره المستخدم). */
export function branchInventoryAccount<A extends Acc>(accounts: A[], branchIds: number[]): A | undefined {
  return pickBranchInventoryAccount(accounts, branchIds) ?? soleInventoryAccount(accounts);
}

export type InvOwner = { accountId: number; branchId: number };

/** لو الحساب المختار هو مخزون فرع آخر غير الفرع الحالي → رقم الفرع المالك، وإلا null. */
export function foreignInventoryOwner(owners: InvOwner[], accountId: number | "" | null, branchId: number | null): number | null {
  if (accountId === "" || accountId == null || branchId == null) return null;
  const mine = owners.some((o) => o.accountId === accountId && o.branchId === branchId);
  if (mine) return null;
  return owners.find((o) => o.accountId === accountId && o.branchId !== branchId)?.branchId ?? null;
}
