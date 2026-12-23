-- تراجع عزل الفروع للأصول والمدفوعات المقدّمة والقيود المتكررة (يعيد الحال لسياسات المنشأة فقط).
begin;
do $$
declare t text;
begin
  foreach t in array array['gl_assets', 'gl_prepaid', 'gl_journal_recurring'] loop
    execute format('drop trigger if exists trg_branch_scope on public.%I', t);
    execute format('drop policy if exists branch_scope on public.%I', t);
  end loop;
end $$;
commit;
