-- تراجع: يحذف الدالة الجديدة فقط (لا يمس أي بيانات). الفواتير التي رُحِّلت بها تبقى كما هي.
drop function if exists public.post_pos_invoice(bigint, jsonb);
