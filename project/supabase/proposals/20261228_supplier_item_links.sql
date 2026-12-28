-- =============================================================
-- تذكّر ربط وصف بند فاتورة المورد بصنف المخزون (لتعبئة البنود تلقائيًا في الفواتير القادمة لنفس المورد) — مقترح،
-- لا يُنفَّذ إلا بموافقة صريحة: «نفذ SQL ربط أصناف الموردين».
-- جدول جديد فقط (لا يمس أي جدول موجود). مفتاح الصنف = كود الصنف على مستوى المنشأة (لأن products صف لكل فرع).
-- القراءة لأعضاء المنشأة؛ الكتابة عبر دالة واحدة (حفظ دفعة) لمن يملك صلاحية إنشاء فواتير المشتريات.
-- التراجع: 20261228_supplier_item_links_rollback.sql
-- =============================================================
create table if not exists public.gl_supplier_item_links (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id) on delete cascade,
  supplier_account_id bigint not null references public.gl_accounts(id) on delete cascade,
  desc_key text not null check (btrim(desc_key) <> '' and char_length(desc_key) <= 120),
  product_code text not null check (btrim(product_code) <> '' and char_length(product_code) <= 80),
  uses integer not null default 1,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gl_supplier_item_links_uq unique (organization_id, supplier_account_id, desc_key)
);

alter table public.gl_supplier_item_links enable row level security;
drop policy if exists gl_supplier_item_links_sel on public.gl_supplier_item_links;
create policy gl_supplier_item_links_sel on public.gl_supplier_item_links for select to authenticated using (organization_id in (select public.my_organizations()));
revoke all on public.gl_supplier_item_links from anon, authenticated;
grant select on public.gl_supplier_item_links to authenticated;

-- حفظ دفعة روابط: p_links = [{desc_key, product_code}] حتى 200. الكود يُحوَّل لصيغته المخزّنة، وغير الموجود يُتجاهل.
create or replace function public.gl_supplier_links_save(p_org bigint, p_supplier bigint, p_links jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_key text; v_code text; v_canon text; v_n int := 0; v_skip int := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('purchase-invoices', 'create')) then raise exception 'no permission — لا تملك صلاحية' using errcode = '42501'; end if;
  if not exists (select 1 from public.gl_accounts a where a.id = p_supplier and a.organization_id = p_org) then raise exception 'supplier account not found — حساب المورد غير موجود' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p_links, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_links, '[]'::jsonb)) > 200 then raise exception 'invalid links (max 200)' using errcode = '23514'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) loop
    v_key := left(btrim(coalesce(r ->> 'desc_key', '')), 120); v_code := btrim(coalesce(r ->> 'product_code', ''));
    if v_key = '' or v_code = '' then v_skip := v_skip + 1; continue; end if;
    select btrim(product_code) into v_canon from public.products where organization_id = p_org and lower(btrim(product_code)) = lower(v_code) order by id limit 1;
    if v_canon is null then v_skip := v_skip + 1; continue; end if;
    insert into public.gl_supplier_item_links (organization_id, supplier_account_id, desc_key, product_code) values (p_org, p_supplier, v_key, v_canon)
      on conflict (organization_id, supplier_account_id, desc_key) do update set product_code = excluded.product_code, uses = public.gl_supplier_item_links.uses + 1, updated_at = now();
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('saved', v_n, 'skipped', v_skip);
end $$;
revoke all on function public.gl_supplier_links_save(bigint, bigint, jsonb) from public, anon;
grant execute on function public.gl_supplier_links_save(bigint, bigint, jsonb) to authenticated;
