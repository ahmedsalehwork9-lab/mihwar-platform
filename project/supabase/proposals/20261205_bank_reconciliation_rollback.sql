-- تراجع التسوية البنكية (يحذف جداول المطابقة فقط؛ لا يمس القيود).
drop function if exists public.delete_bank_statement(bigint, bigint);
drop function if exists public.set_bank_statement_status(bigint, bigint, text);
drop function if exists public.unmatch_bank_line(bigint, bigint);
drop function if exists public.match_bank_line(bigint, bigint, bigint);
drop function if exists public.import_bank_statement(bigint, jsonb);
drop table if exists public.bank_statement_lines;
drop table if exists public.bank_statements;
