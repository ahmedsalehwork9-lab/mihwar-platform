-- =============================================================
-- 20261129_user_inspiration_prefs.sql  (مقترح — لم يُطبَّق بعد)
-- الغرض: حفظ تفضيلات ميزة «رسائل الإلهام» لكل مستخدم (تشغيل/إيقاف، النوع، التكرار، آخر عبارة معروضة).
-- إضافي بالكامل: جدول جديد فقط — لا يمسّ profiles ولا أي جدول موجود ولا يحذف بيانات.
-- الأمان: RLS مفعّل؛ كل مستخدم يقرأ/يكتب صفّه فقط (user_id = auth.uid()).
-- التراجع: 20261129_user_inspiration_prefs_rollback.sql
-- =============================================================
create table if not exists public.user_inspiration_prefs (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  enabled        boolean     not null default true,
  kind           text        not null default 'both'  check (kind in ('azkar','motivation','both')),
  frequency      text        not null default 'daily' check (frequency in ('session','hourly','daily')),
  last_shown_id  text,
  last_shown_at  timestamptz,
  updated_at     timestamptz not null default now()
);

alter table public.user_inspiration_prefs enable row level security;

drop policy if exists "inspiration_prefs_select_own" on public.user_inspiration_prefs;
create policy "inspiration_prefs_select_own" on public.user_inspiration_prefs
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "inspiration_prefs_insert_own" on public.user_inspiration_prefs;
create policy "inspiration_prefs_insert_own" on public.user_inspiration_prefs
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "inspiration_prefs_update_own" on public.user_inspiration_prefs;
create policy "inspiration_prefs_update_own" on public.user_inspiration_prefs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update on public.user_inspiration_prefs to authenticated;
