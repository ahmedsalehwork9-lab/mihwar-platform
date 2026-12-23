# اختبار عزل الفروع على Postgres محلي (لا يمس أي قاعدة حقيقية)
قاعدة تجريبية باسم `bs` فيها جداول مختصرة بنفس أسماء الحقيقية ومستخدمون وهميون (مالك، مدير منصة، موظف مجموعة، موظف فرع، متعدد الفروع…).
1. `createdb bs && psql -d bs -f setup.sql`
2. `psql -d bs -f ../../../supabase/migrations/20261223160000_branch_scope.sql`
3. `./run.sh` (يتوقع 30 نجاحًا + «النظام غير مقيَّد»). يفترض تشغيل psql بصلاحية postgres.
4. التراجع: `psql -d bs -f ../../branch_scope_rollback.sql`
