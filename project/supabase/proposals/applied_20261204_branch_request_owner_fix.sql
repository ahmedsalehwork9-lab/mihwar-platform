-- =============================================================
-- مقترح (غير مُطبَّق): إصلاح اعتماد طلب فرع — خطأ unique_owner.
-- السبب: shops.owner_id فريد (فرع واحد لكل مالك) والدالة كانت تضع مالك المنشأة مالكًا للفرع الجديد.
-- الإصلاح: الفرع المُضاف عبر الطلب يُنشأ بلا owner_id (العمود يقبل NULL)، ويُمنح مالك المنشأة وصولًا عبر user_branches
--   (my_branches/can_access_branch تقرأ user_branches وعضوية المنشأة)، فتبقى صلاحيات الوصول كما هي.
-- لا يغيّر القيد unique_owner ولا أي بيانات قائمة. الطلب الفاشل (id=1) يبقى «فشل» ويُنشأ طلب جديد بعد التطبيق.
-- =============================================================
create or replace function public._branch_req_exec(p_id bigint, p_actor uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  r record; org record; v jsonb; new_id bigint; src_id bigint;
  inv_acc bigint; u uuid; uids uuid[]; usage jsonb; wh_name text;
begin
  select * into r from branch_requests where id = p_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if r.status <> 'pending' then raise exception 'الطلب ليس بانتظار الاعتماد (الحالة: %)', r.status; end if;
  select * into org from organizations where id = r.organization_id for update;
  v := r.payload;

  usage := org_branch_usage(org.id);
  if (usage->>'used')::int + 1 > (usage->>'max')::int then
    raise exception 'تجاوز الحد الأقصى للفروع (% من %)', usage->>'used', usage->>'max';
  end if;

  perform set_config('app.branch_exec', '1', true);
  insert into shops (shop_name, phone, city, whatsapp, address, organization_id, owner_id, shop_type, is_active)
  values (btrim(v->>'name'), nullif(btrim(v->>'phone'), ''), nullif(btrim(v->>'city'), ''), nullif(btrim(v->>'whatsapp'), ''),
          nullif(btrim(v->>'address'), ''), org.id, null, 'branch', true)
  returning id into new_id;

  src_id := nullif(v->>'copy_from_branch_id', '')::bigint;
  if src_id is not null then
    if not exists (select 1 from shops where id = src_id and organization_id = org.id) then
      raise exception 'الفرع المصدر لا يتبع المنشأة';
    end if;
    if coalesce((v #>> '{copy,margin}')::boolean, false) then
      update shops n set default_margin_percent = s.default_margin_percent, default_profit_margin = s.default_profit_margin
        from shops s where s.id = src_id and n.id = new_id;
    end if;
    if coalesce((v #>> '{copy,print}')::boolean, false) then
      update shops n set print_prefs = s.print_prefs from shops s where s.id = src_id and n.id = new_id;
    end if;
    if coalesce((v #>> '{copy,map}')::boolean, false) then
      insert into gl_account_map (organization_id, branch_id, role, account_id)
        select organization_id, new_id, role, account_id from gl_account_map where branch_id = src_id;
    end if;
  end if;

  if coalesce((v #>> '{warehouse,create}')::boolean, false) then
    wh_name := coalesce(nullif(btrim(v #>> '{warehouse,name}'), ''), 'مخزن ' || btrim(v->>'name'));
    select a.id into inv_acc from gl_account_map m join gl_accounts a on a.id = m.account_id
      where m.organization_id = org.id and m.role = 'inventory' and (m.branch_id = new_id or m.branch_id is null)
        and a.organization_id = org.id and a.type = 'asset' and a.is_active and not a.is_group
      order by (m.branch_id is null) limit 1;
    insert into warehouses (organization_id, branch_id, name, is_default, inventory_account_id)
      values (org.id, new_id, wh_name, true, inv_acc);
  end if;

  -- مالك المنشأة يصل للفرع الجديد دائمًا (shops.owner_id فريد: فرع واحد لكل مالك، لذا يبقى NULL للفروع المضافة)
  if org.owner_id is not null then insert into user_branches (user_id, branch_id) values (org.owner_id, new_id) on conflict do nothing; end if;

  select coalesce(array_agg(x::uuid), '{}') into uids from jsonb_array_elements_text(coalesce(v->'user_ids', '[]'::jsonb)) x;
  foreach u in array uids loop
    if not exists (select 1 from _org_user_ids(org.id) w where w = u) then
      raise exception 'المستخدم % لا يتبع المنشأة', u;
    end if;
    insert into user_branches (user_id, branch_id) values (u, new_id) on conflict do nothing;
  end loop;

  update branch_requests set status = 'approved', decided_by = p_actor, decided_at = now(), result_shop_id = new_id, error = null where id = p_id;
  return new_id;
end $$;
