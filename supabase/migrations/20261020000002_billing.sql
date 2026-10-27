-- ============================================================================
-- المرحلة 2 (قاعدة البيانات): الاشتراكات الشهرية والمدفوعات وحصص الأساتذة
--
-- Business model (decided 2026-10-20):
--   * Each teacher sets a monthly price per class (in DZD).
--   * The student pays that price through the platform, per calendar month
--     (Algeria time).
--   * The platform keeps a fixed fee per student per month (500 DZD, stored in
--     platform_settings so it can change without a migration); the rest is
--     owed to the teacher, who is paid out by the admin.
--   * Amounts are always computed by the database from the class price and the
--     fee at the time of payment; users never send an amount.
--
-- Payment methods:
--   * baridimob     : student uploads a receipt + transaction number; an admin
--                     confirms or rejects it.
--   * cib_edahabia  : recorded by the server after the payment gateway's
--                     verified webhook (service role only). Not callable by users.
--
-- Access rule (enforced inside is_class_student, so it protects lessons,
-- assignments and files everywhere):
--   an active member has access when ANY of these is true
--     1. a confirmed payment exists for the current month
--     2. they joined less than grace_days ago (time to pay)
--     3. they paid last month and we are within the first grace_days of the month
--     4. they have a pending payment for this month and no rejected one this month
-- ============================================================================

-- ---------------------------------------------------------------- settings
create table public.platform_settings (
  id                boolean primary key default true check (id), -- single row
  platform_fee_dzd  integer not null check (platform_fee_dzd between 0 and 100000),
  grace_days        integer not null check (grace_days between 0 and 15),
  max_price_dzd     integer not null check (max_price_dzd > 0),
  updated_at        timestamptz not null default now()
);
insert into public.platform_settings (platform_fee_dzd, grace_days, max_price_dzd)
values (500, 3, 50000);

create trigger platform_settings_updated_at before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- class price
alter table public.classes add column monthly_price_dzd integer;
update public.classes set monthly_price_dzd = (select platform_fee_dzd from public.platform_settings);
alter table public.classes alter column monthly_price_dzd set not null;

create function public.classes_check_price() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.platform_settings%rowtype;
begin
  select * into s from public.platform_settings;
  if new.monthly_price_dzd < s.platform_fee_dzd then
    raise exception 'monthly price must be at least % DZD', s.platform_fee_dzd using errcode = '23514';
  end if;
  if new.monthly_price_dzd > s.max_price_dzd then
    raise exception 'monthly price must be at most % DZD', s.max_price_dzd using errcode = '23514';
  end if;
  return new;
end $$;

create trigger classes_check_price before insert or update of monthly_price_dzd on public.classes
  for each row execute function public.classes_check_price();

grant insert (monthly_price_dzd), update (monthly_price_dzd) on public.classes to authenticated;

-- ---------------------------------------------------------------- payments
create type public.payment_method as enum ('baridimob', 'cib_edahabia');
create type public.payment_status as enum ('pending', 'confirmed', 'rejected');

create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  student_id         uuid not null references public.profiles(id) on delete restrict,
  class_id           uuid not null references public.classes(id) on delete restrict,
  teacher_id         uuid not null references public.profiles(id) on delete restrict,
  period_month       date not null check (extract(day from period_month) = 1),
  amount_dzd         integer not null check (amount_dzd > 0),
  platform_fee_dzd   integer not null check (platform_fee_dzd >= 0),
  teacher_share_dzd  integer generated always as (amount_dzd - platform_fee_dzd) stored,
  method             public.payment_method not null,
  status             public.payment_status not null default 'pending',
  reference          text check (char_length(reference) between 3 and 100),
  receipt_path       text,
  gateway_payment_id text unique,
  rejection_reason   text check (char_length(rejection_reason) <= 500),
  submitted_at       timestamptz not null default now(),
  reviewed_at        timestamptz,
  reviewed_by        uuid references public.profiles(id),
  check (amount_dzd >= platform_fee_dzd)
);
-- at most one live (pending or confirmed) payment per student, class and month
create unique index payments_one_live_per_month
  on public.payments (student_id, class_id, period_month)
  where status in ('pending', 'confirmed');
