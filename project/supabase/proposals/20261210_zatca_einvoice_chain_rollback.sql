-- تراجع: يحذف جدول الفواتير الإلكترونية والدالة. تحذير: يفقد سجل الإصدار والهاشات وقد يكسر سلسلة ICV/PIH؛ لا تُنفّذه بعد أي إرسال فعلي للهيئة.
begin;
drop function if exists public.einvoice_next_in_chain(bigint, bigint);
drop table if exists public.einvoice_documents;
commit;
