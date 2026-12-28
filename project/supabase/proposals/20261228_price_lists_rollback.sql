-- تراجع قوائم الأسعار: يزيل كائنات القوائم فقط (لا يمس أي مستند أو جدول محاسبي).
drop function if exists public.gl_price_list_save(bigint, jsonb);
drop function if exists public.gl_price_list_delete(bigint, bigint);
drop table if exists public.gl_price_list_rules;
drop table if exists public.gl_price_lists;