create index payments_class_idx on public.payments (class_id, period_month);
create index payments_teacher_idx on public.payments (teacher_id, status);
create index payments_status_idx on public.payments (status, submitted_at);

create table public.teacher_payouts (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles(id) on delete restrict,
  amount_dzd  integer not null check (amount_dzd > 0),
  reference   text not null check (char_length(reference) between 3 and 100),
  note        text check (char_length(note) <= 500),
  paid_at     timestamptz not null default now(),
  created_by  uuid not null references public.profiles(id)
);
create index teacher_payouts_teacher_idx on public.teacher_payouts (teacher_id);

-- Every admin action on money or accounts is logged here (append only).
create table public.admin_audit_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid references public.profiles(id),
  action      text not null,
  target_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- helpers
create function public.current_period() returns date
language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'Africa/Algiers')::date
$$;

create function public.has_paid_access(p_class uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with s as (select grace_days from public.platform_settings),
       p as (select public.current_period() as cur)
  select
    -- 1. paid this month
    exists (select 1 from public.payments x, p
            where x.class_id = p_class and x.student_id = p_student
              and x.period_month = p.cur and x.status = 'confirmed')
    -- 2. recently joined
    or exists (select 1 from public.class_members m, s
               where m.class_id = p_class and m.student_id = p_student
                 and m.joined_at > now() - make_interval(days => s.grace_days))
    -- 3. paid last month, start-of-month grace
    or ((select extract(day from now() at time zone 'Africa/Algiers') from p)
            <= (select grace_days from s)
        and exists (select 1 from public.payments x, p
                    where x.class_id = p_class and x.student_id = p_student
                      and x.period_month = (p.cur - interval '1 month')::date
                      and x.status = 'confirmed'))
    -- 4. payment under review, never rejected this month
    or (exists (select 1 from public.payments x, p
                where x.class_id = p_class and x.student_id = p_student
                  and x.period_month = p.cur and x.status = 'pending')
        and not exists (select 1 from public.payments x, p
                        where x.class_id = p_class and x.student_id = p_student
                          and x.period_month = p.cur and x.status = 'rejected'))
$$;

-- Redefine student access: membership AND paid access.
create or replace function public.is_class_student(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.class_members m
    where m.class_id = p_class
      and m.student_id = public.current_active_user()
      and m.status = 'active'
  ) and public.has_paid_access(p_class, public.current_active_user())
$$;

-- Membership without payment check: lets an unpaid student still see the class
-- card, its teacher, its price and how to pay (but no lessons/assignments/files).
create function public.is_class_member(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.class_members m
    where m.class_id = p_class
      and m.student_id = public.current_active_user()
      and m.status = 'active'
  )
$$;

drop policy classes_select on public.classes;
create policy classes_select on public.classes for select to authenticated
  using (public.is_class_teacher(id) or public.is_class_member(id) or public.is_platform_admin());

-- ---------------------------------------------------------------- RPCs: student
create function public.submit_baridimob_payment(
  p_class uuid, p_period date, p_reference text, p_receipt_path text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class public.classes%rowtype;
  v_teacher uuid;
  v_fee integer;
  v_id uuid;
  v_cur date := public.current_period();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.is_class_member(p_class) then
    raise exception 'not a member of this class' using errcode = '42501';
  end if;
  if p_period is null or p_period <> date_trunc('month', p_period)::date
     or p_period < v_cur or p_period > (v_cur + interval '1 month')::date then
    raise exception 'you can only pay for the current or the next month' using errcode = 'P0001';
  end if;
  if p_reference is null or char_length(btrim(p_reference)) < 3 then
    raise exception 'transaction number is required' using errcode = 'P0001';
  end if;
  if p_receipt_path is null
     or (storage.foldername(p_receipt_path))[1] is distinct from v_uid::text
     or not exists (select 1 from storage.objects o
                    where o.bucket_id = 'payment-receipts' and o.name = p_receipt_path) then
    raise exception 'upload the receipt first' using errcode = 'P0001';
  end if;
  if (select count(*) from public.payments
      where student_id = v_uid and submitted_at > now() - interval '1 day') >= 10 then
    raise exception 'too many payment submissions today' using errcode = 'P0001';
  end if;

  select * into v_class from public.classes where id = p_class;
  select a.owner_id into v_teacher from public.academies a where a.id = v_class.academy_id;
  select platform_fee_dzd into v_fee from public.platform_settings;

  insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd,
                               platform_fee_dzd, method, reference, receipt_path)
  values (v_uid, p_class, v_teacher, p_period, v_class.monthly_price_dzd,
          v_fee, 'baridimob', btrim(p_reference), p_receipt_path)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'a payment for this month is already pending or confirmed' using errcode = 'P0001';
end $$;

-- ---------------------------------------------------------------- RPCs: admin
create function public.require_admin() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return public.current_active_user();
end $$;

create function public.review_payment(p_payment uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public.require_admin();
  v_p public.payments%rowtype;
begin
  select * into v_p from public.payments where id = p_payment for update;
  if not found then
    raise exception 'payment not found' using errcode = 'P0002';
  end if;
  if v_p.status <> 'pending' then
    raise exception 'payment was already reviewed' using errcode = 'P0001';
  end if;
  if not p_approve and (p_reason is null or char_length(btrim(p_reason)) < 3) then
    raise exception 'a rejection reason is required' using errcode = 'P0001';
  end if;
  update public.payments
     set status = case when p_approve then 'confirmed'::public.payment_status
                       else 'rejected'::public.payment_status end,
         rejection_reason = case when p_approve then null else btrim(p_reason) end,
         reviewed_at = now(), reviewed_by = v_admin
   where id = p_payment;
  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_admin, case when p_approve then 'payment.confirm' else 'payment.reject' end, p_payment,
          jsonb_build_object('amount_dzd', v_p.amount_dzd, 'student_id', v_p.student_id, 'reason', p_reason));
end $$;

create function public.teacher_balance(p_teacher uuid)
returns table (earned_dzd bigint, paid_out_dzd bigint, balance_dzd bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_teacher is distinct from public.current_active_user() and not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select e.v, o.v, e.v - o.v from
    (select coalesce(sum(teacher_share_dzd), 0)::bigint v from public.payments
      where teacher_id = p_teacher and status = 'confirmed') e,
    (select coalesce(sum(amount_dzd), 0)::bigint v from public.teacher_payouts
      where teacher_id = p_teacher) o;
end $$;

create function public.record_teacher_payout(p_teacher uuid, p_amount integer, p_reference text, p_note text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public.require_admin();
  v_balance bigint;
  v_id uuid;
begin
  -- serialise payouts per teacher so two admins cannot overdraw concurrently
  perform pg_advisory_xact_lock(hashtext('payout:' || p_teacher::text));
  select balance_dzd into v_balance from public.teacher_balance(p_teacher);
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = 'P0001';
  end if;
  if p_amount > v_balance then
    raise exception 'amount exceeds teacher balance (% DZD)', v_balance using errcode = 'P0001';
  end if;
  insert into public.teacher_payouts (teacher_id, amount_dzd, reference, note, created_by)
  values (p_teacher, p_amount, btrim(p_reference), p_note, v_admin)
  returning id into v_id;
  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_admin, 'payout.record', p_teacher, jsonb_build_object('amount_dzd', p_amount, 'reference', p_reference));
  return v_id;
end $$;

create function public.set_account_suspended(p_user uuid, p_suspended boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  if p_user = v_admin then
    raise exception 'you cannot suspend yourself' using errcode = 'P0001';
  end if;
  update public.profiles
     set suspended_at = case when p_suspended then now() else null end
   where id = p_user;
  if not found then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_admin, case when p_suspended then 'account.suspend' else 'account.unsuspend' end,
          p_user, jsonb_build_object('reason', p_reason));
end $$;

create function public.update_platform_fee(p_fee integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings set platform_fee_dzd = p_fee where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.platform_fee', jsonb_build_object('platform_fee_dzd', p_fee));
end $$;

-- ---------------------------------------------------------------- RPC: payment gateway (server only)
-- Called by the server after it has verified the gateway's webhook signature.
create function public.record_gateway_payment(
  p_gateway_payment_id text, p_student uuid, p_class uuid, p_period date, p_amount_paid integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_class public.classes%rowtype;
  v_teacher uuid;
  v_fee integer;
  v_id uuid;
begin
  select id into v_id from public.payments where gateway_payment_id = p_gateway_payment_id;
  if found then
    return v_id; -- webhook delivered twice: idempotent
  end if;
  select * into v_class from public.classes where id = p_class;
  if not found then
    raise exception 'class not found' using errcode = 'P0002';
  end if;
  if p_amount_paid <> v_class.monthly_price_dzd then
    raise exception 'amount paid (%) does not match class price (%)', p_amount_paid, v_class.monthly_price_dzd
      using errcode = 'P0001';
  end if;
  select a.owner_id into v_teacher from public.academies a where a.id = v_class.academy_id;
  select platform_fee_dzd into v_fee from public.platform_settings;
  insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd,
                               platform_fee_dzd, method, status, gateway_payment_id, reviewed_at)
  values (p_student, p_class, v_teacher, p_period, p_amount_paid, v_fee,
          'cib_edahabia', 'confirmed', p_gateway_payment_id, now())
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- privileges & RLS
revoke all on public.platform_settings, public.payments, public.teacher_payouts,
  public.admin_audit_log from anon, authenticated;
revoke all on function public.current_period(), public.has_paid_access(uuid, uuid),
  public.is_class_member(uuid), public.submit_baridimob_payment(uuid, date, text, text),
  public.require_admin(), public.review_payment(uuid, boolean, text),
  public.teacher_balance(uuid), public.record_teacher_payout(uuid, integer, text, text),
  public.set_account_suspended(uuid, boolean, text), public.update_platform_fee(integer),
  public.record_gateway_payment(text, uuid, uuid, date, integer),
  public.classes_check_price()
from public, anon, authenticated;

grant select on public.platform_settings, public.payments, public.teacher_payouts,
  public.admin_audit_log to authenticated;
grant execute on function public.current_period(), public.is_class_member(uuid),
  public.submit_baridimob_payment(uuid, date, text, text),
  public.review_payment(uuid, boolean, text), public.teacher_balance(uuid),
  public.record_teacher_payout(uuid, integer, text, text),
  public.set_account_suspended(uuid, boolean, text), public.update_platform_fee(integer)
to authenticated;
grant execute on function public.record_gateway_payment(text, uuid, uuid, date, integer) to service_role;

alter table public.platform_settings enable row level security;
alter table public.payments          enable row level security;
alter table public.teacher_payouts   enable row level security;
alter table public.admin_audit_log   enable row level security;

create policy settings_select on public.platform_settings for select to authenticated using (true);

create policy payments_select on public.payments for select to authenticated
  using (student_id = public.current_active_user()
         or teacher_id = public.current_active_user()
         or public.is_platform_admin());

create policy payouts_select on public.teacher_payouts for select to authenticated
  using (teacher_id = public.current_active_user() or public.is_platform_admin());

create policy audit_select on public.admin_audit_log for select to authenticated
  using (public.is_platform_admin());

-- Admins see every profile (needed for the admin panel; was already true).

-- ---------------------------------------------------------------- receipt storage
-- Private bucket. Path: <student_id>/<file>. Student uploads own; admin reads all.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts'
              and (storage.foldername(name))[1] = public.current_active_user()::text);
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'payment-receipts'
         and ((storage.foldername(name))[1] = public.current_active_user()::text
              or public.is_platform_admin()));
