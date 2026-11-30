-- =============================================================
-- admin_trial_reset — تصفير بيانات التجربة لمنشأة (للأدمن فقط) — «مقترح للمراجعة، لم يُنفَّذ»
--
-- ما يفعله (لمنشأة واحدة p_org فقط):
--   1) ينسخ الصفوف التي سيحذفها إلى public.trial_reset_backups (jsonb) — قابلة للاسترجاع يدويًا.
--   2) يحذف: القيود وأسطرها، فواتير المبيعات والمدفوعات والمرتجعات، فواتير المشتريات، حركات المخزون،
--      سجل الأسعار، وعدّادات الترقيم.
--   3) يصفّر كميات الأصناف (لا يحذف الأصناف).
-- ما لا يلمسه: دليل الحسابات، الخزائن، ربط الحسابات، الأطراف، الفروع، المستودعات، المستخدمون،
--   وسجل تدقيق القيود gl_journal_audit (غير قابل للتعديل/الحذف بقرار التصميم).
-- الأمان: SECURITY DEFINER + is_admin() + تأكيد نصي 'RESET <id>' + معاملة واحدة (أي خطأ يُلغي كل شيء).
-- لا يُنفَّذ إلا بموافقة صريحة من المالك على قاعدة الإنتاج.
-- =============================================================

create table if not exists public.trial_reset_backups (
  id          bigint generated always as identity primary key,
  org_id      bigint not null,
  taken_at    timestamptz not null default now(),
  taken_by    uuid,
  table_name  text not null,
  row_count   integer not null,
  rows        jsonb not null
);
create index if not exists trial_reset_backups_org_idx on public.trial_reset_backups (org_id, taken_at desc);
alter table public.trial_reset_backups enable row level security;
drop policy if exists "trial_reset_backups_admin_select" on public.trial_reset_backups;
create policy "trial_reset_backups_admin_select" on public.trial_reset_backups for select to authenticated using (public.is_admin());
revoke all on public.trial_reset_backups from anon, authenticated;
grant select on public.trial_reset_backups to authenticated;

-- معاينة بالأعداد فقط (قراءة)
create or replace function public.admin_trial_reset_preview(p_org bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t text; n bigint; out jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  foreach t in array array['gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entry_counters','gl_sales_return_sequences','gl_journal_entries'] loop
    execute format('select count(*) from public.%I where organization_id = %s', t, p_org) into n;
    out := out || jsonb_build_object(t, n);
  end loop;
  select count(*) into n from public.gl_journal_lines where entry_id in (select id from public.gl_journal_entries where organization_id = p_org);
  out := out || jsonb_build_object('gl_journal_lines', n);
  select count(*) into n from public.products where shop_id in (select id from public.shops where organization_id = p_org) and quantity <> 0;
  out := out || jsonb_build_object('products_with_stock', n);
  return out;
end $$;

create or replace function public.admin_trial_reset(p_org bigint, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t text; n bigint; res jsonb := '{}'::jsonb;
  shop_ids bigint[];
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_org is null or p_confirm is distinct from ('RESET ' || p_org::text) then
    raise exception 'confirmation mismatch' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations where id = p_org) then
    raise exception 'organization not found' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(id), '{}') into shop_ids from public.shops where organization_id = p_org;

  -- 1) نسخ احتياطي
  foreach t in array array['gl_journal_entries','gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entry_counters','gl_sales_return_sequences'] loop
    execute format($f$insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
                      select %s, auth.uid(), %L, count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.%I x where organization_id = %s$f$, p_org, t, t, p_org);
  end loop;
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'gl_journal_lines', count(*), coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)
    from public.gl_journal_lines l where entry_id in (select id from public.gl_journal_entries where organization_id = p_org);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'products_quantity', count(*), coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'quantity', p.quantity)), '[]'::jsonb)
    from public.products p where p.shop_id = any(shop_ids) and p.quantity <> 0;

  -- 2) الحذف بترتيب الاعتماديات
  update public.gl_sales_quotations set invoice_id = null where invoice_id in (select id from public.gl_sales_invoices where organization_id = p_org);
  update public.gl_journal_entries set reversed_by = null, reversed_of = null where organization_id = p_org;
  foreach t in array array['gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entries','gl_journal_entry_counters','gl_sales_return_sequences'] loop
    execute format('delete from public.%I where organization_id = %s', t, p_org);
    get diagnostics n = row_count;
    res := res || jsonb_build_object(t, n);
  end loop;  -- أسطر القيود تُحذف بـ ON DELETE CASCADE

  -- 3) تصفير الكميات (لا حذف للأصناف)
  update public.products set quantity = 0 where shop_id = any(shop_ids) and quantity <> 0;
  get diagnostics n = row_count;
  res := res || jsonb_build_object('products_zeroed', n);
  return res;
end $$;

revoke all on function public.admin_trial_reset_preview(bigint) from public, anon;
revoke all on function public.admin_trial_reset(bigint, text) from public, anon;
grant execute on function public.admin_trial_reset_preview(bigint) to authenticated;
grant execute on function public.admin_trial_reset(bigint, text) to authenticated;
