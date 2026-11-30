-- يعيد post_pos_invoice إلى نسخة «قيد لكل فاتورة» (20261130_offline_pos.sql). الورديات التي لها قيد مجمّع تبقى بياناتها كما هي.
-- نفّذ محتوى 20261130_offline_pos.sql مرة أخرى (create or replace) ثم:
drop function if exists public._pos_add_line(bigint,bigint,bigint,bigint,numeric,numeric);
-- العمود sales_entry_id يبقى (لا حذف بيانات).
