-- تراجع فصل عناصر قائمة الدخل: يعيد الربط القديم ويزيل الحسابات الجديدة إن لم تُستخدم.
begin;
update public.gl_account_map m set account_id = (select id from public.gl_accounts where organization_id = 1 and code = '5101')
where m.organization_id = 1 and m.branch_id = 73 and m.role = 'cogs'
  and m.account_id = (select id from public.gl_accounts where organization_id = 1 and code = '5103');
delete from public.gl_account_map m using public.gl_accounts a
 where m.account_id = a.id and a.organization_id = 1 and m.organization_id = 1
   and ((m.role = 'revenue' and m.branch_id in (72, 73, 80) and a.code in ('4101', '4102', '4103'))
     or (m.role = 'inventory' and m.branch_id in (72, 80) and a.code in ('110403', '110402'))
     or (m.role = 'cogs' and m.branch_id in (72, 80) and a.code in ('5104', '5105')));
-- الحسابات الجديدة تُحذف فقط إن لم يُرحَّل عليها شيء (لا حذف لبيانات محاسبية)
delete from public.gl_accounts a where a.organization_id = 1 and a.code in ('4105','4106','4107','5103','5104','5105')
  and not exists (select 1 from public.gl_journal_lines l where l.account_id = a.id)
  and not exists (select 1 from public.gl_account_map m where m.account_id = a.id);
update public.gl_accounts set branch_id = null where organization_id = 1 and code in ('4101','4102','4103','110401','110402','110403');
commit;
