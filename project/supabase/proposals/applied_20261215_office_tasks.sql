-- مركز المكتب (المرحلة 2): المهام. ⚠️ مقترح فقط — لا يُنفَّذ على القاعدة الحقيقية دون موافقة صريحة.
-- يتطلب: my_organizations() وجدول office_items من المرحلة 1 (لدالة office_touch).
create table if not exists public.office_tasks (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  title text not null check (length(btrim(title)) > 0),
  notes text,
  due_on date,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'open' check (status in ('open','done')),
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekly','monthly','yearly')),
  party_id bigint,
  done_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists office_tasks_org_status_idx on public.office_tasks (organization_id, status, due_on);
drop trigger if exists office_tasks_touch on public.office_tasks;
create trigger office_tasks_touch before update on public.office_tasks for each row execute function public.office_touch();
alter table public.office_tasks enable row level security;
drop policy if exists office_tasks_all on public.office_tasks;
create policy office_tasks_all on public.office_tasks for all to authenticated
  using (organization_id in (select public.my_organizations()))
  with check (organization_id in (select public.my_organizations()));
revoke all on public.office_tasks from anon;
revoke all on public.office_tasks from authenticated;
grant select, insert, update, delete on public.office_tasks to authenticated;
