-- تراجع عن 20261203_gl_taxes.sql (يحذف جدول الضرائب الجديد فقط؛ القيود المحفوظة أسطر عادية ولا تعتمد عليه).
drop table if exists public.gl_taxes;
drop function if exists public.gl_taxes_guard();
