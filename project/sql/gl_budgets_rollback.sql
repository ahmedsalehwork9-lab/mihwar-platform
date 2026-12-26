-- تراجع الموازنات: يحذف الجدول والدالة الجديدين فقط (تضيع الموازنات المدخلة؛ لا أثر على القيود أو الأرصدة).
drop function if exists public.gl_budget_save(bigint, int, jsonb);
drop table if exists public.gl_budgets;
