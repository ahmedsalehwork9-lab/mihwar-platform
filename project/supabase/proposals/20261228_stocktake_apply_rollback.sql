-- تراجع اعتماد الجرد الذري: يحذف الدالة فقط، وترجع الواجهة تلقائيًا للطريقة السابقة. لا أثر على أي بيانات.
drop function if exists public.gl_stocktake_apply(bigint, jsonb);
