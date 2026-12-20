-- 20261224_zatca_units_branch_read.sql — يسمح لمستخدمي الفرع (الكاشير) بقراءة وحدة فرعهم (أعمدة غير سرية فقط).
-- لازم لأن الواجهة تسأل «هل الفرع مفعّل؟» عند الطباعة، والدالة الخادمية تتحقق أن المستخدم يرى الوحدة. لا يمنح أي كتابة ولا يكشف الأسرار (منع الأعمدة قائم).
-- التراجع: 20261224_zatca_units_branch_read_rollback.sql — لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
drop policy if exists zatca_units_read on public.zatca_units;
create policy zatca_units_read on public.zatca_units for select to authenticated using (
  exists (select 1 from public.organizations o where o.id = zatca_units.organization_id and o.owner_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = zatca_units.organization_id and m.user_id = auth.uid())
  or exists (select 1 from public.user_branches ub where ub.user_id = auth.uid() and ub.branch_id = zatca_units.branch_id)
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin)
);
