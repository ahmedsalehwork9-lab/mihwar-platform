-- تراجع حد الائتمان. ⚠️ يحذف الحدود المُدخلة.
alter table public.gl_parties drop constraint if exists gl_parties_credit_limit_nonneg;
alter table public.gl_parties drop column if exists credit_limit;
