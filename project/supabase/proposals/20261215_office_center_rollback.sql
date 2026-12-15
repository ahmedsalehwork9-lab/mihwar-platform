-- تراجع مركز المكتب. ⚠️ يحذف بيانات المكتب المُدخلة.
drop function if exists public.office_log_access(bigint, text);
drop table if exists public.office_access_log;
drop table if exists public.office_items;
drop function if exists public.office_touch();
