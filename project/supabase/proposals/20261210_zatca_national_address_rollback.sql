-- تراجع: يحذف أعمدة العنوان الوطني الجديدة وقيودها فقط. لا يمسّ أي بيانات أخرى.
-- تحذير: يفقد ما أُدخل في هذه الأعمدة. نفّذه يدويًا وبموافقتك فقط.
begin;
alter table public.shops drop constraint if exists shops_building_number_fmt, drop constraint if exists shops_postal_code_fmt;
alter table public.gl_parties drop constraint if exists gl_parties_building_number_fmt, drop constraint if exists gl_parties_postal_code_fmt;
alter table public.shops drop column if exists street_name, drop column if exists building_number, drop column if exists district, drop column if exists postal_code;
alter table public.gl_parties drop column if exists street_name, drop column if exists building_number, drop column if exists district, drop column if exists city, drop column if exists postal_code;
commit;
