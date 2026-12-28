-- تراجع توافق المركبات: يزيل كائنات التوافق فقط (لا يمس الأصناف ولا أي مستند).
drop function if exists public.gl_fitment_set(bigint, text, jsonb);
drop function if exists public.gl_fitment_import(bigint, jsonb);
drop function if exists public.gl__fitment_guard(bigint);
drop table if exists public.gl_item_fitment;
