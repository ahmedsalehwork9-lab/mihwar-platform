-- =============================================================
-- البدائل المؤكَّدة يدويًا بين الأصناف (على مستوى المنشأة، بكود الصنف لا بمعرّف الصف فتشمل كل الفروع).
--  * gl_item_alternates: علاقة متماثلة (أ بديل ب = ب بديل أ). تُخزَّن مرتبة (code_a < code_b) بعد التطبيع (lower + trim + دمج المسافات).
--  * gl_item_alt_add / gl_item_alt_remove: صلاحية inventory/edit، ورفض حساب القراءة فقط، والتحقق أن الكودين موجودان في أصناف المنشأة.
--  * القراءة لأعضاء المنشأة؛ لا كتابة مباشرة.
-- جدول جديد فقط؛ لا أثر على أي بيانات قائمة.
-- =============================================================

create or replace function public.gl__alt_norm(p text) returns text language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;

create table if not exists public.gl_item_alternates (
  id bigserial primary key,
  organization_id bigint not null,
  code_a text not null,
  code_b text not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (code_a < code_b),
  check (code_a = btrim(code_a) and code_b = btrim(code_b) and code_a <> '' and code_b <> ''),
  unique (organization_id, code_a, code_b)
);
create index if not exists gl_item_alt_b_idx on public.gl_item_alternates (organization_id, code_b);

alter table public.gl_item_alternates enable row level security;
drop policy if exists gl_item_alt_sel on public.gl_item_alternates;
create policy gl_item_alt_sel on public.gl_item_alternates for select to authenticated
  using (organization_id in (select public.my_organizations()));
revoke all on public.gl_item_alternates from anon, authenticated;
grant select on public.gl_item_alternates to authenticated;

create or replace function public.gl_item_alt_add(p_org bigint, p_code text, p_alt text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a text := public.gl__alt_norm(p_code); b text := public.gl__alt_norm(p_alt); lo text; hi text; rid bigint; n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('inventory', 'edit') then raise exception 'no permission to edit items — لا تملك صلاحية تعديل الأصناف' using errcode = '42501'; end if;
  if a = '' or b = '' then raise exception 'both item codes are required — كود الصنفين مطلوب'; end if;
  if a = b then raise exception 'an item cannot be its own alternative — لا يمكن أن يكون الصنف بديلًا لنفسه'; end if;
  if n is not null and length(n) > 300 then raise exception 'note too long — الملاحظة طويلة'; end if;
  if not exists (select 1 from public.products where organization_id = p_org and public.gl__alt_norm(product_code) = a) then raise exception 'item not found: % — الصنف غير موجود: %', p_code, p_code; end if;
  if not exists (select 1 from public.products where organization_id = p_org and public.gl__alt_norm(product_code) = b) then raise exception 'item not found: % — الصنف غير موجود: %', p_alt, p_alt; end if;
  if a < b then lo := a; hi := b; else lo := b; hi := a; end if;
  insert into public.gl_item_alternates(organization_id, code_a, code_b, note, created_by) values (p_org, lo, hi, n, auth.uid())
    on conflict (organization_id, code_a, code_b) do nothing returning id into rid;
  if rid is null then
    select id into rid from public.gl_item_alternates where organization_id = p_org and code_a = lo and code_b = hi;
    return jsonb_build_object('id', rid, 'created', false);
  end if;
  return jsonb_build_object('id', rid, 'created', true);
end $$;

create or replace function public.gl_item_alt_remove(p_org bigint, p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('inventory', 'edit') then raise exception 'no permission to edit items — لا تملك صلاحية تعديل الأصناف' using errcode = '42501'; end if;
  delete from public.gl_item_alternates where organization_id = p_org and id = p_id;
  get diagnostics n = row_count;
  return jsonb_build_object('removed', n > 0);
end $$;

revoke all on function public.gl_item_alt_add(bigint, text, text, text) from public, anon;
revoke all on function public.gl_item_alt_remove(bigint, bigint) from public, anon;
grant execute on function public.gl_item_alt_add(bigint, text, text, text) to authenticated;
grant execute on function public.gl_item_alt_remove(bigint, bigint) to authenticated;
