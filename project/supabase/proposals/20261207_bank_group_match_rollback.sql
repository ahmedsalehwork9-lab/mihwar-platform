-- التراجع عن المطابقة المجمّعة: يفك كل المجموعات ثم يزيل الدوال والجدول والعمود، ويعيد الدالتين القديمتين.
update public.bank_statement_lines set match_group = null, matched_by = null, matched_at = null where match_group is not null;
drop function if exists public.match_bank_group(bigint, bigint[], bigint[]);
drop function if exists public.unmatch_bank_group(bigint, uuid);
drop table if exists public.bank_match_group_gl;
drop index if exists public.bsl_match_group;
alter table public.bank_statement_lines drop column if exists match_group;
-- ثم أعد تنفيذ تعريفي match_bank_line و delete_bank_statement من applied_20261205_bank_reconciliation.sql
