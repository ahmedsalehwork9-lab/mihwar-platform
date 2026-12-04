-- تراجع عن مقترح org_bank_accounts (يحذف جدولًا جديدًا فارغًا عمليًا وعمودًا اختياريًا فقط).
alter table public.gl_sales_quotations drop column if exists extra;
drop table if exists public.org_bank_accounts;
