# تراجع v371 (قراءة الفواتير بالذكاء الاصطناعي على الخادم)
- الواجهة: `git revert` لدمج الفرع feat/invoice-ai-server (يعيد invoiceReadApi.ts والحوار لحالة v370).
- الدالة: احذف `invoice-extract` من Supabase (Edge Functions) واحذف السر `INVOICE_AI_KEY` (و`INVOICE_AI_MODEL` إن ضُبط).
- لا SQL ولا migration في هذه الخطوة؛ الموافقة محفوظة في localStorage فقط (مفتاح mihwar_ai_consent_org_<id>).
