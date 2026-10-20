-- ============================================================================
-- المرحلة 0: البنية الأساسية — الحسابات، الأكاديميات، الأقسام، الدروس، الواجبات
-- Phase 0 core schema with row-level security.
--
-- Security model (read this before changing anything):
--   * Every table has RLS enabled. Supabase's default "grant all" to anon and
--     authenticated is revoked; each role gets only the exact columns it needs.
--   * anon (not logged in) can read and write NOTHING.
--   * A teacher sees only their own academy, its classes and everything inside.
--   * A student sees only classes they actively belong to, and only published
--     lessons/assignments inside them.
--   * Platform admins are rows in platform_admins, which only the service role
--     (server side / SQL editor) can write. No user can make themselves admin.
--   * Suspended accounts lose all access through the helper functions below.
-- ============================================================================

-- ---------------------------------------------------------------- types
create type public.account_type as enum ('student', 'teacher');
create type public.member_status as enum ('active', 'removed');

-- ---------------------------------------------------------------- utility
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Returns NULL instead of raising when the text is not a uuid (used on file paths).
create function public.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- 8-character join code, unambiguous alphabet (no 0/O/1/I), 40 bits of randomness
-- drawn from gen_random_uuid() (cryptographically secure in PostgreSQL 13+).
create function public.generate_join_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 symbols
  raw bytea;
  code text;
  i int;
begin
  loop
    raw := uuid_send(gen_random_uuid());
    code := '';
    for i in 0..7 loop
      code := code || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.classes c where c.join_code = code);
  end loop;
  return code;
end $$;

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  account_type  public.account_type not null,
  full_name     text not null check (char_length(btrim(full_name)) between 2 and 100),
  suspended_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.platform_admins (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  granted_at  timestamptz not null default now()
);

