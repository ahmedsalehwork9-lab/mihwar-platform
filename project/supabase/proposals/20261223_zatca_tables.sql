-- =============================================================
-- 20261223_zatca_tables.sql — جداول الفوترة الإلكترونية (هيئة الزكاة، المرحلة الثانية). مقترح فقط.
-- يضيف: zatca_units (وحدة إصدار لكل فرع)، zatca_documents (المستندات الموقّعة)، ودوال خادمية للحجز والنتيجة وخزنة الأسرار.
-- لا يغيّر أي جدول أو بيانات قائمة، ولا يمس الفواتير. الكتابة كلها عبر دوال خادمية تُنفَّذ بدور service_role من Edge Function.
-- الأسرار (المفتاح الخاص وسرّ الـAPI) تُخزَّن في Vault، ولا تُقرأ من الواجهة إطلاقًا.
-- التراجع: 20261223_zatca_tables_rollback.sql — لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
-- =============================================================

create table if not exists public.zatca_units (
  id                    bigserial primary key,
  organization_id       bigint  not null,
  branch_id             bigint  not null,
  environment           text    not null check (environment in ('sandbox','simulation','production')),
  status                text    not null default 'draft' check (status in ('draft','compliance','active','revoked')),
  egs_serial            text    not null,
  common_name           text    not null,
  compliance_request_id text,
  cert_b64              text,                         -- نص الشهادة (عام، ليس سرًّا)
  key_secret_id         uuid,                         -- معرّف سرّ المفتاح الخاص في Vault
  api_secret_id         uuid,                         -- معرّف سرّ الـAPI (secret) في Vault
  icv_last              bigint  not null default 0 check (icv_last >= 0),
  pih_last              text    not null default 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',
  created_at            timestamptz not null default now(),
  activated_at          timestamptz
);
create unique index if not exists zatca_units_branch_env_uq on public.zatca_units(branch_id, environment) where status <> 'revoked';
create index if not exists zatca_units_org_idx on public.zatca_units(organization_id);

create table if not exists public.zatca_documents (
  id              bigserial primary key,
  organization_id bigint  not null,
  branch_id       bigint  not null,
  unit_id         bigint  not null references public.zatca_units(id),
  doc_type        text    not null check (doc_type in ('invoice','credit','debit')),
  source_table    text    not null,
  source_id       bigint  not null,
  icv             bigint  not null,
  uuid            uuid    not null,
  pih             text    not null,
  invoice_hash    text    not null,
  xml             text    not null,
  qr              text    not null,
  status          text    not null default 'signed' check (status in ('signed','reported','cleared','rejected','error')),
  response        jsonb,
  attempts        int     not null default 0,
  next_attempt_at timestamptz,
  reported_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (unit_id, icv),
  unique (source_table, source_id)
);
create index if not exists zatca_documents_queue_idx on public.zatca_documents(next_attempt_at) where status in ('signed','error');
create index if not exists zatca_documents_org_idx on public.zatca_documents(organization_id, created_at desc);

-- المستند الموقّع لا يُعدَّل ولا يُحذف؛ يتغير فقط (الحالة والرد والمحاولات).
create or replace function public.trg_zatca_doc_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'ZATCA_IMMUTABLE: signed documents cannot be deleted' using errcode = '42501'; end if;
  if (new.unit_id, new.doc_type, new.source_table, new.source_id, new.icv, new.uuid, new.pih, new.invoice_hash, new.xml, new.qr, new.organization_id, new.branch_id)
     is distinct from
     (old.unit_id, old.doc_type, old.source_table, old.source_id, old.icv, old.uuid, old.pih, old.invoice_hash, old.xml, old.qr, old.organization_id, old.branch_id) then
    raise exception 'ZATCA_IMMUTABLE: signed document content cannot change' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_zatca_doc_immutable on public.zatca_documents;
create trigger trg_zatca_doc_immutable before update or delete on public.zatca_documents for each row execute function public.trg_zatca_doc_immutable();

-- ---------- الأمان: RLS قراءة فقط لأعضاء المنشأة ----------
alter table public.zatca_units     enable row level security;
alter table public.zatca_documents enable row level security;

