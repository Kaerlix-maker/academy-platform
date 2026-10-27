-- ============================================================================
-- مدارس الدعم: أكاديمية فيها عدة أساتذة
--
-- Decided 2026-10-27:
--   * An academy is either an independent teacher (owner only) or a school
--     (owner = school management + invited teachers).
--   * Teachers join a school with the academy's teacher invite code.
--   * Each class has one responsible teacher (classes.teacher_id). The owner
--     manages every class of the academy; a member teacher manages only the
--     classes assigned to them.
--   * Student payments go to the academy owner (unchanged). The owner records
--     how much they hand to each teacher (staff_payouts) so teachers can see
--     what they received. The amounts distributed can never exceed what the
--     owner has earned.
-- ============================================================================

create type public.staff_status as enum ('active', 'removed');

alter table public.academies add column teacher_invite_code text unique;

create table public.academy_teachers (
  academy_id  uuid not null references public.academies(id) on delete cascade,
  teacher_id  uuid not null references public.profiles(id) on delete cascade,
  status      public.staff_status not null default 'active',
  joined_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (academy_id, teacher_id)
);
create index academy_teachers_teacher_idx on public.academy_teachers(teacher_id);
create trigger academy_teachers_updated_at before update on public.academy_teachers
  for each row execute function public.set_updated_at();

alter table public.classes add column teacher_id uuid references public.profiles(id);
update public.classes c set teacher_id = a.owner_id from public.academies a where a.id = c.academy_id;
alter table public.classes alter column teacher_id set not null;
create index classes_teacher_idx on public.classes(teacher_id);

create table public.staff_payouts (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references public.academies(id) on delete restrict,
  teacher_id  uuid not null references public.profiles(id) on delete restrict,
  amount_dzd  integer not null check (amount_dzd > 0),
  note        text check (char_length(note) <= 500),
  paid_at     timestamptz not null default now(),
  created_by  uuid not null references public.profiles(id)
);
create index staff_payouts_academy_idx on public.staff_payouts(academy_id, teacher_id);

-- ---------------------------------------------------------------- invite codes
create function public.generate_teacher_invite_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  raw bytea; code text; i int;
begin
  loop
    raw := uuid_send(gen_random_uuid());
    code := 'T';  -- teacher codes start with T, distinct from class codes
    for i in 0..8 loop
      code := code || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.academies a where a.teacher_invite_code = code);
  end loop;
  return code;
end $$;

update public.academies set teacher_invite_code = public.generate_teacher_invite_code();
alter table public.academies alter column teacher_invite_code set not null;

create function public.academies_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.teacher_invite_code := public.generate_teacher_invite_code();
  return new;
end $$;
create trigger academies_set_invite_code before insert on public.academies
  for each row execute function public.academies_before_insert();

-- ---------------------------------------------------------------- access helpers
create function public.is_academy_teacher(p_academy uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.academy_teachers t
    where t.academy_id = p_academy
      and t.teacher_id = public.current_active_user()
      and t.status = 'active'
  )
$$;

-- Owner manages every class; an active member teacher manages the classes
-- assigned to them.
create or replace function public.is_class_teacher(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.classes c
    join public.academies a on a.id = c.academy_id
    where c.id = p_class
      and (
        a.owner_id = public.current_active_user()
        or (c.teacher_id = public.current_active_user()
            and exists (select 1 from public.academy_teachers t
                        where t.academy_id = c.academy_id
                          and t.teacher_id = c.teacher_id
                          and t.status = 'active'))
      )
  )
$$;

