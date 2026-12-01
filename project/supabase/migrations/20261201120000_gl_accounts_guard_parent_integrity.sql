-- حارس سلامة شجرة الحسابات: نفس المنشأة، لا أب لنفسه، نوع مطابق للأب، لا دورات.
-- يعمل فقط عند إدراج حساب أو تغيير parent_id/type/organization_id، فلا يمسّ الصفوف القديمة.
create or replace function public.gl_accounts_guard() returns trigger language plpgsql set search_path=public as $f$
declare par record; cur bigint; n int := 0;
begin
  if new.parent_id is null then return new; end if;
  if new.id is not null and new.parent_id = new.id then raise exception 'gl_accounts: الحساب لا يكون أبًا لنفسه' using errcode='23514'; end if;
  select id, organization_id, type, parent_id into par from gl_accounts where id = new.parent_id;
  if not found then raise exception 'gl_accounts: الأب غير موجود' using errcode='23503'; end if;
  if par.organization_id <> new.organization_id then raise exception 'gl_accounts: الأب من منشأة أخرى' using errcode='23514'; end if;
  if par.type <> new.type then raise exception 'gl_accounts: نوع الحساب (%) لا يطابق نوع الأب (%)', new.type, par.type using errcode='23514'; end if;
  cur := par.parent_id;
  while cur is not null and n < 60 loop
    if new.id is not null and cur = new.id then raise exception 'gl_accounts: دورة في شجرة الحسابات' using errcode='23514'; end if;
    select parent_id into cur from gl_accounts where id = cur; n := n + 1;
  end loop;
  return new;
end $f$;
drop trigger if exists trg_gl_accounts_guard on public.gl_accounts;
create trigger trg_gl_accounts_guard before insert or update of parent_id, type, organization_id on public.gl_accounts for each row execute function public.gl_accounts_guard();
