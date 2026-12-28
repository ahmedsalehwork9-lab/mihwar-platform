-- مرفقات المستندات (صورة فاتورة المورد، أمر شراء العميل، …): جدول فهرس فقط؛ الملفات تُخزَّن في الحاوية الخاصة القائمة journal-attachments
-- (مسار {org}/doc/{نوع}/{المستند}/…، وسياساتها الحالية تتحقق من المنشأة)، وتُفتح بروابط موقّعة قصيرة العمر فلا رابط عام.
-- لا كتابة مباشرة من الواجهة: الإضافة والإزالة عبر دالتين. الإزالة «منطقية» (يبقى الملف والصف كدليل محاسبي).
-- لا يعدّل جدولًا موجودًا. التراجع: *_rollback.sql
create table if not exists public.gl_doc_attachments (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,
  doc_type text not null,
  doc_id bigint not null,
  kind text not null default 'other',
  file_name text not null,
  file_path text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid,
  remove_reason text,
  constraint gl_doc_attachments_type_check check (doc_type in ('sales_invoice','purchase_invoice','quotation','purchase_order','goods_receipt','delivery_note','goods_issue')),
  constraint gl_doc_attachments_kind_check check (kind in ('supplier_invoice','customer_po','delivery_proof','other')),
  constraint gl_doc_attachments_size_check check (size_bytes is null or (size_bytes > 0 and size_bytes <= 15728640)),
  constraint gl_doc_attachments_path_uniq unique (file_path)
);
create index if not exists gl_doc_attachments_doc_idx on public.gl_doc_attachments (organization_id, doc_type, doc_id) where removed_at is null;

alter table public.gl_doc_attachments enable row level security;
drop policy if exists gl_doc_attachments_sel on public.gl_doc_attachments;
create policy gl_doc_attachments_sel on public.gl_doc_attachments for select to authenticated using (organization_id in (select public.my_organizations()));
drop policy if exists branch_scope on public.gl_doc_attachments;
create policy branch_scope on public.gl_doc_attachments as restrictive for select to authenticated
  using (branch_id is null or (select public.my_branch_scope()) is null or branch_id = any (((select public.my_branch_scope()))::bigint[]));
revoke all on public.gl_doc_attachments from anon, authenticated;
grant select on public.gl_doc_attachments to authenticated;

create or replace function public.gl__doc_table(p_type text) returns text language sql immutable as $$
  select case p_type when 'sales_invoice' then 'gl_sales_invoices' when 'purchase_invoice' then 'gl_purchase_invoices' when 'quotation' then 'gl_sales_quotations' when 'purchase_order' then 'gl_purchase_orders'
                     when 'goods_receipt' then 'gl_goods_receipts' when 'delivery_note' then 'gl_delivery_notes' when 'goods_issue' then 'gl_goods_issues' end;
$$;

-- تسجيل مرفق بعد رفع ملفه إلى التخزين: p_path يجب أن يبدأ بمعرّف المنشأة ثم doc/{النوع}/{المعرّف}/
create or replace function public.gl_doc_attachment_add(p_org bigint, p_type text, p_id bigint, p_kind text, p_path text, p_name text, p_mime text, p_size bigint)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tbl text; v_ok boolean; v_branch bigint; v_new bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  v_tbl := public.gl__doc_table(p_type);
  if v_tbl is null then raise exception 'bad type' using errcode = '23514'; end if;
  if coalesce(p_kind, '') not in ('supplier_invoice', 'customer_po', 'delivery_proof', 'other') then raise exception 'bad kind' using errcode = '23514'; end if;
  if p_path is null or p_path not like (p_org::text || '/doc/' || p_type || '/' || p_id::text || '/%') or p_path like '%..%' then raise exception 'bad path' using errcode = '23514'; end if;
  if p_size is null or p_size <= 0 or p_size > 15728640 then raise exception 'file too large (max 15MB) — الملف كبير (الحد 15MB)' using errcode = '23514'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'file name required' using errcode = '23514'; end if;
  execute format('select true, branch_id from public.%I where id = $1 and organization_id = $2', v_tbl) into v_ok, v_branch using p_id, p_org;
  if v_ok is not true then raise exception 'document not found' using errcode = 'P0002'; end if;
  if v_branch is not null and not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if (select count(*) from public.gl_doc_attachments where organization_id = p_org and doc_type = p_type and doc_id = p_id and removed_at is null) >= 30 then
    raise exception 'too many attachments (max 30) — تجاوزت 30 مرفقًا' using errcode = '23514'; end if;
  insert into public.gl_doc_attachments (organization_id, branch_id, doc_type, doc_id, kind, file_name, file_path, mime_type, size_bytes)
  values (p_org, v_branch, p_type, p_id, p_kind, left(btrim(p_name), 200), p_path, left(p_mime, 100), p_size) returning id into v_new;
  return v_new;
end $$;

-- إزالة منطقية مع سبب (يبقى الملف والصف)
create or replace function public.gl_doc_attachment_remove(p_org bigint, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_branch bigint; v_found boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason required — السبب مطلوب' using errcode = '23514'; end if;
  select true, branch_id into v_found, v_branch from public.gl_doc_attachments where id = p_id and organization_id = p_org and removed_at is null;
  if v_found is not true then raise exception 'attachment not found' using errcode = 'P0002'; end if;
  if v_branch is not null and not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  update public.gl_doc_attachments set removed_at = now(), removed_by = auth.uid(), remove_reason = left(btrim(p_reason), 300) where id = p_id;
end $$;

revoke all on function public.gl_doc_attachment_add(bigint, text, bigint, text, text, text, text, bigint) from public, anon;
revoke all on function public.gl_doc_attachment_remove(bigint, bigint, text) from public, anon;
revoke all on function public.gl__doc_table(text) from public, anon;
grant execute on function public.gl_doc_attachment_add(bigint, text, bigint, text, text, text, text, bigint) to authenticated;
grant execute on function public.gl_doc_attachment_remove(bigint, bigint, text) to authenticated;
