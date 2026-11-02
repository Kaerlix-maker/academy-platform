-- ============================================================================
-- الأستاذ يستلم دفعات طلابه بنفسه (اختياري لكل أستاذ)
--
--   * collects_directly = false (default): nothing changes. Students pay the
--     platform's RIP and the admin confirms.
--   * collects_directly = true: students pay the teacher's own RIP/CCP, and the
--     teacher confirms or rejects the receipt. The platform fee (500 DZD per
--     confirmed payment) is then owed BY the teacher TO the platform.
--   * Each month the teacher settles last month's fees by sending a BaridiMob
--     receipt (fee_settlements), confirmed by the admin.
--   * Fees from earlier months still unpaid after fee_due_day: the teacher
--     cannot confirm new payments until he settles.
--   * A pending payment now opens the lessons for pending_access_days only, so
--     a payment nobody reviews cannot keep a class open forever.
-- ============================================================================

-- ---------------------------------------------------------------- settings
alter table public.platform_settings
  add column fee_due_day integer not null default 10 check (fee_due_day between 1 and 28),
  add column pending_access_days integer not null default 7 check (pending_access_days between 1 and 30);

-- ---------------------------------------------------------------- where students pay
alter table public.academies
  add column collects_directly boolean not null default false,
  add column payee_name text check (char_length(payee_name) <= 100),
  add column baridimob_rip text check (baridimob_rip ~ '^[0-9]{20}$'),
  add column ccp_account text check (char_length(ccp_account) <= 40),
  add constraint academies_direct_needs_rip check (not collects_directly or baridimob_rip is not null);

create type public.payment_collector as enum ('platform', 'teacher');
alter table public.payments add column collected_by public.payment_collector not null default 'platform';
create index payments_receipt_idx on public.payments (receipt_path) where receipt_path is not null;
create index payments_teacher_collected_idx on public.payments (teacher_id, status) where collected_by = 'teacher';

