import type { GLParty } from "./accountingDb";

/** الطرف يحتاج ربطًا تلقائيًا؟ (لا حساب له ولا لمركزه) */
export function needsAutoAccount(p: GLParty | null | undefined, all: GLParty[]): boolean {
  if (!p) return false;
  if (p.account_id) return false;
  if (p.parent_id) return !(all.find((x) => x.id === p.parent_id)?.account_id);
  return true;
}
