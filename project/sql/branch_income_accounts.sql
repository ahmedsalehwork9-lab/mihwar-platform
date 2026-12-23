-- =============================================================
-- فصل عناصر قائمة الدخل لكل فرع (إيراد / مردودات / تكلفة مبيعات / مخزون) — للمراجعة، لم يُنفَّذ.
-- إضافات فقط: حسابات جديدة + ربط الفروع + تعبئة branch_id الفارغ. لا حذف، ولا تعديل لأي قيد أو حركة تاريخية.
-- الدليل يبقى مشتركًا؛ الفصل في الربط التلقائي (gl_account_map) وفي branch_id على الحساب.
-- يعمل على المنشأة 1 (مؤسسة سما السابعة): دلة 73 · الثقبة 72 · الخضرية 80.
-- Idempotent: يمكن إعادة تشغيله بأمان.
-- =============================================================
begin;

-- 1) حسابات جديدة لكل فرع (لا تُنشأ إن وُجد الكود)
insert into public.gl_accounts (organization_id, code, name, type, is_group, is_active, parent_id, branch_id)
select 1, v.code, v.name, v.type, false, true,
       (select id from public.gl_accounts p where p.organization_id = 1 and p.code = v.parent),
       v.branch
from (values
  ('4105', 'مردودات مبيعات دلة',      'revenue', '4',  73),
  ('4106', 'مردودات مبيعات الثقبة',   'revenue', '4',  72),
  ('4107', 'مردودات مبيعات الخضرية',  'revenue', '4',  80),
  ('5103', 'تكلفة مبيعات دلة',        'expense', '51', 73),
  ('5104', 'تكلفة مبيعات الثقبة',     'expense', '51', 72),
  ('5105', 'تكلفة مبيعات الخضرية',    'expense', '51', 80)
) as v(code, name, type, parent, branch)
where exists (select 1 from public.shops s where s.id = v.branch)
  and not exists (select 1 from public.gl_accounts a where a.organization_id = 1 and a.code = v.code);

-- 2) ربط الحسابات القائمة بفروعها (فقط حيث branch_id فارغ)
update public.gl_accounts a set branch_id = v.branch
from (values ('4101', 73), ('4102', 72), ('4103', 80), ('110401', 73), ('110403', 72), ('110402', 80)) as v(code, branch)
where a.organization_id = 1 and a.code = v.code and a.branch_id is null
  and exists (select 1 from public.shops s where s.id = v.branch);

-- 3) ربط الفروع في gl_account_map (يُضاف فقط ما لا يوجد؛ صف الفرع يتفوّق على صف المنشأة)
insert into public.gl_account_map (organization_id, branch_id, role, account_id)
select 1, v.branch, v.role, a.id
from (values
  (73, 'revenue',   '4101'), (72, 'revenue',   '4102'), (80, 'revenue',   '4103'),
  (73, 'inventory', '110401'), (72, 'inventory', '110403'), (80, 'inventory', '110402'),
  (73, 'cogs', '5103'), (72, 'cogs', '5104'), (80, 'cogs', '5105')
) as v(branch, role, code)
join public.gl_accounts a on a.organization_id = 1 and a.code = v.code
where exists (select 1 from public.shops s where s.id = v.branch)
  and not exists (select 1 from public.gl_account_map m where m.organization_id = 1 and m.branch_id = v.branch and m.role = v.role);

-- 4) دلة: صف ربط تكلفة المبيعات القائم كان 5101 (مشتركة) — يتحول إلى 5103 ليُفصل عن بقية الفروع.
--    ربط فقط؛ القيود السابقة على 5101 تبقى كما هي (3 سطور بمبلغ 3.00).
update public.gl_account_map m set account_id = (select id from public.gl_accounts where organization_id = 1 and code = '5103')
where m.organization_id = 1 and m.branch_id = 73 and m.role = 'cogs'
  and m.account_id = (select id from public.gl_accounts where organization_id = 1 and code = '5101')
  and exists (select 1 from public.gl_accounts where organization_id = 1 and code = '5103');

commit;
