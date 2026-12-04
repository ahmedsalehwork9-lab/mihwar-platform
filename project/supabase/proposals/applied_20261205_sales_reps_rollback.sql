drop function if exists public.set_sales_rep_active(bigint, bigint, boolean);
drop function if exists public.save_sales_rep(bigint, jsonb);
drop table if exists public.sales_reps;
