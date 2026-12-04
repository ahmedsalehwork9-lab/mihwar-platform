drop function if exists public.cancel_installment_plan(bigint, bigint);
drop function if exists public.void_installment_payment(bigint, bigint);
drop function if exists public.record_installment_payment(bigint, bigint, numeric, date, text);
drop function if exists public.create_installment_plan(bigint, jsonb);
drop table if exists public.installment_payments;
drop table if exists public.installments;
drop table if exists public.installment_plans;
