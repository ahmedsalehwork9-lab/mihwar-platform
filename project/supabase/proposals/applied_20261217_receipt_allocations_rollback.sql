-- تراجع: يحذف الدالتين وجدول الربط الجديد فقط (لا يمس الفواتير ولا القيود).
drop function if exists public.allocate_receipt(bigint, bigint, bigint, numeric);
drop function if exists public.void_receipt_allocation(bigint);
drop table if exists public.gl_receipt_allocations;
