-- ============================================================================
-- متابعة وليّ الأمر + تسجيل الحضور ومشاهدة الدروس
--   * الطالب يولّد رمزًا (7 أيام) ويعطيه لوليّه، فيربط الوليّ حسابه به.
--   * الوليّ يرى تقريرًا عن ابنه فقط، عبر دالة واحدة مقفلة (لا يُفتح له أي جدول).
--   * يُسجَّل فتح الطالب للدروس، ودخوله للحصص المباشرة (عبر رابط المنصة).
-- يتطلب الملف 013 (قيمة 'parent').
-- ============================================================================

-- sign-up: accept the new account type
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.account_type;
  v_name text;
begin
  v_type := case new.raw_user_meta_data ->> 'account_type'
              when 'teacher' then 'teacher'::public.account_type
              when 'parent' then 'parent'::public.account_type
              else 'student'::public.account_type
            end;
  v_name := left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 100);
  if char_length(v_name) < 2 then
    v_name := 'مستخدم';
  end if;
  insert into public.profiles (id, account_type, full_name) values (new.id, v_type, v_name);
  return new;
end $$;

create function public.my_account_type() returns public.account_type
language sql stable security definer set search_path = '' as $$
  select account_type from public.profiles where id = public.current_active_user()
$$;

-- ---------------------------------------------------------------- tracking
create table public.lesson_views (
  lesson_id        uuid not null references public.lessons(id) on delete cascade,
  student_id       uuid not null references public.profiles(id) on delete cascade,
  class_id         uuid not null references public.classes(id) on delete cascade,
  first_viewed_at  timestamptz not null default now(),
  last_viewed_at   timestamptz not null default now(),
  views            integer not null default 1,
  primary key (lesson_id, student_id)
);
create index lesson_views_class_idx on public.lesson_views(class_id, student_id);

