-- تراجع ترحيل طلبات إعادة الطلب (20261223120000_reorder_requests.sql). يحذف جدول الطلبات ودوالها فقط؛ لا يمسّ أي بيانات محاسبية.
-- تنبيه: يحذف الطلبات المسجّلة. سجلات التدقيق (gl_journal_audit) تبقى كما هي.
drop function if exists public.gl_reorder_request_cancel(bigint, bigint, text);
drop function if exists public.gl_reorder_request_decide(bigint, bigint, text, text);
drop function if exists public.gl_reorder_request_create(bigint, bigint, jsonb, text);
drop table if exists public.gl_reorder_requests;
drop function if exists public.gl__reorder_branch_ok(bigint);
