-- =============================================================
-- مقترح (غير مُطبَّق): سجل الفواتير الإلكترونية وسلسلة الهاش — ZATCA المرحلة 2.
-- • جدول جديد einvoice_documents فقط؛ لا يعدّل أي جدول أو قيد قائم ولا القيود المحاسبية.
-- • لكل منشأة+فرع (وحدة الإصدار EGS) سلسلة مستقلة: ICV تصاعدي بلا فجوات، وPIH = هاش المستند السابق.
-- • الكتابة حصريًا عبر Edge Function بصلاحية service_role (بعد التوقيع)؛ لا سياسة إدراج/تعديل/حذف للمستخدمين:
--   المستند الذي اعتُمد أو أُرسل لا يُعدَّل ولا يُحذف (سجل غير قابل للتغيير).
-- • لا مفاتيح ولا شهادات ولا OTP هنا: المفتاح الخاص وCSID يُحفظان في أسرار Edge Functions/Vault وليس في الجدول.
-- • الأعمدة XML/QR للأرشفة (قد تحوي بيانات مالية): تُقرأ فقط ضمن RLS المنشأة.
-- • الحالة: مُطبَّق في 2026-12-10 (migrations: zatca_einvoice_chain + zatca_einvoice_chain_harden_grants).
-- • التراجع: 20261210_zatca_einvoice_chain_rollback.sql. يُنفَّذ يدويًا بعد موافقتك الصريحة.
-- =============================================================
begin;

create table if not exists public.einvoice_documents (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,                                   -- وحدة الإصدار (الفرع)؛ null = مستوى المنشأة
  doc_kind text not null check (doc_kind in ('invoice','credit','debit')),
  source_table text not null check (source_table in ('gl_sales_invoices','gl_sales_returns')),
  source_id bigint not null,
  icv bigint not null check (icv >= 1),               -- عدّاد الفواتير
  uuid uuid not null default gen_random_uuid(),
  pih text not null,                                  -- هاش المستند السابق (Base64)
  invoice_hash text,                                  -- هاش هذا المستند (Base64)
  standard boolean not null,                          -- true = قياسية B2B (Clearance)، false = مبسطة B2C (Reporting)
  issue_date date not null,
  issue_time time not null,
  xml text,                                           -- UBL الموقّع
  qr text,                                            -- Base64 TLV للمرحلة 2
  status text not null default 'pending' check (status in ('pending','signed','reported','cleared','rejected','failed')),
  zatca_response jsonb,                               -- ملخص رد الهيئة (أخطاء/تحذيرات)
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ICV فريد لكل سلسلة؛ والمستند المصدر له إصدار فعّال واحد
create unique index if not exists einv_chain_uq on public.einvoice_documents (organization_id, coalesce(branch_id, 0), icv);
create unique index if not exists einv_source_uq on public.einvoice_documents (source_table, source_id) where status <> 'failed';
create unique index if not exists einv_uuid_uq on public.einvoice_documents (uuid);
create index if not exists einv_org_status on public.einvoice_documents (organization_id, status, created_at desc);

alter table public.einvoice_documents enable row level security;
drop policy if exists einv_select on public.einvoice_documents;
create policy einv_select on public.einvoice_documents for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسات إدراج/تعديل/حذف: الكتابة عبر service_role فقط (يتجاوز RLS) من Edge Function.
-- ملاحظة: منح Supabase الافتراضي يعطي anon/authenticated صلاحية TRUNCATE (تتجاوز RLS) فنسحب كل شيء ثم نعيد SELECT فقط للمصادقين.
revoke all on public.einvoice_documents from anon;
revoke all on public.einvoice_documents from authenticated;
grant select on public.einvoice_documents to authenticated;

-- حجز الرقم التالي في السلسلة وPIH السابق ذريًا (يُستدعى من Edge Function فقط)
create or replace function public.einvoice_next_in_chain(p_org bigint, p_branch bigint)
returns table (next_icv bigint, prev_hash text)
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('einvoice_chain:' || p_org || ':' || coalesce(p_branch, 0), 0));
  return query
    select coalesce(max(d.icv), 0) + 1,
           (select d2.invoice_hash from public.einvoice_documents d2
             where d2.organization_id = p_org and coalesce(d2.branch_id, 0) = coalesce(p_branch, 0) and d2.invoice_hash is not null
             order by d2.icv desc limit 1)
      from public.einvoice_documents d where d.organization_id = p_org and coalesce(d.branch_id, 0) = coalesce(p_branch, 0);
end $$;
revoke all on function public.einvoice_next_in_chain(bigint, bigint) from public, anon, authenticated;
grant execute on function public.einvoice_next_in_chain(bigint, bigint) to service_role;

commit;

-- ملاحظات تنفيذ لاحقة (ليست جزءًا من هذا الملف):
--  • الفاتورة الأولى في السلسلة: prev_hash = null → تستعمل Edge Function قيمة PIH الابتدائية (Base64 لـ SHA-256 للنص "0").
--  • الحجز (next_icv) والإدراج يجب أن يتما في معاملة واحدة من Edge Function لتفادي فجوات ICV عند الفشل.
--  • تحقق بعد التنفيذ (قراءة فقط): select polname from pg_policy where polrelid='public.einvoice_documents'::regclass;
