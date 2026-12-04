-- تراجع عن مقترح التحويل المخزني بين الفروع (يُنفَّذ فقط إن لم تُنشأ تحويلات؛ وإلا ستُفقد سجلاتها).
drop function if exists public.send_branch_transfer(bigint, jsonb);
drop function if exists public.receive_branch_transfer(bigint, bigint);
drop function if exists public.cancel_branch_transfer(bigint, bigint);
drop table if exists public.branch_stock_transfer_items;
drop table if exists public.branch_stock_transfers;
