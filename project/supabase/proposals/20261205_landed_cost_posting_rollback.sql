-- تراجع عن إنشاء الجداول/الدوال فقط. لا يعكس أي قيد أو تكلفة رُحِّلت (يُصحَّح بقيد يدوي).
drop function if exists public.post_landed_cost(bigint, jsonb);
drop function if exists public.lc_allocate(numeric[], numeric);
drop table if exists public.gl_landed_costs;
