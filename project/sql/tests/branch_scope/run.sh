#!/bin/bash
U=(x 00000000-0000-0000-0000-0000000000a1 00000000-0000-0000-0000-0000000000a2 00000000-0000-0000-0000-0000000000a3 00000000-0000-0000-0000-0000000000a4 00000000-0000-0000-0000-0000000000a5 00000000-0000-0000-0000-0000000000a6 00000000-0000-0000-0000-0000000000a7 00000000-0000-0000-0000-0000000000b1)
pass=0; fail=0
run() { # uid sql -> output (trimmed)
  su postgres -c "psql -qAt -d bs -c \"set role authenticated\" -c \"select set_config('request.jwt.claim.sub','$1',false)\" -c \"$2\"" 2>&1 | grep -v '^authenticated$' | grep -v -E '^[0-9a-f-]{36}$' | tr '\n' ' ' | sed 's/ *$//'
}
t() { # name uid sql expected(substring or exact)
  out=$(run "$2" "$3")
  if [[ "$out" == *"$4"* ]]; then pass=$((pass+1)); echo "PASS  $1"; else fail=$((fail+1)); echo "FAIL  $1  => got: [$out] expected: [$4]"; fi
}
OWN=${U[1]} ADM=${U[2]} GRP=${U[3]} BR1=${U[4]} MUL=${U[5]} NOB=${U[6]} MGR=${U[7]} OTH=${U[8]}
Q_INV="select string_agg(branch_id::text, ',' order by branch_id) from gl_sales_invoices"
t "موظف فرع 1 يرى فواتير فرعه فقط"            $BR1 "$Q_INV" "1"
t "  ولا يرى فرع 2"                           $BR1 "select count(*) from gl_sales_invoices where branch_id<>1" "0"
t "المالك يرى فروع منشأته (1,2,3) فقط"        $OWN "$Q_INV" "1,2,3"
t "مدير المنصة يرى الكل (1,2,3,4)"            $ADM "$Q_INV" "1,2,3,4"
t "موظف المجموعة يرى 1,2,3"                   $GRP "$Q_INV" "1,2,3"
t "موظف متعدد الفروع يرى 1,2 لا 3"            $MUL "$Q_INV" "1,2"
t "  ولا يرى فرع 3"                           $MUL "select count(*) from gl_sales_invoices where branch_id=3" "0"
t "موظف بلا فروع لا يرى شيئًا"                $NOB "select count(*) from gl_sales_invoices" "0"
t "دور آخر (manager) غير مقيَّد: يرى فروع منشأته كلها" $MGR "select count(*) from gl_sales_invoices where branch_id in (1,2,3)" "3"
t "الخزن: موظف فرع 1"                         $BR1 "select string_agg(label,',' order by label) from gl_treasuries" "t1"
t "  ولا خزنة فرع 2"                          $BR1 "select count(*) from gl_treasuries where label<>'t1'" "0"
t "حركة المخزون: فرعه فقط"                    $BR1 "select string_agg(label,',') from gl_stock_moves" "m1"
t "المستودعات: فرعه فقط"                      $BR1 "select string_agg(label,',') from warehouses" "w1"
t "القيود: فرعه فقط، والقيود بلا فرع مخفية"    $BR1 "select count(*) filter (where branch_id is null)||'/'||count(*) from gl_journal_entries" "0/1"
t "سطور القيود: فرعه فقط"                     $BR1 "select count(*) filter (where branch_id is null)||'/'||count(*) filter (where branch_id=1)||'/'||count(*) from gl_journal_lines" "0/2/2"
t "المالك يرى القيد بلا فرع"                  $OWN "select count(*) from gl_journal_entries where branch_id is null" "1"
t "موظف المجموعة يرى القيد بلا فرع"           $GRP "select count(*) from gl_journal_entries where branch_id is null" "1"
t "كتابة مباشرة على فرع آخر ممنوعة (RLS)"      $BR1 "insert into gl_sales_invoices(organization_id,branch_id,label) values (1,2,'x')" "branch_out_of_scope"
t "كتابة مباشرة على فرعه مسموحة"              $BR1 "insert into gl_sales_invoices(organization_id,branch_id,label) values (1,1,'ok') returning branch_id" "1"
t "دالة الترحيل (definer) على فرع آخر ممنوعة"   $BR1 "select post_inv(1,2)" "branch_out_of_scope"
t "دالة الترحيل على فرعه مسموحة"              $BR1 "select post_inv(1,1) > 0" "t"
t "  والقيد الناتج مرئي له"                   $BR1 "select count(*) from gl_journal_entries where branch_id=1" "2"
t "تعديل فرع فاتورته إلى فرع آخر ممنوع"         $BR1 "update gl_sales_invoices set branch_id=2 where label='ok'" "branch_out_of_scope"
t "الترحيل بلا فرع (عام) مسموح لموظف الفرع"     $BR1 "select post_unbranched(1) > 0" "t"
t "  لكنه لا يراه بعدها"                      $BR1 "select count(*) from gl_journal_entries where branch_id is null" "0"
t "المالك يرحّل على أي فرع من منشأته"          $OWN "select post_inv(1,3) > 0" "t"
t "مدير المنصة يرحّل على أي فرع"               $ADM "select post_inv(2,4) > 0" "t"
t "الحذف: موظف فرع 1 لا يحذف فاتورة فرع 2"      $BR1 "delete from gl_sales_invoices where branch_id=2 returning id" ""
t "  والبيانات سليمة"                          $OWN "select count(*) from gl_sales_invoices where branch_id=2" "1"
t "منشأة أخرى: موظف فرع 1 لا يرى فرع 4"        $BR1 "select count(*) from gl_sales_invoices where branch_id=4" "0"
echo "----"; echo "passed=$pass failed=$fail"
# نظام بلا مستخدم (uid=null): غير مقيَّد
out=$(su postgres -c "psql -qAt -d bs -c \"select post_inv(1,3) > 0\"" 2>&1 | tr -d ' \n'); [[ "$out" == "t" ]] && echo "PASS  النظام (بلا مستخدم) غير مقيَّد" || echo "FAIL system: $out"
