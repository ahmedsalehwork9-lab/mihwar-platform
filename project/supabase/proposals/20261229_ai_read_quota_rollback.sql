-- تراجع رصيد قراءة الفواتير: يحذف الدوال والحارس والعمودين (لا يمسّ أي بيانات أخرى).
drop trigger if exists trg_guard_org_ai_quota on public.organizations;
drop function if exists public.guard_org_ai_quota();
drop function if exists public.ai_read_reserve(bigint);
drop function if exists public.ai_read_refund(bigint);
drop function if exists public.admin_set_ai_read_quota(bigint, integer);
alter table public.organizations drop column if exists ai_read_quota;
alter table public.organizations drop column if exists ai_read_used;
-- قبل التراجع أعِد نشر الدالة invoice-extract السابقة (v4) كي لا تستدعي دوالًا محذوفة.