create or replace function public.can_view_academy(p_academy uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_academy_owner(p_academy)
      or public.is_academy_teacher(p_academy)
      or public.is_platform_admin()
      or exists (
        select 1 from public.classes c
        join public.class_members m on m.class_id = c.id
        where c.academy_id = p_academy
          and m.student_id = public.current_active_user()
          and m.status = 'active'
      )
$$;

create or replace function public.can_view_profile(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_profile = public.current_active_user()
    or public.is_platform_admin()
    -- teacher (owner or assigned) sees the students of their classes
    or exists (
      select 1 from public.class_members m
      where m.student_id = p_profile and public.is_class_teacher(m.class_id)
    )
    -- student sees the academy owner and the teacher of each of their classes
    or exists (
      select 1 from public.class_members m
      join public.classes c on c.id = m.class_id
      join public.academies a on a.id = c.academy_id
      where m.student_id = public.current_active_user()
        and m.status = 'active'
        and (a.owner_id = p_profile or c.teacher_id = p_profile)
    )
    -- owner sees their staff; staff see the owner and each other
    or exists (
      select 1 from public.academy_teachers t
      join public.academies a on a.id = t.academy_id
      where (a.owner_id = public.current_active_user() and t.teacher_id = p_profile)
         or (public.is_academy_teacher(a.id) and (a.owner_id = p_profile or t.teacher_id = p_profile))
    )
$$;

-- ---------------------------------------------------------------- class teacher rules
create function public.classes_teacher_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_uid uuid := auth.uid();
begin
  select owner_id into v_owner from public.academies where id = new.academy_id;
  if tg_op = 'INSERT' then
    new.teacher_id := coalesce(new.teacher_id, v_uid, v_owner);
  elsif new.teacher_id is distinct from old.teacher_id and v_uid is not null and v_uid <> v_owner then
    raise exception 'only the academy owner can reassign a class' using errcode = '42501';
  end if;
  if new.teacher_id <> v_owner and not exists (
       select 1 from public.academy_teachers t
       where t.academy_id = new.academy_id and t.teacher_id = new.teacher_id and t.status = 'active') then
    raise exception 'the teacher is not part of this academy' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger classes_teacher_guard before insert or update of teacher_id on public.classes
  for each row execute function public.classes_teacher_guard();

-- member teachers may create classes for themselves in their academy
drop policy classes_insert on public.classes;
create policy classes_insert on public.classes for insert to authenticated
  with check (public.is_academy_owner(academy_id)
              or (public.is_academy_teacher(academy_id) and teacher_id = public.current_active_user()));

grant insert (teacher_id), update (teacher_id) on public.classes to authenticated;

-- ---------------------------------------------------------------- RPCs
create function public.join_academy_as_teacher(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_academy public.academies%rowtype;
  v_row public.academy_teachers%rowtype;
begin
  if v_uid is null or not public.is_teacher() then
    raise exception 'only teachers can join a school' using errcode = '42501';
  end if;
  if (select count(*) from public.join_attempts
      where user_id = v_uid and attempted_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;
  select * into v_academy from public.academies
  where teacher_invite_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    insert into public.join_attempts (user_id) values (v_uid);
    return null;
  end if;
  if v_academy.owner_id = v_uid then
    raise exception 'you already own this academy' using errcode = 'P0001';
  end if;
  select * into v_row from public.academy_teachers where academy_id = v_academy.id and teacher_id = v_uid;
  if found then
    if v_row.status = 'removed' then
      raise exception 'you were removed from this school' using errcode = 'P0001';
    end if;
    return v_academy.id;
  end if;
  insert into public.academy_teachers (academy_id, teacher_id) values (v_academy.id, v_uid);
  return v_academy.id;
end $$;

create function public.regenerate_teacher_invite_code() returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not exists (select 1 from public.academies where owner_id = public.current_active_user()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_code := public.generate_teacher_invite_code();
  update public.academies set teacher_invite_code = v_code where owner_id = public.current_active_user();
  return v_code;
end $$;

create function public.record_staff_payout(p_teacher uuid, p_amount integer, p_note text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_academy uuid;
  v_earned bigint;
  v_distributed bigint;
  v_id uuid;
begin
  select id into v_academy from public.academies where owner_id = v_uid;
  if v_academy is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.academy_teachers
                 where academy_id = v_academy and teacher_id = p_teacher) then
    raise exception 'the teacher is not part of this academy' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('staff:' || v_academy::text));
  select coalesce(sum(teacher_share_dzd), 0) into v_earned
    from public.payments where teacher_id = v_uid and status = 'confirmed';
  select coalesce(sum(amount_dzd), 0) into v_distributed
    from public.staff_payouts where academy_id = v_academy;
  if v_distributed + p_amount > v_earned then
    raise exception 'amount exceeds what the academy has earned (% DZD left)', v_earned - v_distributed
      using errcode = 'P0001';
  end if;
  insert into public.staff_payouts (academy_id, teacher_id, amount_dzd, note, created_by)
  values (v_academy, p_teacher, p_amount, nullif(btrim(coalesce(p_note, '')), ''), v_uid)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- privileges & RLS
revoke all on public.academy_teachers, public.staff_payouts from anon, authenticated;
revoke all on function public.generate_teacher_invite_code(), public.academies_before_insert(),
  public.is_academy_teacher(uuid), public.classes_teacher_guard(),
  public.join_academy_as_teacher(text), public.regenerate_teacher_invite_code(),
  public.record_staff_payout(uuid, integer, text)
from public, anon, authenticated;

grant execute on function public.is_academy_teacher(uuid), public.join_academy_as_teacher(text),
  public.regenerate_teacher_invite_code(), public.record_staff_payout(uuid, integer, text)
to authenticated;

grant select on public.academy_teachers, public.staff_payouts to authenticated;
grant update (status) on public.academy_teachers to authenticated;

alter table public.academy_teachers enable row level security;
alter table public.staff_payouts enable row level security;

create policy staff_select on public.academy_teachers for select to authenticated
  using (teacher_id = public.current_active_user()
         or public.is_academy_owner(academy_id)
         or public.is_academy_teacher(academy_id)
         or public.is_platform_admin());
create policy staff_update on public.academy_teachers for update to authenticated
  using (public.is_academy_owner(academy_id)) with check (public.is_academy_owner(academy_id));

create policy staff_payouts_select on public.staff_payouts for select to authenticated
  using (teacher_id = public.current_active_user()
         or public.is_academy_owner(academy_id)
         or public.is_platform_admin());

-- The invite code is only for the owner's eyes: hide the column from others.
revoke select on public.academies from authenticated;
grant select (id, owner_id, name, description, created_at, updated_at) on public.academies to authenticated;

create function public.my_teacher_invite_code() returns text
language sql stable security definer set search_path = '' as $$
  select teacher_invite_code from public.academies where owner_id = public.current_active_user()
$$;
revoke all on function public.my_teacher_invite_code() from public, anon;
grant execute on function public.my_teacher_invite_code() to authenticated;
