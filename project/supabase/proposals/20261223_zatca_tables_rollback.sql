-- تراجع 20261223_zatca_tables.sql — يحذف الجداول الجديدة فقط (لا تمس أي جدول قائم). لا يُنفَّذ إلا بموافقة صريحة.
drop function if exists public.zatca_mark_result(bigint, text, jsonb, int);
drop function if exists public.zatca_commit(bigint, bigint, jsonb);
drop function if exists public.zatca_vault_get(uuid);
drop function if exists public.zatca_vault_put(text, text);
drop table if exists public.zatca_documents;
drop function if exists public.trg_zatca_doc_immutable();
drop table if exists public.zatca_units;
