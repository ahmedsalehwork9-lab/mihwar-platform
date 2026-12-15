-- حد ائتمان العميل: عمود اختياري على gl_parties (null = بلا حد).
-- ✅ طُبّق على القاعدة الحقيقية بموافقة صريحة (2026-12-15) وتم التحقق: العمود numeric(14,2) والقيد موجودان.
alter table public.gl_parties add column if not exists credit_limit numeric(14,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gl_parties_credit_limit_nonneg') then
    alter table public.gl_parties add constraint gl_parties_credit_limit_nonneg check (credit_limit is null or credit_limit >= 0);
  end if;
end $$;
