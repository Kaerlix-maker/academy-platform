-- ============================================================================
-- إعدادات الدفع وأدوات لوحة الإدارة
-- ============================================================================

-- Where students send BaridiMob / CCP transfers. Set by the admin; shown to
-- every logged-in user on the payment screen.
alter table public.platform_settings
  add column payee_name text check (char_length(payee_name) <= 100),
  add column baridimob_rip text check (baridimob_rip ~ '^[0-9]{20}$'),
  add column ccp_account text check (char_length(ccp_account) <= 40);

create function public.update_payment_details(p_name text, p_rip text, p_ccp text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings
     set payee_name = nullif(btrim(coalesce(p_name, '')), ''),
         baridimob_rip = nullif(regexp_replace(coalesce(p_rip, ''), '\s', '', 'g'), ''),
         ccp_account = nullif(btrim(coalesce(p_ccp, '')), '')
   where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.payment_details', jsonb_build_object('rip', p_rip, 'ccp', p_ccp));
end $$;

-- Users with their email (emails live in auth.users, invisible to RLS).
create function public.admin_list_users(p_search text default null, p_limit integer default 50)
returns table (
  id uuid, full_name text, email text, account_type public.account_type,
  is_admin boolean, suspended_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
  select p.id, p.full_name, u.email::text, p.account_type,
         exists (select 1 from public.platform_admins a where a.user_id = p.id),
         p.suspended_at, p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p_search is null or btrim(p_search) = ''
     or p.full_name ilike '%' || btrim(p_search) || '%'
     or u.email ilike '%' || btrim(p_search) || '%'
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

-- One row per academy owner who has earned anything or been paid anything.
create function public.admin_teacher_balances()
returns table (teacher_id uuid, full_name text, academy_name text,
               earned_dzd bigint, paid_out_dzd bigint, balance_dzd bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
  with e as (
    select x.teacher_id, sum(x.teacher_share_dzd)::bigint v
    from public.payments x where x.status = 'confirmed' group by x.teacher_id
  ), o as (
    select y.teacher_id, sum(y.amount_dzd)::bigint v
    from public.teacher_payouts y group by y.teacher_id
  )
  select p.id, p.full_name, a.name,
         coalesce(e.v, 0), coalesce(o.v, 0), coalesce(e.v, 0) - coalesce(o.v, 0)
  from public.profiles p
  left join public.academies a on a.owner_id = p.id
  left join e on e.teacher_id = p.id
  left join o on o.teacher_id = p.id
  where e.v is not null or o.v is not null
  order by coalesce(e.v, 0) - coalesce(o.v, 0) desc;
end $$;

create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := public.current_period();
begin
  perform public.require_admin();
  return jsonb_build_object(
    'pending_payments', (select count(*) from public.payments where status = 'pending'),
    'month_platform_dzd', (select coalesce(sum(platform_fee_dzd), 0) from public.payments
                           where status = 'confirmed' and period_month = v_month),
    'month_volume_dzd', (select coalesce(sum(amount_dzd), 0) from public.payments
                         where status = 'confirmed' and period_month = v_month),
    'total_platform_dzd', (select coalesce(sum(platform_fee_dzd), 0) from public.payments where status = 'confirmed'),
    'owed_to_teachers_dzd', (select coalesce(sum(teacher_share_dzd), 0) from public.payments where status = 'confirmed')
                          - (select coalesce(sum(amount_dzd), 0) from public.teacher_payouts),
    'teachers', (select count(*) from public.profiles where account_type = 'teacher'),
    'students', (select count(*) from public.profiles where account_type = 'student'),
    'academies', (select count(*) from public.academies),
    'classes', (select count(*) from public.classes where not is_archived),
    'paying_students_month', (select count(distinct student_id) from public.payments
                              where status = 'confirmed' and period_month = v_month)
  );
end $$;

revoke all on function public.update_payment_details(text, text, text), public.admin_list_users(text, integer),
  public.admin_teacher_balances(), public.admin_overview() from public, anon;
grant execute on function public.update_payment_details(text, text, text), public.admin_list_users(text, integer),
  public.admin_teacher_balances(), public.admin_overview() to authenticated;
