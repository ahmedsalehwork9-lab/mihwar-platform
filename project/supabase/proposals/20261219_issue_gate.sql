-- بوابة إصدار على مستوى القاعدة (ZATCA م1): تمنع إدراج فاتورة/مرتجع مرحَّل ببيانات إلزامية ناقصة.
-- تقرأ لقطة الإصدار التي يبنيها trg_issue_stamp في الخادم (لا تثق بالعميل). تعمل فقط لمنشأة دولتها SA.
-- ⚠ بعد التطبيق: أي منشأة سعودية بلا رقم ضريبي صحيح لن تُصدر فواتير — املأ الأرقام أولًا.
-- لم تُطبَّق. تتطلب 20261218_issued_documents_lock.sql (المطبّق).
create or replace function public.trg_issue_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare s jsonb := new.issue_snapshot->'seller'; b jsonb := new.issue_snapshot->'buyer'; bt text;
begin
  if new.status is distinct from 'posted' or s is null or upper(coalesce(s->>'country','')) <> 'SA' then return new; end if;
  if coalesce(trim(s->>'name'), '') = '' or s->>'name' !~ '[\u0600-\u06FF]' then
    raise exception 'ISSUE_GATE: seller name (Arabic) is required' using errcode = 'check_violation'; end if;
  if coalesce(s->>'tax_number', '') !~ '^3[0-9]{13}3$' then
    raise exception 'ISSUE_GATE: seller VAT number is missing or invalid' using errcode = 'check_violation'; end if;
  bt := trim(coalesce(b->>'tax_number', ''));
  if bt <> '' then  -- فاتورة قياسية: مشتري مُعرَّف
    if bt !~ '^3[0-9]{13}3$' then raise exception 'ISSUE_GATE: buyer VAT number is invalid' using errcode = 'check_violation'; end if;
    if coalesce(trim(b->>'name'), '') = '' or coalesce(trim(concat_ws('', b->>'address', b->>'city')), '') = '' then
      raise exception 'ISSUE_GATE: standard invoice requires buyer name and address' using errcode = 'check_violation'; end if;
    if coalesce(trim(s->>'address'), '') = '' then raise exception 'ISSUE_GATE: standard invoice requires seller address' using errcode = 'check_violation'; end if;
  end if;
  return new;
end $$;
revoke all on function public.trg_issue_gate() from public, anon, authenticated;
drop trigger if exists trg_zz_issue_gate on public.gl_sales_invoices;
create trigger trg_zz_issue_gate before insert on public.gl_sales_invoices for each row execute function public.trg_issue_gate();
drop trigger if exists trg_zz_issue_gate on public.gl_sales_returns;
create trigger trg_zz_issue_gate before insert on public.gl_sales_returns for each row execute function public.trg_issue_gate();
