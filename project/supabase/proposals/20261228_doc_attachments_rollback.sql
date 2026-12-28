-- تراجع مرفقات المستندات: يحذف الدالتين وجدول الفهرس. ملفات التخزين لا تُحذف (تبقى في الحاوية الخاصة) ويُفقد ربطها بالمستندات.
drop function if exists public.gl_doc_attachment_add(bigint, text, bigint, text, text, text, text, bigint);
drop function if exists public.gl_doc_attachment_remove(bigint, bigint, text);
drop table if exists public.gl_doc_attachments;
drop function if exists public.gl__doc_table(text);