revoke all on public.zatca_units, public.zatca_documents from anon, authenticated;
grant all on public.zatca_units, public.zatca_documents to service_role;
grant usage, select on sequence public.zatca_units_id_seq, public.zatca_documents_id_seq to service_role;
-- أعمدة الوحدة المسموح قراءتها (بدون معرّفات الأسرار)
grant select (id, organization_id, branch_id, environment, status, egs_serial, common_name, compliance_request_id, cert_b64, icv_last, pih_last, created_at, activated_at)
  on public.zatca_units to authenticated;
grant select on public.zatca_documents to authenticated;

create policy zatca_units_read on public.zatca_units for select to authenticated using (
  exists (select 1 from public.organizations o where o.id = zatca_units.organization_id and o.owner_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = zatca_units.organization_id and m.user_id = auth.uid())
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin)
);
create policy zatca_documents_read on public.zatca_documents for select to authenticated using (
  exists (select 1 from public.organizations o where o.id = zatca_documents.organization_id and o.owner_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = zatca_documents.organization_id and m.user_id = auth.uid())
  or exists (select 1 from public.user_branches ub where ub.user_id = auth.uid() and ub.branch_id = zatca_documents.branch_id)
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin)
);

-- ---------- دوال خادمية (service_role فقط) ----------
create or replace function public.zatca_vault_put(p_name text, p_secret text) returns uuid
language sql security definer set search_path = public, vault as $$ select vault.create_secret(p_secret, p_name) $$;

create or replace function public.zatca_vault_get(p_id uuid) returns text
language sql security definer set search_path = public, vault as $$ select decrypted_secret from vault.decrypted_secrets where id = p_id $$;

-- تثبيت مستند موقّع: مقارنة وتبديل ذريّان على عدّاد الوحدة. عند التعارض (وحدة أخرى سبقتنا) يُعاد الطلب بالتوقيع من جديد.
create or replace function public.zatca_commit(p_unit bigint, p_expected_icv bigint, p_doc jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare u public.zatca_units; v_id bigint;
begin
  select * into u from public.zatca_units where id = p_unit for update;
  if not found then raise exception 'ZATCA_UNIT_NOT_FOUND' using errcode = 'P0002'; end if;
  if u.status <> 'active' then raise exception 'ZATCA_UNIT_NOT_ACTIVE' using errcode = '55000'; end if;
  if u.icv_last <> p_expected_icv or u.pih_last <> coalesce(p_doc->>'pih','') then
    raise exception 'ZATCA_ICV_CONFLICT' using errcode = '40001';
  end if;
  insert into public.zatca_documents(organization_id, branch_id, unit_id, doc_type, source_table, source_id, icv, uuid, pih, invoice_hash, xml, qr)
  values (u.organization_id, u.branch_id, u.id, p_doc->>'doc_type', p_doc->>'source_table', (p_doc->>'source_id')::bigint,
          p_expected_icv + 1, (p_doc->>'uuid')::uuid, p_doc->>'pih', p_doc->>'invoice_hash', p_doc->>'xml', p_doc->>'qr')
  returning id into v_id;
  update public.zatca_units set icv_last = p_expected_icv + 1, pih_last = p_doc->>'invoice_hash' where id = u.id;
  return v_id;
end $$;

-- تسجيل نتيجة الإبلاغ/التخليص. عند الفشل المؤقت يُحدَّد موعد المحاولة التالية.
create or replace function public.zatca_mark_result(p_doc bigint, p_status text, p_response jsonb, p_retry_minutes int default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('reported','cleared','rejected','error') then raise exception 'ZATCA_BAD_STATUS' using errcode = '22023'; end if;
  update public.zatca_documents set
    status = p_status, response = p_response, attempts = attempts + 1,
    reported_at = case when p_status in ('reported','cleared') then now() else reported_at end,
    next_attempt_at = case when p_status = 'error' then now() + make_interval(mins => coalesce(p_retry_minutes, 15)) else null end
  where id = p_doc;
  if not found then raise exception 'ZATCA_DOC_NOT_FOUND' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.zatca_vault_put(text, text), public.zatca_vault_get(uuid),
  public.zatca_commit(bigint, bigint, jsonb), public.zatca_mark_result(bigint, text, jsonb, int) from public, anon, authenticated;
grant execute on function public.zatca_vault_put(text, text), public.zatca_vault_get(uuid),
  public.zatca_commit(bigint, bigint, jsonb), public.zatca_mark_result(bigint, text, jsonb, int) to service_role;
