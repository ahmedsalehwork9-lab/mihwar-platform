-- تراجع ميزات الشركة: يزيل الدالة والعمود فقط (لا يمس أي بيانات أخرى).
drop function if exists public.gl_org_feature_set(bigint, text, boolean);
alter table public.organizations drop constraint if exists organizations_features_obj_chk;
alter table public.organizations drop column if exists features;
