-- تراجع عن 20261203_prepaid_expenses.sql. تنبيه: القيود المُرحَّلة سابقًا تبقى في دفتر اليومية (أسطر عادية)؛ هذا يحذف سجلات التوزيع فقط.
drop table if exists public.gl_prepaid_periods;
drop table if exists public.gl_prepaid;
drop function if exists public.gl_prepaid_periods_guard();
drop function if exists public.gl_prepaid_guard();
