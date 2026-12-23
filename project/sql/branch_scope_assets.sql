-- =============================================================
-- عزل الفروع للأصول الثابتة والمدفوعات المقدّمة والقيود المتكررة — للمراجعة، لم يُنفَّذ.
-- يكمل branch_scope (v291): نفس الدوال my_branch_scope()/enforce_branch_scope. لا حذف ولا تعديل لأي صف.
-- أثر ذلك: موظف الفرع المقيَّد يرى صفوف فرعه فقط؛ الصفوف بلا فرع (كلها اليوم: 3 أصول، مدفوعة مقدّمة، قيد متكرر)
-- تبقى ظاهرة للمالك ومستخدمي المنشأة ومدير المنصة، وتُخفى عن موظف فرع مقيَّد.
-- Idempotent.
-- =============================================================
begin;

do $$
declare t text;
begin
  foreach t in array array['gl_assets', 'gl_prepaid', 'gl_journal_recurring'] loop
    execute format('drop policy if exists branch_scope on public.%I', t);
    execute format($p$create policy branch_scope on public.%I as restrictive for all to authenticated
      using (((select public.my_branch_scope()) is null) or (branch_id = any(((select public.my_branch_scope()))::bigint[])))
      with check (((select public.my_branch_scope()) is null) or (branch_id is null) or (branch_id = any(((select public.my_branch_scope()))::bigint[])))$p$, t);
    execute format('drop trigger if exists trg_branch_scope on public.%I', t);
    execute format('create trigger trg_branch_scope before insert or update of branch_id on public.%I for each row execute function public.enforce_branch_scope()', t);
  end loop;
end $$;

commit;
