-- =============================================================
-- توافق الأصناف مع المركبات (ماركة + طراز + مدى سنوات الصنع) — مقترح، لا يُنفَّذ إلا بموافقة صريحة: «نفذ SQL توافق المركبات».
-- مفتاح الصنف = كود الصنف على مستوى المنشأة (لأن products صف لكل فرع). جدول جديد فقط؛ لا يمس أي جدول موجود.
-- القراءة لأعضاء المنشأة؛ الكتابة عبر دالتين (استبدال قائمة صنف واحد / استيراد دفعة بالإضافة) لمن يملك صلاحية تعديل المخزون.
-- =============================================================
create table if not exists public.gl_item_fitment (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id) on delete cascade,
  product_code text not null check (btrim(product_code) <> '' and char_length(product_code) <= 80),
  make text not null check (btrim(make) <> '' and char_length(make) <= 60),
  model text not null check (btrim(model) <> '' and char_length(model) <= 60),
  year_from smallint check (year_from between 1950 and 2100),
  year_to smallint check (year_to between 1950 and 2100),
  notes text check (notes is null or char_length(notes) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint gl_item_fitment_years check ((year_from is null and year_to is null) or (year_from is not null and year_to is not null and year_to >= year_from))
);
create unique index if not exists gl_item_fitment_uq on public.gl_item_fitment (organization_id, lower(btrim(product_code)), lower(btrim(make)), lower(btrim(model)), coalesce(year_from, 0), coalesce(year_to, 0));
create index if not exists gl_item_fitment_vehicle_idx on public.gl_item_fitment (organization_id, lower(make), lower(model));

alter table public.gl_item_fitment enable row level security;
drop policy if exists gl_item_fitment_sel on public.gl_item_fitment;
create policy gl_item_fitment_sel on public.gl_item_fitment for select to authenticated using (organization_id in (select public.my_organizations()));
revoke all on public.gl_item_fitment from anon, authenticated;
grant select on public.gl_item_fitment to authenticated;

create or replace function public.gl__fitment_guard(p_org bigint) returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('inventory', 'edit')) then raise exception 'no permission to edit vehicle fitment — لا تملك صلاحية تعديل التوافق' using errcode = '42501'; end if;
end $$;

-- استبدال قائمة توافق صنف واحد. p_rows = [{make, model, year_from, year_to, notes}]
create or replace function public.gl_fitment_set(p_org bigint, p_code text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text := btrim(coalesce(p_code, '')); r jsonb; v_n int := 0; yf smallint; yt smallint;
begin
  perform public.gl__fitment_guard(p_org);
  if v_code = '' then raise exception 'code required' using errcode = '23514'; end if;
  select btrim(product_code) into v_code from public.products where organization_id = p_org and lower(btrim(product_code)) = lower(v_code) order by id limit 1;
  if v_code is null then raise exception 'item code not found — كود الصنف غير موجود' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 100 then raise exception 'invalid rows' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fitment:' || p_org || ':' || lower(v_code), 0));
  delete from public.gl_item_fitment where organization_id = p_org and lower(btrim(product_code)) = lower(v_code);
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    yf := nullif(r ->> 'year_from', '')::smallint; yt := nullif(r ->> 'year_to', '')::smallint;
    insert into public.gl_item_fitment (organization_id, product_code, make, model, year_from, year_to, notes)
    values (p_org, v_code, btrim(r ->> 'make'), btrim(r ->> 'model'), yf, yt, nullif(btrim(coalesce(r ->> 'notes', '')), ''))
    on conflict do nothing;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('code', v_code, 'rows', (select count(*) from public.gl_item_fitment where organization_id = p_org and lower(btrim(product_code)) = lower(v_code)));
end $$;

-- استيراد دفعة بالإضافة فقط (لا حذف ولا استبدال): p_rows = [{code, make, model, year_from, year_to, notes}] حتى 1000 صف
create or replace function public.gl_fitment_import(p_org bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_ins int := 0; v_dup int := 0; v_unknown int := 0; v_bad int := 0; v_code text; v_canon text; v_cnt int;
begin
  perform public.gl__fitment_guard(p_org);
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 1000 then raise exception 'invalid rows (max 1000)' using errcode = '23514'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_code := btrim(coalesce(r ->> 'code', ''));
    if v_code = '' or btrim(coalesce(r ->> 'make', '')) = '' or btrim(coalesce(r ->> 'model', '')) = '' then v_bad := v_bad + 1; continue; end if;
    select btrim(product_code) into v_canon from public.products where organization_id = p_org and lower(btrim(product_code)) = lower(v_code) order by id limit 1;
    if v_canon is null then v_unknown := v_unknown + 1; continue; end if;
    begin
      insert into public.gl_item_fitment (organization_id, product_code, make, model, year_from, year_to, notes)
      values (p_org, v_canon, btrim(r ->> 'make'), btrim(r ->> 'model'), nullif(r ->> 'year_from', '')::smallint, nullif(r ->> 'year_to', '')::smallint, nullif(btrim(coalesce(r ->> 'notes', '')), ''))
      on conflict do nothing;
      get diagnostics v_cnt = row_count;
      if v_cnt = 1 then v_ins := v_ins + 1; else v_dup := v_dup + 1; end if;
    exception when check_violation or invalid_text_representation or numeric_value_out_of_range then v_bad := v_bad + 1;
    end;
  end loop;
  return jsonb_build_object('inserted', v_ins, 'duplicates', v_dup, 'unknown_code', v_unknown, 'invalid', v_bad);
end $$;

revoke all on function public.gl__fitment_guard(bigint) from public, anon, authenticated;
revoke all on function public.gl_fitment_set(bigint, text, jsonb) from public, anon;
revoke all on function public.gl_fitment_import(bigint, jsonb) from public, anon;
grant execute on function public.gl_fitment_set(bigint, text, jsonb) to authenticated;
grant execute on function public.gl_fitment_import(bigint, jsonb) to authenticated;