create table public.live_attendance (
  session_id  uuid not null references public.live_sessions(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  class_id    uuid not null references public.classes(id) on delete cascade,
  joined_at   timestamptz not null default now(),
  primary key (session_id, student_id)
);
create index live_attendance_class_idx on public.live_attendance(class_id, student_id);

alter table public.lesson_views enable row level security;
alter table public.live_attendance enable row level security;
create policy lesson_views_select on public.lesson_views for select to authenticated
  using (student_id = public.current_active_user() or public.is_class_teacher(class_id) or public.is_platform_admin());
create policy live_attendance_select on public.live_attendance for select to authenticated
  using (student_id = public.current_active_user() or public.is_class_teacher(class_id) or public.is_platform_admin());
revoke all on public.lesson_views, public.live_attendance from anon, authenticated;
grant select on public.lesson_views, public.live_attendance to authenticated;

-- Called when a student opens a lesson page (RLS-free write, checked here).
create function public.mark_lesson_viewed(p_lesson uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user(); v_class uuid;
begin
  select l.class_id into v_class from public.lessons l where l.id = p_lesson and l.is_published;
  if v_uid is null or v_class is null or not public.is_class_student(v_class) then return; end if;
  insert into public.lesson_views (lesson_id, student_id, class_id) values (p_lesson, v_uid, v_class)
  on conflict (lesson_id, student_id) do update
    set last_viewed_at = now(), views = public.lesson_views.views + 1
    where public.lesson_views.lesson_id = excluded.lesson_id and public.lesson_views.student_id = excluded.student_id;
end $$;

-- The student's "join" button goes through the platform: attendance is recorded
-- (from 30 minutes before the start until the end), then the meeting link is returned.
create function public.join_live_session(p_session uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user(); v_s public.live_sessions%rowtype;
begin
  select * into v_s from public.live_sessions where id = p_session;
  if v_uid is null or not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if public.is_class_teacher(v_s.class_id) then
    return v_s.meeting_url;
  end if;
  if not public.is_class_student(v_s.class_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if now() between v_s.starts_at - interval '30 minutes' and v_s.starts_at + make_interval(mins => v_s.duration_min) then
    insert into public.live_attendance (session_id, student_id, class_id) values (p_session, v_uid, v_s.class_id)
    on conflict (session_id, student_id) do nothing;
  end if;
  return v_s.meeting_url;
end $$;

-- ---------------------------------------------------------------- parent links
create table public.parent_codes (
  student_id  uuid primary key references public.profiles(id) on delete cascade,
  code        text not null unique check (code ~ '^P[A-HJ-NP-Z2-9]{9}$'),
  expires_at  timestamptz not null
);
create table public.parent_links (
  parent_id   uuid not null references public.profiles(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (parent_id, student_id),
  check (parent_id <> student_id)
);
create index parent_links_student_idx on public.parent_links(student_id);
create table public.parent_link_attempts (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  attempted_at  timestamptz not null default now()
);
create index parent_link_attempts_idx on public.parent_link_attempts(user_id, attempted_at);

alter table public.parent_codes enable row level security;
alter table public.parent_links enable row level security;
alter table public.parent_link_attempts enable row level security;
-- No direct access at all: everything goes through the functions below.
revoke all on public.parent_codes, public.parent_links, public.parent_link_attempts from anon, authenticated;

create function public.is_parent_of(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.parent_links l
                 where l.parent_id = public.current_active_user() and l.student_id = p_student)
$$;

-- Student: get (or create) a valid code to give to their parent.
create function public.my_parent_code() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user(); v_row public.parent_codes%rowtype; v_code text;
begin
  if public.my_account_type() is distinct from 'student' then
    raise exception 'only students can invite a parent' using errcode = '42501';
  end if;
  select * into v_row from public.parent_codes where student_id = v_uid and expires_at > now();
  if not found then
    loop
      v_code := 'P' || (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
                        from generate_series(1, 9));
      exit when not exists (select 1 from public.parent_codes where code = v_code);
    end loop;
    insert into public.parent_codes (student_id, code, expires_at) values (v_uid, v_code, now() + interval '7 days')
    on conflict (student_id) do update set code = excluded.code, expires_at = excluded.expires_at
      where public.parent_codes.student_id = excluded.student_id
    returning * into v_row;
  end if;
  return jsonb_build_object('code', v_row.code, 'expires_at', v_row.expires_at);
end $$;

-- Parent: link to a child with their code. 10 wrong tries per hour at most.
create function public.link_child(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user(); v_student uuid;
begin
  if public.my_account_type() is distinct from 'parent' then
    raise exception 'only parent accounts can follow a student' using errcode = '42501';
  end if;
  if (select count(*) from public.parent_link_attempts where user_id = v_uid and attempted_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;
  select c.student_id into v_student from public.parent_codes c
  where c.code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) and c.expires_at > now();
  if v_student is null then
    insert into public.parent_link_attempts (user_id) values (v_uid);
    return null;
  end if;
  if (select count(*) from public.parent_links where student_id = v_student) >= 4 then
    raise exception 'too many parents for this student' using errcode = 'P0001';
  end if;
  insert into public.parent_links (parent_id, student_id) values (v_uid, v_student) on conflict do nothing;
  return v_student;
end $$;

-- Either side can end the link.
create function public.unlink_parent(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user();
begin
  delete from public.parent_links
  where (parent_id = v_uid and student_id = p_other) or (student_id = v_uid and parent_id = p_other);
end $$;

-- Student: who follows me / Parent: whom do I follow.
create function public.my_parent_links() returns table (other_id uuid, full_name text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, l.created_at
  from public.parent_links l
  join public.profiles p on p.id = case when l.parent_id = public.current_active_user() then l.student_id else l.parent_id end
  where l.parent_id = public.current_active_user() or l.student_id = public.current_active_user()
  order by l.created_at
$$;

-- The parent's report on one child. Read-only, child-scoped, nothing about classmates.
create function public.parent_child_report(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := public.current_period();
begin
  if not public.is_parent_of(p_student) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'student', (select jsonb_build_object('id', id, 'full_name', full_name) from public.profiles where id = p_student),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'class_id', c.id,
        'class_name', c.name,
        'academy', a.name,
        'teacher', coalesce(tp.full_name, op.full_name),
        'monthly_price_dzd', c.monthly_price_dzd,
        'access', case when public.has_paid_access(c.id, p_student) then 'open' else 'locked' end,
        'paid_this_month', exists (select 1 from public.payments x where x.class_id = c.id and x.student_id = p_student
                                   and x.period_month = v_month and x.status = 'confirmed'),
        'pending_this_month', exists (select 1 from public.payments x where x.class_id = c.id and x.student_id = p_student
                                      and x.period_month = v_month and x.status = 'pending'),
        'lessons_published', (select count(*) from public.lessons l where l.class_id = c.id and l.is_published),
        'lessons_viewed', (select count(*) from public.lesson_views v join public.lessons l on l.id = v.lesson_id
                           where v.class_id = c.id and v.student_id = p_student and l.is_published),
        'last_activity', (select max(v.last_viewed_at) from public.lesson_views v where v.class_id = c.id and v.student_id = p_student),
        'live', (select jsonb_build_object(
                   'held', count(*),
                   'attended', count(*) filter (where exists (select 1 from public.live_attendance la
                                                              where la.session_id = s.id and la.student_id = p_student)))
                 from public.live_sessions s
                 where s.class_id = c.id and s.starts_at > m.joined_at and s.starts_at < now()
                   and s.starts_at > now() - interval '60 days'),
        'assignments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'title', x.title, 'due_at', x.due_at, 'max_score', x.max_score,
            'submitted', (sb.id is not null and (btrim(sb.content) <> '' or exists (select 1 from public.submission_files f where f.submission_id = sb.id))),
            'score', sb.score, 'graded', sb.graded_at is not null) order by x.due_at desc nulls last)
          from public.assignments x
          left join public.submissions sb on sb.assignment_id = x.id and sb.student_id = p_student
          where x.class_id = c.id and x.is_published), '[]'::jsonb),
        'quizzes', coalesce((
          select jsonb_agg(jsonb_build_object('title', q.title, 'score', qa.score, 'total', qa.total, 'done', qa.quiz_id is not null)
                           order by q.created_at desc)
          from public.quizzes q
          left join public.quiz_attempts qa on qa.quiz_id = q.id and qa.student_id = p_student
          where q.class_id = c.id and q.is_published), '[]'::jsonb)
      ) order by c.name)
      from public.class_members m
      join public.classes c on c.id = m.class_id
      join public.academies a on a.id = c.academy_id
      join public.profiles op on op.id = a.owner_id
      left join public.profiles tp on tp.id = c.teacher_id
      where m.student_id = p_student and m.status = 'active'), '[]'::jsonb)
  );
end $$;

revoke all on function public.my_account_type(), public.mark_lesson_viewed(uuid), public.join_live_session(uuid),
  public.is_parent_of(uuid), public.my_parent_code(), public.link_child(text), public.unlink_parent(uuid),
  public.my_parent_links(), public.parent_child_report(uuid) from public, anon, authenticated;
grant execute on function public.mark_lesson_viewed(uuid), public.join_live_session(uuid), public.my_parent_code(),
  public.link_child(text), public.unlink_parent(uuid), public.my_parent_links(), public.parent_child_report(uuid)
  to authenticated;
