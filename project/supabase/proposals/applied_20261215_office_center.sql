-- =============================================================
-- مركز المكتب (المرحلة 1): دفتر المعلومات — بنوك، جهات اتصال، مستندات، ملاحظات.
-- ⚠️ مقترح فقط: لا يُنفَّذ على القاعدة الحقيقية دون موافقة صريحة.
-- يتطلب: my_organizations() ، is_admin() ، gl_parties (اختياري للربط).
-- لا يخزّن كلمات مرور. الحقول الحساسة (IBAN) تُقرأ عبر RLS؛ البنوك للمدير فقط.
-- =============================================================
create table if not exists public.office_items (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  kind text not null check (kind in ('bank','contact','document','note')),
  title text not null check (length(btrim(title)) > 0),
  data jsonb not null default '{}'::jsonb,
  party_id bigint,
  expires_on date,
  pinned boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists office_items_org_kind_idx on public.office_items (organization_id, kind);
create index if not exists office_items_party_idx on public.office_items (party_id) where party_id is not null;
create index if not exists office_items_expiry_idx on public.office_items (organization_id, expires_on) where expires_on is not null;

create table if not exists public.office_access_log (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  item_id bigint,
  action text not null check (action in ('reveal','copy','share')),
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create or replace function public.office_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists office_items_touch on public.office_items;
create trigger office_items_touch before update on public.office_items for each row execute function public.office_touch();

alter table public.office_items enable row level security;
alter table public.office_access_log enable row level security;

-- البنوك: للمدير فقط. غيرها: لأعضاء المنظمة.
drop policy if exists office_items_sel on public.office_items;
drop policy if exists office_items_ins on public.office_items;
drop policy if exists office_items_upd on public.office_items;
drop policy if exists office_items_del on public.office_items;
create policy office_items_sel on public.office_items for select to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_ins on public.office_items for insert to authenticated
  with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_upd on public.office_items for update to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()))
  with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_del on public.office_items for delete to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));

-- سجل الاطلاع: القراءة للمدير، والكتابة عبر الدالة فقط
drop policy if exists office_log_sel on public.office_access_log;
create policy office_log_sel on public.office_access_log for select to authenticated
  using (organization_id in (select public.my_organizations()) and public.is_admin());

revoke all on public.office_items from anon;
revoke all on public.office_access_log from anon;
revoke all on public.office_items from authenticated;
revoke all on public.office_access_log from authenticated;
grant select, insert, update, delete on public.office_items to authenticated;
grant select on public.office_access_log to authenticated;

create or replace function public.office_log_access(p_item bigint, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare v_org bigint;
begin
  if p_action not in ('reveal','copy','share') then raise exception 'bad action'; end if;
  select organization_id into v_org from public.office_items where id = p_item;
  if v_org is null then return; end if;
  if v_org not in (select public.my_organizations()) then raise exception 'forbidden'; end if;
  insert into public.office_access_log(organization_id, item_id, action) values (v_org, p_item, p_action);
end $$;
revoke all on function public.office_log_access(bigint, text) from public, anon;
grant execute on function public.office_log_access(bigint, text) to authenticated;