-- The teacher (academy owner) chooses who receives his students' money.
create function public.update_collection_settings(p_direct boolean, p_name text, p_rip text, p_ccp text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_rip text := nullif(regexp_replace(coalesce(p_rip, ''), '\s', '', 'g'), '');
begin
  if v_uid is null or not exists (select 1 from public.academies a where a.owner_id = v_uid) then
    raise exception 'only an academy owner can do this' using errcode = '42501';
  end if;
  if v_rip is not null and v_rip !~ '^[0-9]{20}$' then
    raise exception 'RIP must be 20 digits' using errcode = 'P0001';
  end if;
  if coalesce(p_direct, false) and v_rip is null then
    raise exception 'RIP is required to collect payments directly' using errcode = 'P0001';
  end if;
  update public.academies
     set collects_directly = coalesce(p_direct, false),
         payee_name = nullif(btrim(coalesce(p_name, '')), ''),
         baridimob_rip = v_rip,
         ccp_account = nullif(btrim(coalesce(p_ccp, '')), '')
   where owner_id = v_uid;
end $$;

create function public.my_collection_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('direct', a.collects_directly, 'name', a.payee_name,
                            'rip', a.baridimob_rip, 'ccp', a.ccp_account)
  from public.academies a where a.owner_id = public.current_active_user()
$$;

-- Where a member of this class must send the money.
create function public.payee_for_class(p_class uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when not (public.is_class_member(p_class) or public.is_class_teacher(p_class)) then null
    when a.collects_directly and a.baridimob_rip is not null then
      jsonb_build_object('collector', 'teacher', 'name', a.payee_name, 'rip', a.baridimob_rip, 'ccp', a.ccp_account)
    else
      jsonb_build_object('collector', 'platform', 'name', s.payee_name, 'rip', s.baridimob_rip, 'ccp', s.ccp_account)
  end
  from public.classes c
  join public.academies a on a.id = c.academy_id
  cross join public.platform_settings s
  where c.id = p_class
$$;

-- ---------------------------------------------------------------- access rule 4 is now time-limited
create or replace function public.has_paid_access(p_class uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with s as (select grace_days, pending_access_days from public.platform_settings),
       p as (select public.current_period() as cur)
  select
    exists (select 1 from public.payments x, p
            where x.class_id = p_class and x.student_id = p_student
              and x.period_month = p.cur and x.status = 'confirmed')
    or exists (select 1 from public.class_members m, s
               where m.class_id = p_class and m.student_id = p_student
                 and m.joined_at > now() - make_interval(days => s.grace_days))
    or ((select extract(day from now() at time zone 'Africa/Algiers') from p)
            <= (select grace_days from s)
        and exists (select 1 from public.payments x, p
                    where x.class_id = p_class and x.student_id = p_student
                      and x.period_month = (p.cur - interval '1 month')::date
                      and x.status = 'confirmed'))
    or (exists (select 1 from public.payments x, p, s
                where x.class_id = p_class and x.student_id = p_student
                  and x.period_month = p.cur and x.status = 'pending'
                  and x.submitted_at > now() - make_interval(days => s.pending_access_days))
        and not exists (select 1 from public.payments x, p
                        where x.class_id = p_class and x.student_id = p_student
                          and x.period_month = p.cur and x.status = 'rejected'))
$$;

-- ---------------------------------------------------------------- submit: route to the right collector
create or replace function public.submit_baridimob_payment(
  p_class uuid, p_period date, p_reference text, p_receipt_path text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class public.classes%rowtype;
  v_academy public.academies%rowtype;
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
  select * into v_academy from public.academies a where a.id = v_class.academy_id;
  select platform_fee_dzd into v_fee from public.platform_settings;

  insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd,
                               platform_fee_dzd, method, reference, receipt_path, collected_by)
  values (v_uid, p_class, v_academy.owner_id, p_period, v_class.monthly_price_dzd,
          v_fee, 'baridimob', btrim(p_reference), p_receipt_path,
          case when v_academy.collects_directly and v_academy.baridimob_rip is not null
               then 'teacher'::public.payment_collector else 'platform'::public.payment_collector end)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'a payment for this month is already pending or confirmed' using errcode = 'P0001';
end $$;

-- ---------------------------------------------------------------- platform fees owed by direct-collecting teachers
create table public.fee_settlements (
  id               uuid primary key default gen_random_uuid(),
  teacher_id       uuid not null references public.profiles(id) on delete restrict,
  amount_dzd       integer not null check (amount_dzd > 0),
  reference        text not null check (char_length(reference) between 3 and 100),
  receipt_path     text not null,
  status           public.payment_status not null default 'pending',
  rejection_reason text check (char_length(rejection_reason) <= 500),
  submitted_at     timestamptz not null default now(),
  reviewed_at      timestamptz,
  reviewed_by      uuid references public.profiles(id)
);
create index fee_settlements_teacher_idx on public.fee_settlements (teacher_id, status);
create index fee_settlements_status_idx on public.fee_settlements (status, submitted_at);

-- owed: all fees of confirmed teacher-collected payments; due: the part from
-- earlier months (payable now); overdue: due and not covered after fee_due_day.
create function public.teacher_fees(p_teacher uuid)
returns table (owed_dzd bigint, settled_dzd bigint, pending_dzd bigint, balance_dzd bigint,
               due_dzd bigint, overdue boolean, due_day integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_month_start timestamptz := (public.current_period()::timestamp at time zone 'Africa/Algiers');
  v_day integer := extract(day from now() at time zone 'Africa/Algiers');
  v_due_day integer := (select s.fee_due_day from public.platform_settings s);
  v_owed bigint; v_old bigint; v_settled bigint; v_pending bigint;
begin
  if p_teacher is distinct from public.current_active_user() and not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(sum(x.platform_fee_dzd), 0),
         coalesce(sum(x.platform_fee_dzd) filter (where x.reviewed_at < v_month_start), 0)
    into v_owed, v_old
    from public.payments x
   where x.teacher_id = p_teacher and x.collected_by = 'teacher' and x.status = 'confirmed';
  select coalesce(sum(f.amount_dzd) filter (where f.status = 'confirmed'), 0),
         coalesce(sum(f.amount_dzd) filter (where f.status = 'pending'), 0)
    into v_settled, v_pending
    from public.fee_settlements f where f.teacher_id = p_teacher;
  return query select v_owed, v_settled, v_pending, v_owed - v_settled,
    greatest(v_old - v_settled, 0),
    (v_day > v_due_day and v_old - v_settled - v_pending > 0),
    v_due_day;
end $$;

-- Teacher sends what he owes (receipt uploaded to payment-receipts/<teacher_id>/...).
create function public.submit_fee_settlement(p_amount integer, p_reference text, p_receipt_path text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_f record;
  v_id uuid;
begin
  if v_uid is null or not exists (select 1 from public.academies a where a.owner_id = v_uid) then
    raise exception 'only an academy owner can do this' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('fees:' || v_uid::text));
  select * into v_f from public.teacher_fees(v_uid);
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = 'P0001';
  end if;
  if p_amount > v_f.balance_dzd - v_f.pending_dzd then
    raise exception 'amount exceeds what you owe (% DZD)', v_f.balance_dzd - v_f.pending_dzd using errcode = 'P0001';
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
  if (select count(*) from public.fee_settlements
      where teacher_id = v_uid and submitted_at > now() - interval '1 day') >= 5 then
    raise exception 'too many payment submissions today' using errcode = 'P0001';
  end if;
  insert into public.fee_settlements (teacher_id, amount_dzd, reference, receipt_path)
  values (v_uid, p_amount, btrim(p_reference), p_receipt_path)
  returning id into v_id;
  return v_id;
end $$;

create function public.review_fee_settlement(p_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public.require_admin();
  v_f public.fee_settlements%rowtype;
begin
  select * into v_f from public.fee_settlements where id = p_id for update;
  if not found then
    raise exception 'payment not found' using errcode = 'P0002';
  end if;
  if v_f.status <> 'pending' then
    raise exception 'payment was already reviewed' using errcode = 'P0001';
  end if;
  if not p_approve and (p_reason is null or char_length(btrim(p_reason)) < 3) then
    raise exception 'a rejection reason is required' using errcode = 'P0001';
  end if;
  update public.fee_settlements
     set status = case when p_approve then 'confirmed'::public.payment_status else 'rejected'::public.payment_status end,
         rejection_reason = case when p_approve then null else btrim(p_reason) end,
         reviewed_at = now(), reviewed_by = v_admin
   where id = p_id;
  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_admin, case when p_approve then 'fees.confirm' else 'fees.reject' end, p_id,
          jsonb_build_object('amount_dzd', v_f.amount_dzd, 'teacher_id', v_f.teacher_id, 'reason', p_reason));
end $$;

-- ---------------------------------------------------------------- teacher reviews his own students' payments
create function public.teacher_review_payment(p_payment uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_p public.payments%rowtype;
begin
  select * into v_p from public.payments where id = p_payment for update;
  if not found or v_p.teacher_id is distinct from v_uid or v_p.collected_by <> 'teacher' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_p.status <> 'pending' then
    raise exception 'payment was already reviewed' using errcode = 'P0001';
  end if;
  if not p_approve and (p_reason is null or char_length(btrim(p_reason)) < 3) then
    raise exception 'a rejection reason is required' using errcode = 'P0001';
  end if;
  if p_approve and (select f.overdue from public.teacher_fees(v_uid) f) then
    raise exception 'platform fees overdue' using errcode = 'P0001';
  end if;
  update public.payments
     set status = case when p_approve then 'confirmed'::public.payment_status else 'rejected'::public.payment_status end,
         rejection_reason = case when p_approve then null else btrim(p_reason) end,
         reviewed_at = now(), reviewed_by = v_uid
   where id = p_payment;
end $$;

-- The admin keeps reviewing only what reached the platform's account.
create or replace function public.review_payment(p_payment uuid, p_approve boolean, p_reason text default null)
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
          jsonb_build_object('amount_dzd', v_p.amount_dzd, 'student_id', v_p.student_id, 'reason', p_reason,
                             'collected_by', v_p.collected_by));
end $$;

-- What the platform owes the teacher: only money that reached the platform.
create or replace function public.teacher_balance(p_teacher uuid)
returns table (earned_dzd bigint, paid_out_dzd bigint, balance_dzd bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_teacher is distinct from public.current_active_user() and not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select e.v, o.v, e.v - o.v from
    (select coalesce(sum(teacher_share_dzd), 0)::bigint v from public.payments
      where teacher_id = p_teacher and status = 'confirmed' and collected_by = 'platform') e,
    (select coalesce(sum(amount_dzd), 0)::bigint v from public.teacher_payouts
      where teacher_id = p_teacher) o;
end $$;

create or replace function public.admin_teacher_balances()
returns table (teacher_id uuid, full_name text, academy_name text,
               earned_dzd bigint, paid_out_dzd bigint, balance_dzd bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
  with e as (
    select x.teacher_id, sum(x.teacher_share_dzd)::bigint v
    from public.payments x where x.status = 'confirmed' and x.collected_by = 'platform' group by x.teacher_id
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

-- Fees owed by each direct-collecting teacher (admin).
create function public.admin_teacher_fees()
returns table (teacher_id uuid, full_name text, academy_name text, owed_dzd bigint,
               settled_dzd bigint, pending_dzd bigint, balance_dzd bigint, due_dzd bigint, overdue boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
  select p.id, p.full_name, a.name, f.owed_dzd, f.settled_dzd, f.pending_dzd, f.balance_dzd, f.due_dzd, f.overdue
  from public.academies a
  join public.profiles p on p.id = a.owner_id
  cross join lateral public.teacher_fees(a.owner_id) f
  where a.collects_directly or f.owed_dzd > 0 or f.pending_dzd > 0
  order by f.overdue desc, f.balance_dzd desc;
end $$;

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := public.current_period();
begin
  perform public.require_admin();
  return jsonb_build_object(
    'pending_payments', (select count(*) from public.payments where status = 'pending' and collected_by = 'platform'),
    'pending_fee_settlements', (select count(*) from public.fee_settlements where status = 'pending'),
    'month_platform_dzd', (select coalesce(sum(platform_fee_dzd), 0) from public.payments
                           where status = 'confirmed' and period_month = v_month),
    'month_volume_dzd', (select coalesce(sum(amount_dzd), 0) from public.payments
                         where status = 'confirmed' and period_month = v_month),
    'total_platform_dzd', (select coalesce(sum(platform_fee_dzd), 0) from public.payments where status = 'confirmed'),
    'owed_to_teachers_dzd', (select coalesce(sum(teacher_share_dzd), 0) from public.payments
                             where status = 'confirmed' and collected_by = 'platform')
                          - (select coalesce(sum(amount_dzd), 0) from public.teacher_payouts),
    'fees_owed_by_teachers_dzd', (select coalesce(sum(platform_fee_dzd), 0) from public.payments
                                  where status = 'confirmed' and collected_by = 'teacher')
                               - (select coalesce(sum(amount_dzd), 0) from public.fee_settlements where status = 'confirmed'),
    'teachers', (select count(*) from public.profiles where account_type = 'teacher'),
    'students', (select count(*) from public.profiles where account_type = 'student'),
    'academies', (select count(*) from public.academies),
    'classes', (select count(*) from public.classes where not is_archived),
    'paying_students_month', (select count(distinct student_id) from public.payments
                              where status = 'confirmed' and period_month = v_month)
  );
end $$;

create function public.update_fee_rules(p_due_day integer, p_pending_days integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings set fee_due_day = p_due_day, pending_access_days = p_pending_days where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.fee_rules', jsonb_build_object('fee_due_day', p_due_day, 'pending_access_days', p_pending_days));
end $$;

-- ---------------------------------------------------------------- RLS & privileges
alter table public.fee_settlements enable row level security;
create policy fee_settlements_select on public.fee_settlements for select to authenticated
  using (teacher_id = public.current_active_user() or public.is_platform_admin());
revoke all on public.fee_settlements from anon, authenticated;
grant select on public.fee_settlements to authenticated;

-- The teacher sees the receipts of the payments he must review.
create policy receipts_select_teacher on storage.objects for select to authenticated
  using (bucket_id = 'payment-receipts'
         and exists (select 1 from public.payments x
                     where x.receipt_path = objects.name
                       and x.collected_by = 'teacher'
                       and x.teacher_id = public.current_active_user()));

revoke all on function public.update_collection_settings(boolean, text, text, text), public.my_collection_settings(),
  public.payee_for_class(uuid), public.teacher_fees(uuid), public.submit_fee_settlement(integer, text, text),
  public.review_fee_settlement(uuid, boolean, text), public.teacher_review_payment(uuid, boolean, text),
  public.admin_teacher_fees(), public.update_fee_rules(integer, integer)
from public, anon, authenticated;
grant execute on function public.update_collection_settings(boolean, text, text, text), public.my_collection_settings(),
  public.payee_for_class(uuid), public.teacher_fees(uuid), public.submit_fee_settlement(integer, text, text),
  public.review_fee_settlement(uuid, boolean, text), public.teacher_review_payment(uuid, boolean, text),
  public.admin_teacher_fees(), public.update_fee_rules(integer, integer)
to authenticated;
-- re-created functions keep their earlier grants; has_paid_access stays internal
revoke all on function public.has_paid_access(uuid, uuid) from public, anon, authenticated;