create table public.academies (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null unique references public.profiles(id) on delete restrict,
  name         text not null check (char_length(btrim(name)) between 3 and 120),
  description  text check (char_length(description) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.classes (
  id           uuid primary key default gen_random_uuid(),
  academy_id   uuid not null references public.academies(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 120),
  description  text check (char_length(description) <= 2000),
  join_code    text not null unique,
  is_archived  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index classes_academy_idx on public.classes(academy_id);

create table public.class_members (
  class_id    uuid not null references public.classes(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  status      public.member_status not null default 'active',
  joined_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index class_members_student_idx on public.class_members(student_id);

create table public.lessons (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  body          text not null default '' check (char_length(body) <= 100000),
  is_published  boolean not null default false,
  published_at  timestamptz,
  position      integer not null default 0,
  created_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index lessons_class_idx on public.lessons(class_id);

create table public.lesson_files (
  id            uuid primary key default gen_random_uuid(),
  lesson_id     uuid not null references public.lessons(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  storage_path  text not null unique,
  file_name     text not null check (char_length(file_name) between 1 and 255),
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 10485760), -- 10 MB (Supabase free plan has 1 GB total storage)
  uploaded_by   uuid not null references public.profiles(id),
  created_at    timestamptz not null default now()
);
create index lesson_files_lesson_idx on public.lesson_files(lesson_id);

create table public.assignments (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  instructions  text not null default '' check (char_length(instructions) <= 20000),
  due_at        timestamptz,
  max_score     numeric(6,2) not null default 20 check (max_score > 0 and max_score <= 1000),
  is_published  boolean not null default false,
  published_at  timestamptz,
  created_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index assignments_class_idx on public.assignments(class_id);

create table public.submissions (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assignments(id) on delete cascade,
  student_id     uuid not null references public.profiles(id) on delete cascade,
  content        text not null check (char_length(btrim(content)) between 1 and 50000),
  submitted_at   timestamptz not null default now(),
  score          numeric(6,2) check (score >= 0),
  feedback       text check (char_length(feedback) <= 10000),
  graded_at      timestamptz,
  graded_by      uuid references public.profiles(id),
  updated_at     timestamptz not null default now(),
  unique (assignment_id, student_id)
);
create index submissions_student_idx on public.submissions(student_id);

-- Failed join-code attempts, used to rate-limit brute force guessing.
create table public.join_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index join_attempts_user_time_idx on public.join_attempts(user_id, attempted_at);

-- ---------------------------------------------------------------- access helpers
-- SECURITY DEFINER so policies can consult other tables without RLS recursion.
-- Every helper requires a logged-in, non-suspended account.

create function public.current_active_user() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p
  where p.id = auth.uid() and p.suspended_at is null
$$;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a
    where a.user_id = public.current_active_user()
  )
$$;

create function public.is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = public.current_active_user() and p.account_type = 'teacher'
  )
$$;

create function public.is_academy_owner(p_academy uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.academies a
    where a.id = p_academy and a.owner_id = public.current_active_user()
  )
$$;

create function public.is_class_teacher(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.classes c
    join public.academies a on a.id = c.academy_id
    where c.id = p_class and a.owner_id = public.current_active_user()
  )
$$;

create function public.is_class_student(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.class_members m
    where m.class_id = p_class
      and m.student_id = public.current_active_user()
      and m.status = 'active'
  )
$$;

create function public.can_view_profile(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_profile = public.current_active_user()
    or public.is_platform_admin()
    -- a teacher sees students of their classes
    or exists (
      select 1 from public.class_members m
      join public.classes c on c.id = m.class_id
      join public.academies a on a.id = c.academy_id
      where m.student_id = p_profile and a.owner_id = public.current_active_user()
    )
    -- a student sees the teacher of their classes
    or exists (
      select 1 from public.academies a
      join public.classes c on c.academy_id = a.id
      join public.class_members m on m.class_id = c.id
      where a.owner_id = p_profile
        and m.student_id = public.current_active_user()
        and m.status = 'active'
    )
$$;

create function public.can_view_academy(p_academy uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_academy_owner(p_academy)
      or public.is_platform_admin()
      or exists (
        select 1 from public.classes c
        join public.class_members m on m.class_id = c.id
        where c.academy_id = p_academy
          and m.student_id = public.current_active_user()
          and m.status = 'active'
      )
$$;

-- ---------------------------------------------------------------- integrity triggers

-- New auth user -> profile. Account type comes from sign-up metadata and can
-- only ever be 'student' or 'teacher'; admin is never self-assignable.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.account_type;
  v_name text;
begin
  v_type := case new.raw_user_meta_data ->> 'account_type'
              when 'teacher' then 'teacher'::public.account_type
              else 'student'::public.account_type
            end;
  v_name := left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 100);
  if char_length(v_name) < 2 then
    v_name := 'مستخدم';
  end if;
  insert into public.profiles (id, account_type, full_name) values (new.id, v_type, v_name);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.classes_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.join_code := public.generate_join_code();
  return new;
end $$;

create trigger classes_set_join_code before insert on public.classes
  for each row execute function public.classes_before_insert();

-- Only student accounts can be class members.
create function public.class_members_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p
                 where p.id = new.student_id and p.account_type = 'student') then
    raise exception 'only student accounts can join a class' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger class_members_check_student before insert on public.class_members
  for each row execute function public.class_members_check();

-- Keep published_at in sync and stamp the author.
create function public.content_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  if new.is_published and new.published_at is null then
    new.published_at := now();
  elsif not new.is_published then
    new.published_at := null;
  end if;
  return new;
end $$;

create trigger lessons_before_write before insert or update on public.lessons
  for each row execute function public.content_before_write();
create trigger assignments_before_write before insert or update on public.assignments
  for each row execute function public.content_before_write();

-- A file row must point at a lesson of the same class, under the path
-- <class_id>/<lesson_id>/<file>, so storage policies can trust the path.
create function public.lesson_files_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_parts text[];
begin
  if not exists (select 1 from public.lessons l
                 where l.id = new.lesson_id and l.class_id = new.class_id) then
    raise exception 'lesson does not belong to this class' using errcode = 'P0001';
  end if;
  v_parts := string_to_array(new.storage_path, '/');
  if array_length(v_parts, 1) <> 3
     or v_parts[1] <> new.class_id::text
     or v_parts[2] <> new.lesson_id::text
     or char_length(v_parts[3]) = 0 then
    raise exception 'invalid storage path' using errcode = 'P0001';
  end if;
  new.uploaded_by := coalesce(auth.uid(), new.uploaded_by);
  return new;
end $$;

create trigger lesson_files_check before insert on public.lesson_files
  for each row execute function public.lesson_files_check();

-- Submissions: students may only write their answer; teachers may only grade.
create function public.submissions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_assignment public.assignments%rowtype;
  v_uid uuid := auth.uid();
begin
  select * into v_assignment from public.assignments where id = new.assignment_id;

  if tg_op = 'INSERT' then
    -- service role (no uid) is trusted; end users go through the rules
    if v_uid is not null then
      new.student_id := v_uid;
      new.score := null; new.feedback := null; new.graded_at := null; new.graded_by := null;
      new.submitted_at := now();
      if not v_assignment.is_published then
        raise exception 'assignment is not open' using errcode = 'P0001';
      end if;
      if v_assignment.due_at is not null and now() > v_assignment.due_at then
        raise exception 'deadline has passed' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  if new.assignment_id <> old.assignment_id or new.student_id <> old.student_id then
    raise exception 'cannot move a submission' using errcode = 'P0001';
  end if;

  if v_uid is not null and v_uid = old.student_id then
    if new.score is distinct from old.score or new.feedback is distinct from old.feedback
       or new.graded_at is distinct from old.graded_at or new.graded_by is distinct from old.graded_by then
      raise exception 'students cannot grade' using errcode = '42501';
    end if;
    if old.graded_at is not null then
      raise exception 'submission already graded' using errcode = 'P0001';
    end if;
    if v_assignment.due_at is not null and now() > v_assignment.due_at then
      raise exception 'deadline has passed' using errcode = 'P0001';
    end if;
    new.submitted_at := now();
  elsif v_uid is not null then
    -- the teacher (RLS already guarantees it is the class teacher)
    if new.content is distinct from old.content then
      raise exception 'teachers cannot change a student answer' using errcode = '42501';
    end if;
    if new.score is not null and new.score > v_assignment.max_score then
      raise exception 'score exceeds max score' using errcode = 'P0001';
    end if;
    if new.score is distinct from old.score or new.feedback is distinct from old.feedback then
      new.graded_at := now();
      new.graded_by := v_uid;
    end if;
  end if;
  return new;
end $$;

create trigger submissions_guard before insert or update on public.submissions
  for each row execute function public.submissions_guard();

-- updated_at
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger academies_updated_at before update on public.academies for each row execute function public.set_updated_at();
create trigger classes_updated_at before update on public.classes for each row execute function public.set_updated_at();
create trigger class_members_updated_at before update on public.class_members for each row execute function public.set_updated_at();
create trigger lessons_updated_at before update on public.lessons for each row execute function public.set_updated_at();
create trigger assignments_updated_at before update on public.assignments for each row execute function public.set_updated_at();
create trigger submissions_updated_at before update on public.submissions for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- RPCs

-- Student joins a class with its code. Rate limited: 10 failed tries per hour.
create function public.join_class(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class public.classes%rowtype;
  v_member public.class_members%rowtype;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid and account_type = 'student') then
    raise exception 'only students can join classes' using errcode = '42501';
  end if;
  if (select count(*) from public.join_attempts
      where user_id = v_uid and attempted_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;

  select * into v_class from public.classes
  where join_code = upper(btrim(coalesce(p_code, ''))) and not is_archived;

  if not found then
    insert into public.join_attempts (user_id) values (v_uid);
    return null; -- caller shows "invalid code"; the failed attempt is recorded
  end if;

  select * into v_member from public.class_members
  where class_id = v_class.id and student_id = v_uid;
  if found then
    if v_member.status = 'removed' then
      raise exception 'you were removed from this class' using errcode = 'P0001';
    end if;
    return v_class.id; -- already a member
  end if;

  insert into public.class_members (class_id, student_id) values (v_class.id, v_uid);
  return v_class.id;
end $$;

create function public.regenerate_join_code(p_class uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not public.is_class_teacher(p_class) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_code := public.generate_join_code();
  update public.classes set join_code = v_code where id = p_class;
  return v_code;
end $$;

-- ---------------------------------------------------------------- privileges
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, public;
revoke execute on all functions in schema public from authenticated;

grant execute on function
  public.current_active_user(), public.is_platform_admin(), public.is_teacher(),
  public.is_academy_owner(uuid), public.is_class_teacher(uuid), public.is_class_student(uuid),
  public.can_view_profile(uuid), public.can_view_academy(uuid), public.try_uuid(text),
  public.join_class(text), public.regenerate_join_code(uuid)
to authenticated;

grant select on public.profiles, public.platform_admins, public.academies, public.classes,
  public.class_members, public.lessons, public.lesson_files, public.assignments,
  public.submissions to authenticated;

grant update (full_name) on public.profiles to authenticated;
grant insert (owner_id, name, description), update (name, description) on public.academies to authenticated;
grant insert (academy_id, name, description), update (name, description, is_archived) on public.classes to authenticated;
grant update (status) on public.class_members to authenticated;
grant insert (class_id, title, body, is_published, position),
      update (title, body, is_published, position), delete on public.lessons to authenticated;
grant insert (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes), delete
  on public.lesson_files to authenticated;
grant insert (class_id, title, instructions, due_at, max_score, is_published),
      update (title, instructions, due_at, max_score, is_published), delete on public.assignments to authenticated;
grant insert (assignment_id, content), update (content, score, feedback) on public.submissions to authenticated;

-- ---------------------------------------------------------------- RLS policies
alter table public.profiles        enable row level security;
alter table public.platform_admins enable row level security;
alter table public.academies       enable row level security;
alter table public.classes         enable row level security;
alter table public.class_members   enable row level security;
alter table public.lessons         enable row level security;
alter table public.lesson_files    enable row level security;
alter table public.assignments     enable row level security;
alter table public.submissions     enable row level security;
alter table public.join_attempts   enable row level security; -- no policies: invisible to users

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (public.can_view_profile(id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = public.current_active_user()) with check (id = public.current_active_user());

-- platform_admins
create policy admins_select on public.platform_admins for select to authenticated
  using (user_id = public.current_active_user() or public.is_platform_admin());

-- academies
create policy academies_select on public.academies for select to authenticated
  using (public.can_view_academy(id));
create policy academies_insert on public.academies for insert to authenticated
  with check (owner_id = public.current_active_user() and public.is_teacher());
create policy academies_update on public.academies for update to authenticated
  using (public.is_academy_owner(id)) with check (public.is_academy_owner(id));

-- classes
create policy classes_select on public.classes for select to authenticated
  using (public.is_class_teacher(id) or public.is_class_student(id) or public.is_platform_admin());
create policy classes_insert on public.classes for insert to authenticated
  with check (public.is_academy_owner(academy_id));
create policy classes_update on public.classes for update to authenticated
  using (public.is_class_teacher(id)) with check (public.is_class_teacher(id));

-- class_members
create policy members_select on public.class_members for select to authenticated
  using (student_id = public.current_active_user()
         or public.is_class_teacher(class_id) or public.is_platform_admin());
create policy members_update on public.class_members for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));

-- lessons
create policy lessons_select on public.lessons for select to authenticated
  using (public.is_class_teacher(class_id)
         or (is_published and public.is_class_student(class_id))
         or public.is_platform_admin());
create policy lessons_insert on public.lessons for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy lessons_update on public.lessons for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy lessons_delete on public.lessons for delete to authenticated
  using (public.is_class_teacher(class_id));

-- lesson_files
create policy lesson_files_select on public.lesson_files for select to authenticated
  using (public.is_class_teacher(class_id)
         or public.is_platform_admin()
         or (public.is_class_student(class_id)
             and exists (select 1 from public.lessons l where l.id = lesson_id and l.is_published)));
create policy lesson_files_insert on public.lesson_files for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy lesson_files_delete on public.lesson_files for delete to authenticated
  using (public.is_class_teacher(class_id));

-- assignments
create policy assignments_select on public.assignments for select to authenticated
  using (public.is_class_teacher(class_id)
         or (is_published and public.is_class_student(class_id))
         or public.is_platform_admin());
create policy assignments_insert on public.assignments for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy assignments_update on public.assignments for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy assignments_delete on public.assignments for delete to authenticated
  using (public.is_class_teacher(class_id));

-- submissions
create policy submissions_select on public.submissions for select to authenticated
  using (student_id = public.current_active_user()
         or public.is_platform_admin()
         or exists (select 1 from public.assignments a
                    where a.id = assignment_id and public.is_class_teacher(a.class_id)));
create policy submissions_insert on public.submissions for insert to authenticated
  with check (exists (select 1 from public.assignments a
                      where a.id = assignment_id and public.is_class_student(a.class_id)));
create policy submissions_update on public.submissions for update to authenticated
  using (student_id = public.current_active_user()
         or exists (select 1 from public.assignments a
                    where a.id = assignment_id and public.is_class_teacher(a.class_id)))
  with check (student_id = public.current_active_user()
         or exists (select 1 from public.assignments a
                    where a.id = assignment_id and public.is_class_teacher(a.class_id)));

-- ---------------------------------------------------------------- file storage
-- Private bucket. Object path: <class_id>/<lesson_id>/<file name>
insert into storage.buckets (id, name, public, file_size_limit)
values ('lesson-files', 'lesson-files', false, 10485760)
on conflict (id) do nothing;

create policy lesson_files_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'lesson-files'
    and (
      public.is_class_teacher(public.try_uuid((storage.foldername(name))[1]))
      or (
        public.is_class_student(public.try_uuid((storage.foldername(name))[1]))
        and exists (select 1 from public.lessons l
                    where l.id = public.try_uuid((storage.foldername(name))[2])
                      and l.class_id = public.try_uuid((storage.foldername(name))[1])
                      and l.is_published)
      )
    )
  );

create policy lesson_files_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lesson-files'
    and public.is_class_teacher(public.try_uuid((storage.foldername(name))[1]))
    and exists (select 1 from public.lessons l
                where l.id = public.try_uuid((storage.foldername(name))[2])
                  and l.class_id = public.try_uuid((storage.foldername(name))[1]))
  );

create policy lesson_files_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'lesson-files'
    and public.is_class_teacher(public.try_uuid((storage.foldername(name))[1]))
  );
