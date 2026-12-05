-- =============================================================
-- مقترح (لم يُنفَّذ): ربط حساب الدليل بفرع — عمود اختياري gl_accounts.branch_id.
-- الغرض: ليصبح اقتراح الفرع في القيد اليومي مبنيًا على ربط صريح بدل تخمين الاسم.
-- • إضافة فقط: عمود nullable بلا قيمة افتراضية؛ كل الحسابات الحالية تبقى null (= كل الفروع). لا تعديل لأي قيد أو رصيد.
-- • سلامة: الفرع يجب أن يتبع نفس منشأة الحساب (مشغّل تحقق).
-- • لا تعبئة تلقائية؛ يختار المستخدم الفرع لاحقًا من شاشة دليل الحسابات.
-- =============================================================
alter table public.gl_accounts add column if not exists branch_id bigint references public.shops(id) on delete set null;
create index if not exists gla_org_branch on public.gl_accounts (organization_id, branch_id) where branch_id is not null;

create or replace function public.gl_accounts_branch_check() returns trigger language plpgsql
 set search_path to 'public','pg_temp' as $$
begin
  if new.branch_id is not null and not exists (select 1 from public.shops s where s.id = new.branch_id and s.organization_id = new.organization_id) then
    raise exception 'Branch does not belong to the account organization' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists gla_branch_check on public.gl_accounts;
create trigger gla_branch_check before insert or update of branch_id, organization_id on public.gl_accounts
  for each row execute function public.gl_accounts_branch_check();
