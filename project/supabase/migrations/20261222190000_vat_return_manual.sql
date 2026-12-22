-- =============================================================
-- حفظ الخانات اليدوية لإقرار ضريبة القيمة المضافة على الخادم بدل localStorage.
--  * جدول gl_vat_return_manual: صف لكل (منشأة، من، إلى). القراءة لأعضاء المنشأة؛ لا كتابة مباشرة (إلا عبر الدالة).
--  * gl_vat_manual_save: صلاحية accounting/edit، ترفض فترة تتقاطع مع الإقفال، تتحقق من المفاتيح والأرقام،
--    وتسجّل في gl_journal_audit (action = vat_manual_save) فقط عند وجود تغيير فعلي.
-- بلا أثر على أي بيانات قائمة (جدول جديد فقط).
-- =============================================================

create table if not exists public.gl_vat_return_manual (
  organization_id bigint not null,
  period_from date not null,
  period_to date not null,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (organization_id, period_from, period_to),
  check (period_to >= period_from),
  check (jsonb_typeof(data) = 'object')
);

alter table public.gl_vat_return_manual enable row level security;
drop policy if exists gl_vat_manual_sel on public.gl_vat_return_manual;
create policy gl_vat_manual_sel on public.gl_vat_return_manual for select to authenticated
  using (organization_id in (select public.my_organizations()));
revoke all on public.gl_vat_return_manual from anon, authenticated;
grant select on public.gl_vat_return_manual to authenticated;

create or replace function public.gl_vat_manual_save(p_org bigint, p_from date, p_to date, p_data jsonb, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  allowed constant text[] := array['b2Amount','b2Vat','b3Amount','b4Amount','b5Amount','b8Amount','b8Vat','b9Amount','b9Vat','b10Amount','b11Amount','corrections'];
  k text; v jsonb; lk date; cur jsonb; clean jsonb := '{}'::jsonb;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('accounting', 'edit') then raise exception 'no permission to edit the VAT return — لا تملك صلاحية تعديل الإقرار' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalid period — فترة غير صحيحة'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'invalid data — بيانات غير صحيحة'; end if;
  select lock_through into lk from public.gl_journal_settings where organization_id = p_org;
  if lk is not null and p_from <= lk then
    raise exception 'period is closed through % — الفترة تتقاطع مع إقفال حتى %', lk, lk using errcode = '23514';
  end if;
  for k, v in select * from jsonb_each(p_data) loop
    if not (k = any(allowed)) then raise exception 'unknown field % — حقل غير معروف %', k, k; end if;
    if jsonb_typeof(v) <> 'number' then raise exception 'field % must be a number — الحقل % يجب أن يكون رقمًا', k, k; end if;
    if abs((v #>> '{}')::numeric) > 1000000000000 then raise exception 'value out of range for % — قيمة خارج النطاق', k; end if;
    if (v #>> '{}')::numeric <> 0 then clean := clean || jsonb_build_object(k, round((v #>> '{}')::numeric, 2)); end if;
  end loop;
  select data into cur from public.gl_vat_return_manual where organization_id = p_org and period_from = p_from and period_to = p_to;
  if cur is not distinct from clean or (cur is null and clean = '{}'::jsonb) then
    return jsonb_build_object('changed', false, 'data', coalesce(cur, '{}'::jsonb));
  end if;
  insert into public.gl_vat_return_manual(organization_id, period_from, period_to, data, updated_by, updated_at)
    values (p_org, p_from, p_to, clean, auth.uid(), now())
    on conflict (organization_id, period_from, period_to) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform public.gl__audit(p_org, null, 'vat_manual_save',
    jsonb_build_object('period_from', p_from, 'period_to', p_to, 'data', coalesce(cur, '{}'::jsonb)),
    jsonb_build_object('period_from', p_from, 'period_to', p_to, 'data', clean), nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('changed', true, 'data', clean);
end $$;

revoke all on function public.gl_vat_manual_save(bigint, date, date, jsonb, text) from public, anon;
grant execute on function public.gl_vat_manual_save(bigint, date, date, jsonb, text) to authenticated;
