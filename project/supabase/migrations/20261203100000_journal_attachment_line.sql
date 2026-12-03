-- مرفقات مستقلة لكل سطر في القيد اليومي.
-- يضيف عمودًا اختياريًا line_no (ترتيب السطر داخل القيد، يبدأ من 1). القيمة NULL = مرفق عام على القيد (السلوك الحالي).
-- لا يغيّر أي صف موجود ولا سياسات RLS ولا يحذف شيئًا. آمن للتطبيق أكثر من مرة.
alter table public.gl_journal_attachments
  add column if not exists line_no integer;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gl_journal_attachments_line_no_chk') then
    alter table public.gl_journal_attachments
      add constraint gl_journal_attachments_line_no_chk check (line_no is null or line_no >= 1);
  end if;
end $$;

create index if not exists gl_journal_attachments_entry_line_idx
  on public.gl_journal_attachments (entry_id, line_no);
