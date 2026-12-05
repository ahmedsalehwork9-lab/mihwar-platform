-- Rollback لمقترح إعادة القيد إلى مسودة: يزيل الدالة فقط. لا يمسّ أي قيد ولا يحذف سجل التدقيق.
begin;
drop function if exists public.gl_journal_return_to_draft(bigint, text);
commit;
