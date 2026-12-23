-- =============================================================
-- «سقف البيع الآجل لموظفي الفروع» — للمراجعة، لم يُنفَّذ.
-- يمنع في الخادم إصدار فاتورة مبيعات (فاتورة مبيعات/كاشير) يتجاوز جزؤها الآجل سقفًا محددًا لموظف الفرع المقيَّد.
--   • الآجل = إجمالي الفاتورة − المدفوع. لا تأثير على البيع النقدي.
--   • يسري على موظف الفرع المقيَّد فقط (my_branch_scope() غير فارغ). المدير والمالك ومدير المجموعة بلا سقف.
--   • سقف افتراضي للمنشأة (user_id فارغ) + استثناء لموظف بعينه (يتقدّم على الافتراضي). بلا صف = بلا سقف.
--   • الكتابة عبر gl_set_credit_limit فقط: للمدير أو مالك المنشأة. p_amount = null يحذف السقف.
--   • my_credit_limit(p_org): السقف الفعّال للمستخدم الحالي (null = لا سقف) لتنبيه الواجهة قبل الحفظ.
--   • الفرض trigger BEFORE INSERT على gl_sales_invoices؛ الرفض يلغي عملية الترحيل كلها (مخزون/قيد) لأنها معاملة واحدة.
-- لا يغيّر أي فاتورة قائمة ولا دالة ترحيل. Idempotent.
-- =============================================================
create table if not exists public.gl_user_limits (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  user_id uuid,
  max_credit_amount numeric(18,2) not null check (max_credit_amount >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index if not exists gl_user_limits_uq on public.gl_user_limits (organization_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.gl_user_limits enable row level security;
drop policy if exists gul_select on public.gl_user_limits;
create policy gul_select on public.gl_user_limits for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
revoke all on public.gl_user_limits from public, anon;
revoke insert, update, delete on public.gl_user_limits from authenticated;
grant select on public.gl_user_limits to authenticated;

create or replace function public.gl__effective_credit_limit(p_org bigint, p_user uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select max_credit_amount from public.gl_user_limits where organization_id = p_org and user_id = p_user),
    (select max_credit_amount from public.gl_user_limits where organization_id = p_org and user_id is null))
$$;
revoke all on function public.gl__effective_credit_limit(bigint, uuid) from public, anon, authenticated;

create or replace function public.my_credit_limit(p_org bigint)
returns numeric language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null or public.is_admin() or public.my_branch_scope() is null then null
              else public.gl__effective_credit_limit(p_org, auth.uid()) end
$$;
revoke all on function public.my_credit_limit(bigint) from public, anon;
grant execute on function public.my_credit_limit(bigint) to authenticated;

create or replace function public.gl_set_credit_limit(p_org bigint, p_user uuid, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare before_v numeric;
begin
  perform public.gl__assert_org(p_org);
  if not (public.is_admin() or exists (select 1 from public.organizations o where o.id = p_org and o.owner_id = auth.uid())) then
    raise exception 'only an administrator or the organization owner can change limits — تغيير السقوف للمدير أو مالك المنشأة فقط' using errcode = '42501';
  end if;
  if p_amount is not null and p_amount < 0 then raise exception 'invalid amount — مبلغ غير صالح' using errcode = '23514'; end if;
  if p_user is not null and not exists (
       select 1 from public.profiles p where p.id = p_user
         and (p.store_id in (select s.id from public.shops s where s.organization_id = p_org)
              or p.id in (select ub.user_id from public.user_branches ub join public.shops s on s.id = ub.branch_id where s.organization_id = p_org))) then
    raise exception 'user does not belong to the organization — المستخدم لا يتبع المنشأة' using errcode = '23514';
  end if;
  select max_credit_amount into before_v from public.gl_user_limits where organization_id = p_org and user_id is not distinct from p_user;
  if p_amount is null then
    delete from public.gl_user_limits where organization_id = p_org and user_id is not distinct from p_user;
  elsif before_v is null then
    insert into public.gl_user_limits(organization_id, user_id, max_credit_amount) values (p_org, p_user, round(p_amount, 2));
  else
    update public.gl_user_limits set max_credit_amount = round(p_amount, 2), updated_at = now(), updated_by = auth.uid()
      where organization_id = p_org and user_id is not distinct from p_user;
  end if;
  perform public.gl__audit(p_org, null, 'credit_limit_change', jsonb_build_object('user_id', p_user, 'max_credit_amount', before_v), jsonb_build_object('user_id', p_user, 'max_credit_amount', p_amount), 'سقف البيع الآجل');
  return jsonb_build_object('user_id', p_user, 'before', before_v, 'after', p_amount);
end $$;
revoke all on function public.gl_set_credit_limit(bigint, uuid, numeric) from public, anon;
grant execute on function public.gl_set_credit_limit(bigint, uuid, numeric) to authenticated;

create or replace function public.gl__enforce_credit_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare credit numeric; lim numeric;
begin
  if auth.uid() is null or public.is_admin() or public.my_branch_scope() is null then return new; end if;
  credit := round(coalesce(new.total, 0) - coalesce(new.paid_amount, 0), 2);
  if credit <= 0.005 then return new; end if;
  lim := public.gl__effective_credit_limit(new.organization_id, auth.uid());
  if lim is not null and credit > lim then
    raise exception 'credit limit exceeded (credit %, limit %) — تجاوز سقف البيع الآجل (الآجل %، السقف %)', credit, lim, credit, lim using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.gl__enforce_credit_limit() from public, anon, authenticated;
drop trigger if exists trg_credit_limit on public.gl_sales_invoices;
create trigger trg_credit_limit before insert on public.gl_sales_invoices for each row execute function public.gl__enforce_credit_limit();
