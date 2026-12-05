-- تراجع عن مقترح ربط الحساب بالفرع (يحذف العمود الجديد فقط؛ لا يمس أي بيانات محاسبية أخرى)
drop trigger if exists gla_branch_check on public.gl_accounts;
drop function if exists public.gl_accounts_branch_check();
drop index if exists public.gla_org_branch;
alter table public.gl_accounts drop column if exists branch_id;
