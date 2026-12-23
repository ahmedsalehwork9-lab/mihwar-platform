-- =============================================================
-- «تجهيز حسابات الفرع بضغطة واحدة» — للمراجعة، لم تُنفَّذ.
-- الدالة setup_branch_accounting(p_branch) تُنشئ (إن لم تكن موجودة) للفرع: حساب مبيعات، مردودات مبيعات، تكلفة مبيعات، مخزون،
-- وخزنة نقدية (حساب + خزنة)، وتربط gl_account_map (مبيعات/تكلفة/مخزون) وحساب مخزون المستودع، وتنشئ مستودعًا افتراضيًا إن لم يوجد.
-- لا تنشئ حساب بنك (يحتاج بيانات حقيقية) ولا تلمس أي قيد أو حركة أو حساب قائم. إن كان ربط الفرع يشير إلى حساب فرع آخر
-- (مثل ما ينسخه «نسخ الربط» من فرع آخر) تُعيد ربطه بحساب الفرع نفسه، ويُذكر ذلك في النتيجة (relinked).
-- شروط التشغيل: فرع المنشأة ضمن منشآت المستخدم (my_organizations) وغير مقيَّد بفرع (my_branch_scope() is null) وليس مخزنًا مركزيًا.
-- Idempotent: تشغيلها مرتين لا يكرّر شيئًا. تُرجع JSON بما أُنشئ/تُرك.
-- =============================================================
create or replace function public.setup_branch_accounting(p_branch bigint)
returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  sh record; org bigint; nm text;
  created jsonb := '[]'::jsonb; kept jsonb := '[]'::jsonb; relinked jsonb := '[]'::jsonb;
  par bigint; acc bigint; cur record; nxt int; wh record; tid bigint;
