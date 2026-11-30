-- يزيل الدالتين فقط. جدول النسخ الاحتياطي trial_reset_backups يبقى (لا نفقد الاسترجاع).
drop function if exists public.admin_trial_reset(bigint, text);
drop function if exists public.admin_trial_reset_preview(bigint);
