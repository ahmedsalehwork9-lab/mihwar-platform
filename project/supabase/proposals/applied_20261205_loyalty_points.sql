-- =============================================================
-- نقاط الولاء للعملاء (طُبّق بموافقة المستخدم).
-- • إعداد لكل منشأة (loyalty_settings): نقطة لكل X ريال، وقيمة النقطة عند الاستبدال، وحد أدنى للاستبدال.
-- • سجل حركات (loyalty_ledger) غير قابل للتعديل: كسب/استبدال/تسوية؛ الرصيد = مجموع النقاط.
-- • الكسب مرة واحدة لكل فاتورة (unique) فلا يتكرر عند إعادة المحاولة.
-- • القراءة فقط للمستخدمين؛ الكتابة عبر دوال security definer.
-- • لا يمسّ أي جدول قائم، ولا يُنشئ قيودًا محاسبية (خصم الاستبدال يُطبَّق من الواجهة على الفاتورة كخصم عادي).
-- =============================================================
create table if not exists public.loyalty_settings (
  organization_id bigint primary key references public.organizations(id),
  active boolean not null default false,
  currency_per_point numeric(12,2) not null default 10 check (currency_per_point > 0),   -- كل كم ريال = نقطة
  point_value numeric(12,4) not null default 0.1 check (point_value >= 0),                -- قيمة النقطة بالريال عند الاستبدال
  min_redeem_points int not null default 100 check (min_redeem_points >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.loyalty_ledger (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  party_id bigint not null,
  invoice_id bigint,
  kind text not null check (kind in ('earn','redeem','adjust')),
  points int not null check (points <> 0),
  note text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create unique index if not exists ll_one_earn_per_invoice on public.loyalty_ledger (organization_id, invoice_id, kind) where kind = 'earn' and invoice_id is not null;
create index if not exists ll_party on public.loyalty_ledger (organization_id, party_id);

alter table public.loyalty_settings enable row level security;
alter table public.loyalty_ledger enable row level security;
drop policy if exists ls_select on public.loyalty_settings;
create policy ls_select on public.loyalty_settings for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists ll_select on public.loyalty_ledger;
create policy ll_select on public.loyalty_ledger for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));

create or replace function public.loyalty_balance(p_org bigint, p_party bigint) returns int
 language sql stable security definer set search_path to 'public','pg_temp' as $$
  select coalesce(sum(points),0)::int from public.loyalty_ledger
   where organization_id = p_org and party_id = p_party and p_org in (select public.my_organizations());
$$;

-- كسب نقاط فاتورة (idempotent): النقاط = floor(المبلغ / currency_per_point)
create or replace function public.loyalty_earn(p_org bigint, p_party bigint, p_invoice bigint, p_amount numeric)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare s public.loyalty_settings; pts int;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select * into s from public.loyalty_settings where organization_id = p_org;
  if not exists (select 1 from public.gl_parties where id = p_party and organization_id = p_org) then raise exception 'Party does not belong to the organization' using errcode = '23514'; end if;
  if s.organization_id is null or not s.active then return jsonb_build_object('ok', true, 'points', 0, 'skipped', 'inactive'); end if;
  pts := floor(greatest(coalesce(p_amount,0),0) / s.currency_per_point)::int;
  if pts <= 0 then return jsonb_build_object('ok', true, 'points', 0); end if;
  insert into public.loyalty_ledger(organization_id, party_id, invoice_id, kind, points) values (p_org, p_party, p_invoice, 'earn', pts) on conflict do nothing;
  if not found then return jsonb_build_object('ok', true, 'points', 0, 'skipped', 'duplicate'); end if;
  return jsonb_build_object('ok', true, 'points', pts);
end $$;

-- استبدال نقاط: يتحقق من الرصيد والحد الأدنى ويرجع قيمة الخصم بالريال
create or replace function public.loyalty_redeem(p_org bigint, p_party bigint, p_invoice bigint, p_points int)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare s public.loyalty_settings; bal int;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select * into s from public.loyalty_settings where organization_id = p_org;
  if not exists (select 1 from public.gl_parties where id = p_party and organization_id = p_org) then raise exception 'Party does not belong to the organization' using errcode = '23514'; end if;
  if s.organization_id is null or not s.active then raise exception 'Loyalty is not active' using errcode = '23514'; end if;
  if p_points is null or p_points <= 0 or p_points < s.min_redeem_points then raise exception 'Below minimum redeem points' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('loyalty:' || p_org || ':' || p_party));
  select coalesce(sum(points),0) into bal from public.loyalty_ledger where organization_id = p_org and party_id = p_party;
  if bal < p_points then raise exception 'Insufficient points' using errcode = '23514'; end if;
  insert into public.loyalty_ledger(organization_id, party_id, invoice_id, kind, points) values (p_org, p_party, p_invoice, 'redeem', -p_points);
  return jsonb_build_object('ok', true, 'points', p_points, 'discount', round(p_points * s.point_value, 2));
end $$;

-- حفظ إعدادات الولاء (إدراج/تحديث) — أعضاء المنشأة فقط
create or replace function public.save_loyalty_settings(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_cpp numeric := coalesce(nullif(p->>'currency_per_point','')::numeric, 10); v_pv numeric := coalesce(nullif(p->>'point_value','')::numeric, 0.1);
  v_min int := coalesce(nullif(p->>'min_redeem_points','')::int, 100); v_act boolean := coalesce((p->>'active')::boolean, false);
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_cpp <= 0 then raise exception 'Invalid currency per point' using errcode = '23514'; end if;
  if v_pv < 0 or v_min < 0 then raise exception 'Invalid redeem settings' using errcode = '23514'; end if;
  insert into public.loyalty_settings(organization_id, active, currency_per_point, point_value, min_redeem_points, updated_at)
    values (p_org, v_act, v_cpp, v_pv, v_min, now())
  on conflict (organization_id) do update set active = excluded.active, currency_per_point = excluded.currency_per_point, point_value = excluded.point_value, min_redeem_points = excluded.min_redeem_points, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- أرصدة كل العملاء (للقوائم)
create or replace function public.loyalty_balances(p_org bigint)
 returns table(party_id bigint, balance int) language sql stable security definer set search_path to 'public','pg_temp' as $$
  select l.party_id, sum(l.points)::int from public.loyalty_ledger l
   where l.organization_id = p_org and p_org in (select public.my_organizations()) group by l.party_id having sum(l.points) <> 0;
$$;

revoke all on function public.loyalty_balance(bigint,bigint), public.loyalty_earn(bigint,bigint,bigint,numeric), public.loyalty_redeem(bigint,bigint,bigint,int), public.save_loyalty_settings(bigint,jsonb), public.loyalty_balances(bigint) from public, anon;
grant execute on function public.loyalty_balance(bigint,bigint), public.loyalty_earn(bigint,bigint,bigint,numeric), public.loyalty_redeem(bigint,bigint,bigint,int), public.save_loyalty_settings(bigint,jsonb), public.loyalty_balances(bigint) to authenticated;
