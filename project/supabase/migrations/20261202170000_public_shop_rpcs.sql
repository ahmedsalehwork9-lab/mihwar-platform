-- =============================================================
-- دوال عامة محدودة الأعمدة لصفحة المنشأة العامة وصفحة التحقق من الفاتورة.
-- إضافية فقط؛ تُطبَّق قبل تضييق سياسة shops حتى لا تنكسر الصفحتان.
-- =============================================================
create or replace function public.get_public_shop(p_slug text default null, p_id bigint default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select id, shop_name, phone, whatsapp, google_maps_url, logo_url, visibility_mode, default_margin_percent, slug
      from shops
     where is_active = true
       and ((p_slug is not null and slug = p_slug) or (p_slug is null and p_id is not null and id = p_id))
     limit 1) x;
$$;

create or replace function public.get_order_public_shops(p_order bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'from_shop', (select to_jsonb(s) from (select shop_name, logo_url, whatsapp, city, commercial_registration, website from shops where id = o.from_shop_id) s),
    'to_shop',   (select to_jsonb(s) from (select shop_name, logo_url, whatsapp, city, commercial_registration, website from shops where id = o.to_shop_id) s))
  from orders o where o.id = p_order;
$$;

revoke all on function public.get_public_shop(text, bigint), public.get_order_public_shops(bigint) from public;
grant execute on function public.get_public_shop(text, bigint), public.get_order_public_shops(bigint) to anon, authenticated;
