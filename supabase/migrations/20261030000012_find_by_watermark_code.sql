-- ============================================================================
-- البحث عن مستخدم بالرمز الظاهر في العلامة المائية (أول 8 أحرف من معرّفه)،
-- لمعرفة من سرّب فيديو مصوَّرًا.
-- ============================================================================
create or replace function public.admin_list_users(p_search text default null, p_limit integer default 50)
returns table (
  id uuid, full_name text, email text, account_type public.account_type,
  is_admin boolean, suspended_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := btrim(coalesce(p_search, ''));
begin
  perform public.require_admin();
  return query
  select p.id, p.full_name, u.email::text, p.account_type,
         exists (select 1 from public.platform_admins a where a.user_id = p.id),
         p.suspended_at, p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where v_q = ''
     or p.full_name ilike '%' || v_q || '%'
     or u.email ilike '%' || v_q || '%'
     or (v_q ~* '^[0-9a-f]{8}$' and p.id::text like lower(v_q) || '%')   -- watermark code
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function public.admin_list_users(text, integer) from public, anon;
grant execute on function public.admin_list_users(text, integer) to authenticated;
