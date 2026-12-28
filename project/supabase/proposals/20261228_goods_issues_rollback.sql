-- تراجع سند الإخراج: يحذف الدالتين والجدولين الجديدين فقط. تنبيه: لا يعكس الحركات التي تمت بالفعل على المخزون والقيود.
-- نفّذه فقط إذا لم تُسجَّل سندات؛ وإلا ألغِ السندات من الواجهة أولًا.
drop function if exists public.gl_goods_issue_cancel(bigint, bigint, text);
drop function if exists public.gl_goods_issue_create(bigint, jsonb);
drop table if exists public.gl_goods_issue_items;
drop table if exists public.gl_goods_issues;
