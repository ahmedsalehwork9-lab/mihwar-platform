-- تراجع: يعيد دالة الاستلام ذات المعاملين (من الملف applied_20261204_branch_stock_transfers.sql) ويحذف العمودين.
drop function if exists public.receive_branch_transfer(bigint, bigint, jsonb);
-- أعد تنفيذ تعريف receive_branch_transfer(bigint, bigint) من applied_20261204_branch_stock_transfers.sql ثم:
alter table public.branch_stock_transfers drop column if exists received_total;
alter table public.branch_stock_transfer_items drop column if exists received_qty;
