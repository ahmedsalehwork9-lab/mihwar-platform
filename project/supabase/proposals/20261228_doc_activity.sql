-- سجل نشاط المستندات: يسجّل تلقائيًا إنشاء كل مستند وتغيّر حالته وتعديله (من فعل ماذا ومتى)، ويمكن للواجهة إضافة أحداث «طُبع/أُرسل».
-- يضيف جدولًا واحدًا (للإلحاق فقط) ودالتين وتريغرات AFTER على جداول المستندات؛ لا يعدّل أي بيانات موجودة ولا يغيّر أعمدة أي جدول.
-- المستندات: فواتير البيع والشراء، عروض الأسعار، أوامر الشراء، سندات الاستلام والتسليم والإخراج.
-- التريغر لا يعطّل العملية الأصلية أبدًا: أي خطأ في التسجيل يتحول إلى تحذير. التراجع: *_rollback.sql
create table if not exists public.gl_doc_activity (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  branch_id bigint,
  doc_type text not null,
  doc_id bigint not null,
  action text not null,
  actor uuid,
  actor_name text,
  at timestamptz not null default now(),
  changes jsonb,
  note text,
  constraint gl_doc_activity_type_check check (doc_type in ('sales_invoice','purchase_invoice','quotation','purchase_order','goods_receipt','delivery_note','goods_issue'))
);
create index if not exists gl_doc_activity_doc_idx on public.gl_doc_activity (organization_id, doc_type, doc_id, id);

alter table public.gl_doc_activity enable row level security;
drop policy if exists gl_doc_activity_sel on public.gl_doc_activity;
create policy gl_doc_activity_sel on public.gl_doc_activity for select to authenticated
  using (organization_id in (select public.my_organizations()));
drop policy if exists branch_scope on public.gl_doc_activity;
create policy branch_scope on public.gl_doc_activity as restrictive for select to authenticated
  using (branch_id is null or (select public.my_branch_scope()) is null or branch_id = any (((select public.my_branch_scope()))::bigint[]));
revoke all on public.gl_doc_activity from anon, authenticated;
grant select on public.gl_doc_activity to authenticated;

-- للإلحاق فقط: لا تعديل ولا حذف حتى من مالك الجدول
create or replace function public.gl__doc_activity_no_change() returns trigger language plpgsql as $$
begin raise exception 'doc activity log is append-only' using errcode = '42501'; end $$;
drop trigger if exists gl_doc_activity_no_change on public.gl_doc_activity;
create trigger gl_doc_activity_no_change before update or delete on public.gl_doc_activity for each row execute function public.gl__doc_activity_no_change();

create or replace function public.gl__actor_name(p_uid uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(nullif(btrim(full_name), ''), nullif(btrim(email), '')) from public.profiles where id = p_uid;
$$;

-- التريغر العام: اسم نوع المستند في tg_argv[0]
create or replace function public.gl__doc_activity() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_type text := tg_argv[0]; n jsonb := to_jsonb(new); o jsonb; v_changed text[]; v_vals jsonb := '{}'::jsonb; v_action text; k text;
  v_uid uuid := auth.uid();
begin
  begin
    if tg_op = 'INSERT' then
      v_action := 'created'; v_vals := jsonb_strip_nulls(jsonb_build_object('status', n -> 'status', 'total', coalesce(n -> 'total', n -> 'total_cost')));
    else
      o := to_jsonb(old);
      select array_agg(e.key order by e.key) into v_changed from jsonb_each(n) e where e.value is distinct from (o -> e.key) and e.key <> 'updated_at';
      if v_changed is null then return new; end if;
      foreach k in array array['status', 'total', 'total_cost', 'date', 'valid_until', 'party_id', 'paid_amount', 'cancel_reason'] loop
        if k = any (v_changed) then v_vals := v_vals || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k)); end if;
      end loop;
      v_vals := v_vals || jsonb_build_object('fields', to_jsonb(v_changed));
      v_action := case when 'status' = any (v_changed) then 'status_' || coalesce(n ->> 'status', '') else 'updated' end;
    end if;
    insert into public.gl_doc_activity (organization_id, branch_id, doc_type, doc_id, action, actor, actor_name, changes)
    values ((n ->> 'organization_id')::bigint, nullif(n ->> 'branch_id', '')::bigint, v_type, (n ->> 'id')::bigint, v_action, v_uid, public.gl__actor_name(v_uid), v_vals);
  exception when others then
    raise warning 'gl__doc_activity skipped: %', sqlerrm;
  end;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values ('gl_sales_invoices', 'sales_invoice'), ('gl_purchase_invoices', 'purchase_invoice'), ('gl_sales_quotations', 'quotation'), ('gl_purchase_orders', 'purchase_order'),
                                 ('gl_goods_receipts', 'goods_receipt'), ('gl_delivery_notes', 'delivery_note'), ('gl_goods_issues', 'goods_issue')) v(tbl, typ) loop
    if to_regclass('public.' || r.tbl) is not null then
      execute format('drop trigger if exists gl_doc_activity_trg on public.%I', r.tbl);
      execute format('create trigger gl_doc_activity_trg after insert or update on public.%I for each row execute function public.gl__doc_activity(%L)', r.tbl, r.typ);
    end if;
  end loop;
end $$;

-- حدث من الواجهة (طباعة/إرسال/تنزيل): يتحقق من وجود المستند في المنشأة ومن عدم كون الحساب للقراءة فقط
create or replace function public.gl_doc_activity_note(p_org bigint, p_type text, p_id bigint, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tbl text; v_ok boolean; v_branch bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then return; end if;
  if p_action not in ('printed', 'shared_whatsapp', 'shared_email', 'shared_file', 'pdf_downloaded') then raise exception 'bad action' using errcode = '23514'; end if;
  v_tbl := case p_type when 'sales_invoice' then 'gl_sales_invoices' when 'purchase_invoice' then 'gl_purchase_invoices' when 'quotation' then 'gl_sales_quotations' when 'purchase_order' then 'gl_purchase_orders'
                       when 'goods_receipt' then 'gl_goods_receipts' when 'delivery_note' then 'gl_delivery_notes' when 'goods_issue' then 'gl_goods_issues' end;
  if v_tbl is null then raise exception 'bad type' using errcode = '23514'; end if;
  execute format('select true, branch_id from public.%I where id = $1 and organization_id = $2', v_tbl) into v_ok, v_branch using p_id, p_org;
  if v_ok is not true then raise exception 'document not found' using errcode = 'P0002'; end if;
  if v_branch is not null and not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  insert into public.gl_doc_activity (organization_id, branch_id, doc_type, doc_id, action, actor, actor_name, note)
  values (p_org, v_branch, p_type, p_id, p_action, auth.uid(), public.gl__actor_name(auth.uid()), left(p_note, 200));
end $$;
revoke all on function public.gl_doc_activity_note(bigint, text, bigint, text, text) from public, anon;
grant execute on function public.gl_doc_activity_note(bigint, text, bigint, text, text) to authenticated;
revoke all on function public.gl__doc_activity() from public, anon, authenticated;
revoke all on function public.gl__actor_name(uuid) from public, anon;
