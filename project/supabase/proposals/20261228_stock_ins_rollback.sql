-- تراجع سند الإدخال: يزيل الدالتين والجدولين فقط. لا يلمس المخزون ولا القيود ولا سجل التكلفة التي ولّدها أي سند سبق ترحيله.
drop function if exists public.gl_stock_in_cancel(bigint, bigint, text);
drop function if exists public.gl_stock_in_create(bigint, jsonb);
drop table if exists public.gl_stock_in_items;
drop table if exists public.gl_stock_ins;