begin
  select s.id, s.organization_id, s.shop_name, s.shop_type into sh from public.shops s where s.id = p_branch;
  if not found then raise exception 'الفرع غير موجود'; end if;
  org := sh.organization_id; nm := btrim(sh.shop_name);
  if org is null or org not in (select public.my_organizations()) then raise exception 'غير مصرّح'; end if;
  if public.my_branch_scope() is not null then raise exception 'غير مصرّح: حساب مقيَّد بفرع'; end if;
  if coalesce(sh.shop_type, 'branch') = 'warehouse' then raise exception 'المخزن المركزي لا يُجهَّز كفرع بيع'; end if;
  perform pg_advisory_xact_lock(hashtext('setup_branch_accounting:' || org));

  -- مبيعات / تكلفة / مخزون: حساب مخصص للفرع + ربط gl_account_map
  for cur in select * from (values
      ('revenue',   'revenue', '4',    '^41[0-9]{2}$',     4100,   'مبيعات '),
      ('cogs',      'expense', '51',   '^51[0-9]{2}$',     5100,   'تكلفة مبيعات '),
      ('inventory', 'asset',   '1104', '^1104[0-9]{2}$',   110400, 'مخزون ')
  ) as v(role, type, parent_code, rx, base, label)
  loop
    select m.account_id, a.branch_id into acc, par from public.gl_account_map m join public.gl_accounts a on a.id = m.account_id
      where m.organization_id = org and m.branch_id = p_branch and m.role = cur.role limit 1;
    if acc is not null and par = p_branch then
      kept := kept || jsonb_build_array(cur.role); continue;
    end if;
    -- حساب مخصص للفرع موجود غير مربوط؟ (غير مردودات)
    select a.id into acc from public.gl_accounts a
      where a.organization_id = org and a.branch_id = p_branch and a.type = cur.type and not a.is_group and a.is_active
        and a.name !~ 'مردود' and a.code ~ cur.rx
      order by a.code limit 1;
    if acc is null then
      select id into par from public.gl_accounts where organization_id = org and code = cur.parent_code and is_group limit 1;
      if par is null then raise exception 'المجموعة الأم % غير موجودة في دليل الحسابات', cur.parent_code; end if;
      select coalesce(max(code::int), cur.base) + 1 into nxt from public.gl_accounts where organization_id = org and code ~ cur.rx;
      insert into public.gl_accounts (organization_id, code, name, type, is_group, is_active, parent_id, branch_id)
        values (org, nxt::text, cur.label || nm, cur.type, false, true, par, p_branch) returning id into acc;
      created := created || jsonb_build_array(jsonb_build_object('role', cur.role, 'account_id', acc, 'code', nxt::text));
    end if;
    -- ربط الخريطة: تحديث صف الفرع (حتى لو كان يشير لفرع آخر) أو إضافته
    if exists (select 1 from public.gl_account_map where organization_id = org and branch_id = p_branch and role = cur.role) then
      update public.gl_account_map set account_id = acc where organization_id = org and branch_id = p_branch and role = cur.role;
      relinked := relinked || jsonb_build_array(cur.role);
    else
      insert into public.gl_account_map (organization_id, branch_id, role, account_id) values (org, p_branch, cur.role, acc);
    end if;
  end loop;

  -- مردودات المبيعات: حساب واحد واضح للفرع (لا دور له في الخريطة؛ الواجهة تختاره)
  if exists (select 1 from public.gl_accounts a where a.organization_id = org and a.branch_id = p_branch and a.type = 'revenue' and not a.is_group and a.is_active and a.name ~ 'مردود') then
    kept := kept || jsonb_build_array('returns');
  else
    select id into par from public.gl_accounts where organization_id = org and code = '4' and is_group limit 1;
    if par is null then raise exception 'المجموعة الأم 4 غير موجودة في دليل الحسابات'; end if;
    select coalesce(max(code::int), 4100) + 1 into nxt from public.gl_accounts where organization_id = org and code ~ '^41[0-9]{2}$';
    insert into public.gl_accounts (organization_id, code, name, type, is_group, is_active, parent_id, branch_id)
      values (org, nxt::text, 'مردودات مبيعات ' || nm, 'revenue', false, true, par, p_branch) returning id into acc;
    created := created || jsonb_build_array(jsonb_build_object('role', 'returns', 'account_id', acc, 'code', nxt::text));
  end if;

  -- المستودع الافتراضي وربطه بحساب مخزون الفرع
  select m.account_id into acc from public.gl_account_map m where m.organization_id = org and m.branch_id = p_branch and m.role = 'inventory';
  select * into wh from public.warehouses w where w.organization_id = org and w.branch_id = p_branch and coalesce(w.is_active, true) order by w.is_default desc, w.id limit 1;
  if not found then
    insert into public.warehouses (organization_id, branch_id, name, is_default, inventory_account_id) values (org, p_branch, 'المستودع الرئيسي', true, acc);
    created := created || jsonb_build_array(jsonb_build_object('role', 'warehouse'));
  elsif wh.inventory_account_id is distinct from acc then
    update public.warehouses set inventory_account_id = acc where id = wh.id;
    relinked := relinked || jsonb_build_array('warehouse');
  end if;

  -- خزنة نقدية للفرع
  if exists (select 1 from public.gl_treasuries t where t.organization_id = org and t.branch_id = p_branch and t.kind = 'cash' and coalesce(t.is_active, true)) then
    kept := kept || jsonb_build_array('cash');
  else
    select id into par from public.gl_accounts where organization_id = org and code = '1101' and is_group limit 1;
    if par is null then raise exception 'المجموعة الأم 1101 غير موجودة في دليل الحسابات'; end if;
    select coalesce(max(code::int), 110100) + 1 into nxt from public.gl_accounts where organization_id = org and code ~ '^1101[0-9]{2}$';
    insert into public.gl_accounts (organization_id, code, name, type, is_group, is_active, parent_id, branch_id)
      values (org, nxt::text, 'خزنة ' || nm, 'asset', false, true, par, p_branch) returning id into acc;
    insert into public.gl_treasuries (organization_id, branch_id, name, kind, account_id, opening_balance, is_active)
      values (org, p_branch, 'خزنة ' || nm, 'cash', acc, 0, true) returning id into tid;
    created := created || jsonb_build_array(jsonb_build_object('role', 'cash', 'account_id', acc, 'code', nxt::text, 'treasury_id', tid));
  end if;

  return jsonb_build_object('branch_id', p_branch, 'created', created, 'kept', kept, 'relinked', relinked);
end $$;
revoke all on function public.setup_branch_accounting(bigint) from public, anon;
grant execute on function public.setup_branch_accounting(bigint) to authenticated;
