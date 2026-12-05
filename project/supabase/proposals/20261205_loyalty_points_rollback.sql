-- تراجع عن مقترح نقاط الولاء (يحذف الجداول والدوال الجديدة فقط)
drop function if exists public.loyalty_redeem(bigint,bigint,bigint,int);
drop function if exists public.loyalty_earn(bigint,bigint,bigint,numeric);
drop function if exists public.loyalty_balance(bigint,bigint);
drop table if exists public.loyalty_ledger;
drop table if exists public.loyalty_settings;
