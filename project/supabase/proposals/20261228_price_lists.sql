-- =============================================================
-- قوائم الأسعار لعروض الأسعار — مقترح (لا يُنفَّذ إلا بموافقة صريحة: «نفذ SQL قوائم الأسعار»).
-- قائمة = اسم + قواعد؛ القاعدة: (الكل | فئة | ماركة) + حد أدنى للكمية + نسبة فوق/تحت سعر البيع (سالب = خصم).
-- جداول جديدة فقط؛ لا تمس أي جدول محاسبي. القراءة لأعضاء المنشأة، والكتابة عبر RPC لمالك المنشأة/المشرف فقط.
-- =============================================================
create table if not exists public.gl_price_lists (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id) on delete cascade,
  name text not null check (btrim(name) <> '' and char_length(name) <= 80),
  notes text check (notes is null or char_length(notes) <= 300),
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists gl_price_lists_name_uq on public.gl_price_lists (organization_id, lower(btrim(name)));
create table if not exists public.gl_price_list_rules (
  id bigint generated always as identity primary key,
  list_id bigint not null references public.gl_price_lists(id) on delete cascade,
  organization_id bigint not null,
  match_kind text not null check (match_kind in ('all','category','brand')),
  match_value text check ((match_kind = 'all' and match_value is null) or (match_kind <> 'all' and btrim(coalesce(match_value,'')) <> '')),
  min_qty numeric not null default 1 check (min_qty > 0),
  pct numeric not null check (pct >= -100 and pct <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists gl_price_list_rules_list_idx on public.gl_price_list_rules (list_id);

alter table public.gl_price_lists enable row level security;
alter table public.gl_price_list_rules enable row level security;
drop policy if exists gl_price_lists_sel on public.gl_price_lists;
create policy gl_price_lists_sel on public.gl_price_lists for select to authenticated using (organization_id in (select public.my_organizations()));
drop policy if exists gl_price_list_rules_sel on public.gl_price_list_rules;
create policy gl_price_list_rules_sel on public.gl_price_list_rules for select to authenticated using (organization_id in (select public.my_organizations()));
revoke all on public.gl_price_lists, public.gl_price_list_rules from anon, authenticated;
grant select on public.gl_price_lists, public.gl_price_list_rules to authenticated;

-- حفظ قائمة مع قواعدها دفعة واحدة (استبدال كامل للقواعد). p = {id?, name, notes, active, rules:[{match_kind, match_value, min_qty, pct}]}
create or replace function public.gl_price_list_save(p_org bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_id bigint := nullif(p->>'id','')::bigint; v_name text := btrim(coalesce(p->>'name',''));
  r jsonb; v_kind text; v_val text; v_n int := 0;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if public.is_read_only() then raise exception 'Read-only account' using errcode = '42501'; end if;
  if not (public.is_admin() or exists (select 1 from public.organizations o where o.id = p_org and o.owner_id = v_uid)) then raise exception 'Price lists require the organization owner or admin' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 80 then raise exception 'Invalid name' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p->'rules','[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'rules','[]'::jsonb)) > 200 then raise exception 'Invalid rules' using errcode = '23514'; end if;
  if v_id is null then
    insert into public.gl_price_lists (organization_id, name, notes, active) values (p_org, v_name, nullif(btrim(coalesce(p->>'notes','')),''), coalesce(nullif(p->>'active','')::boolean, true)) returning id into v_id;
  else
    update public.gl_price_lists set name = v_name, notes = nullif(btrim(coalesce(p->>'notes','')),''), active = coalesce(nullif(p->>'active','')::boolean, true), updated_at = now() where id = v_id and organization_id = p_org;
    if not found then raise exception 'List not found' using errcode = 'P0002'; end if;
    delete from public.gl_price_list_rules where list_id = v_id;
  end if;
  for r in select * from jsonb_array_elements(coalesce(p->'rules','[]'::jsonb)) loop
    v_kind := r->>'match_kind'; v_val := nullif(btrim(coalesce(r->>'match_value','')),'');
    if v_kind not in ('all','category','brand') then raise exception 'Invalid match kind' using errcode = '23514'; end if;
    if v_kind = 'all' then v_val := null; end if;
    insert into public.gl_price_list_rules (list_id, organization_id, match_kind, match_value, min_qty, pct)
    values (v_id, p_org, v_kind, v_val, coalesce(nullif(r->>'min_qty','')::numeric, 1), (r->>'pct')::numeric);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'rules', v_n);
end $$;

create or replace function public.gl_price_list_delete(p_org bigint, p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if public.is_read_only() then raise exception 'Read-only account' using errcode = '42501'; end if;
  if not (public.is_admin() or exists (select 1 from public.organizations o where o.id = p_org and o.owner_id = v_uid)) then raise exception 'Price lists require the organization owner or admin' using errcode = '42501'; end if;
  delete from public.gl_price_lists where id = p_id and organization_id = p_org;
  if not found then raise exception 'List not found' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.gl_price_list_save(bigint, jsonb) from public, anon;
revoke all on function public.gl_price_list_delete(bigint, bigint) from public, anon;
grant execute on function public.gl_price_list_save(bigint, jsonb) to authenticated;
grant execute on function public.gl_price_list_delete(bigint, bigint) to authenticated;
