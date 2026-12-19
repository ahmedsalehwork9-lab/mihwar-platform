-- إصلاح حالة واحدة: جرد CNT-2026-001 (2026-12-17 19:27) سجّل حركة adjust +10 للصنف 5646 لكن رصيد المنتج بقي 0 بسبب رفض سياسة الأمان الصامت.
-- التحديث محروس: يُنفَّذ فقط إن كان الرصيد الحالي 0 والحركة موجودة (id=61) وبكمية 10. لا يحذف شيئًا ولا يمس القيود.
update public.products p set quantity = 10
where p.id = 5646 and p.quantity = 0
  and exists (select 1 from public.gl_stock_moves m where m.id = 61 and m.product_id = 5646 and m.move_type = 'adjust' and m.qty = 10);
