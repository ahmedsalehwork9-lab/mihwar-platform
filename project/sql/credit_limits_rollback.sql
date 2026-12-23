-- تراجع «سقف البيع الآجل»: يحذف المشغّل والدوال. يُبقي الجدول gl_user_limits (سجل السقوف)؛ احذفه يدويًا إن أردت: drop table public.gl_user_limits;
drop trigger if exists trg_credit_limit on public.gl_sales_invoices;
drop function if exists public.gl__enforce_credit_limit();
drop function if exists public.gl_set_credit_limit(bigint, uuid, numeric);
drop function if exists public.my_credit_limit(bigint);
drop function if exists public.gl__effective_credit_limit(bigint, uuid);
