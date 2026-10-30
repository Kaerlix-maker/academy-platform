-- ============================================================================
-- التدريب الذكي على نقاط الضعف (بدون ذكاء اصطناعي، مجاني):
--   * كل سؤال QCM مرتبط بفصل.
--   * كل إجابة تُسجَّل، فتُحسب نسبة نجاح الطالب في كل فصل (آخر 10 إجابات).
--   * "تدرّب على نقاط ضعفي": أسئلة من أضعف الفصول، الأولوية لما أخطأ فيه أو لم يره.
--   * أسئلة اختبار مُقيَّم لا تدخل التدريب إلا بعد أن يجتازه الطالب (لا تسريب).
--   * اختبار من نوع "تدريب" = بنك أسئلة للتدريب فقط، بلا علامة.
--   * الأستاذ يرى مستوى قسمه حسب الفصول، والوليّ يرى نقاط قوة ابنه وضعفه.
-- ============================================================================

alter table public.quiz_questions add column chapter text not null default '' check (char_length(chapter) <= 120);
alter table public.quizzes add column kind text not null default 'exam' check (kind in ('exam', 'practice'));
grant insert (chapter), update (chapter) on public.quiz_questions to authenticated;
grant insert (kind) on public.quizzes to authenticated;

-- Every answer, from graded quizzes and from practice.
create table public.question_answers (
  id           bigint generated always as identity primary key,
  question_id  uuid not null references public.quiz_questions(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  class_id     uuid not null references public.classes(id) on delete cascade,
  chosen       smallint not null,
  correct      boolean not null,
  source       text not null check (source in ('quiz', 'practice')),
  answered_at  timestamptz not null default now()
);
create index question_answers_student_idx on public.question_answers(student_id, class_id, answered_at desc);
create index question_answers_question_idx on public.question_answers(question_id, student_id);
alter table public.question_answers enable row level security;
create policy question_answers_select on public.question_answers for select to authenticated
  using (student_id = public.current_active_user() or public.is_class_teacher(class_id) or public.is_platform_admin());
revoke all on public.question_answers from anon, authenticated;
grant select on public.question_answers to authenticated;

-- Existing graded attempts become history (answers are in question order).
insert into public.question_answers (question_id, student_id, class_id, chosen, correct, source, answered_at)
select q.id, a.student_id, a.class_id, a.answers[q.n], a.answers[q.n] = q.correct_index, 'quiz', a.submitted_at
from public.quiz_attempts a
join lateral (
  select qq.id, qq.correct_index, row_number() over (order by qq.position, qq.created_at)::int n
  from public.quiz_questions qq where qq.quiz_id = a.quiz_id
) q on true
where a.answers[q.n] is not null;

-- ---------------------------------------------------------------- graded quizzes
-- Practice pools are not taken as quizzes.
create or replace function public.quiz_for_student(p_quiz uuid)
returns table (question_id uuid, prompt text, choices text[], q_position integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_class uuid;
begin
  select z.class_id into v_class from public.quizzes z where z.id = p_quiz and z.is_published and z.kind = 'exam';
  if v_class is null or not public.is_class_student(v_class) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select q.id, q.prompt, q.choices, q.position
    from public.quiz_questions q where q.quiz_id = p_quiz
    order by q.position, q.created_at;
end $$;

create or replace function public.submit_quiz(p_quiz uuid, p_answers smallint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class uuid;
  v_correct smallint[];
  v_ids uuid[];
  v_score integer := 0;
  i integer;
begin
  select z.class_id into v_class from public.quizzes z where z.id = p_quiz and z.is_published and z.kind = 'exam';
  if v_uid is null or v_class is null or not public.is_class_student(v_class) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.quiz_attempts a where a.quiz_id = p_quiz and a.student_id = v_uid) then
    raise exception 'quiz already submitted' using errcode = 'P0001';
  end if;
  select array_agg(q.correct_index order by q.position, q.created_at), array_agg(q.id order by q.position, q.created_at)
    into v_correct, v_ids
  from public.quiz_questions q where q.quiz_id = p_quiz;
  if coalesce(array_length(p_answers, 1), 0) <> coalesce(array_length(v_correct, 1), 0) then
    raise exception 'answers do not match the questions' using errcode = 'P0001';
  end if;
  for i in 1 .. array_length(v_correct, 1) loop
    if p_answers[i] = v_correct[i] then v_score := v_score + 1; end if;
    insert into public.question_answers (question_id, student_id, class_id, chosen, correct, source)
    values (v_ids[i], v_uid, v_class, p_answers[i], p_answers[i] = v_correct[i], 'quiz');
  end loop;
  insert into public.quiz_attempts (quiz_id, class_id, student_id, answers, score, total)
  values (p_quiz, v_class, v_uid, p_answers, v_score, array_length(v_correct, 1));
  return jsonb_build_object('score', v_score, 'total', array_length(v_correct, 1));
end $$;

-- ---------------------------------------------------------------- mastery
-- Questions this student may practise in this class: practice pools, and graded
-- quizzes they already submitted.
create function public.practice_pool(p_class uuid, p_student uuid)
returns table (id uuid, chapter text, prompt text, choices text[], correct_index smallint)
language sql stable security definer set search_path = '' as $$
  select q.id, coalesce(nullif(btrim(q.chapter), ''), 'عام'), q.prompt, q.choices, q.correct_index
  from public.quiz_questions q join public.quizzes z on z.id = q.quiz_id
  where z.class_id = p_class and z.is_published
    and (z.kind = 'practice'
         or exists (select 1 from public.quiz_attempts a where a.quiz_id = z.id and a.student_id = p_student))
$$;

-- Accuracy per chapter over the last 10 answers in that chapter.
create function public.mastery_of(p_class uuid, p_student uuid)
returns table (chapter text, answered integer, correct integer, accuracy numeric, available integer)
language sql stable security definer set search_path = '' as $$
  with recent as (
    select coalesce(nullif(btrim(q.chapter), ''), 'عام') ch, a.correct,
           row_number() over (partition by coalesce(nullif(btrim(q.chapter), ''), 'عام') order by a.answered_at desc, a.id desc) rn
    from public.question_answers a join public.quiz_questions q on q.id = a.question_id
    where a.class_id = p_class and a.student_id = p_student
  ), pool as (
    select p.chapter ch, count(*)::int n from public.practice_pool(p_class, p_student) p group by p.chapter
  ), chapters as (
    select ch from recent union select ch from pool
  )
  select c.ch,
         count(r.rn) filter (where r.rn <= 10)::int,
         count(r.rn) filter (where r.rn <= 10 and r.correct)::int,
         case when count(r.rn) filter (where r.rn <= 10) = 0 then null
              else round(100.0 * count(r.rn) filter (where r.rn <= 10 and r.correct) / count(r.rn) filter (where r.rn <= 10)) end,
         coalesce((select p.n from pool p where p.ch = c.ch), 0)
  from chapters c left join recent r on r.ch = c.ch
  group by c.ch
  order by 4 asc nulls first, 1
$$;

create function public.my_mastery(p_class uuid)
returns table (chapter text, answered integer, correct integer, accuracy numeric, available integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_class_student(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select * from public.mastery_of(p_class, public.current_active_user());
end $$;

-- A practice set: weakest chapters first (at most 5 questions per chapter); inside a
-- chapter, unseen questions, then ones answered wrong last time, then the rest.
create function public.start_practice(p_class uuid, p_size integer default 10)
returns table (question_id uuid, chapter text, prompt text, choices text[])
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user();
begin
  if not public.is_class_student(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with m as (select * from public.mastery_of(p_class, v_uid)),
  q as (
    select p.*,
           coalesce((select m.accuracy from m where m.chapter = p.chapter), 50) acc,
           (select a.correct from public.question_answers a
             where a.question_id = p.id and a.student_id = v_uid order by a.answered_at desc, a.id desc limit 1) last_ok
    from public.practice_pool(p_class, v_uid) p
  ),
  ranked as (
    select q.*, row_number() over (partition by q.chapter
             order by case when q.last_ok is null then 0 when not q.last_ok then 1 else 2 end, random()) rn
    from q
  )
  select r.id, r.chapter, r.prompt, r.choices
  from ranked r
  where r.rn <= 5
  order by r.acc asc, r.rn, random()
  limit least(greatest(coalesce(p_size, 10), 1), 20);
end $$;

-- Grades a practice set and records it. p_answers: [{"q": "<uuid>", "a": 2}, ...]
create function public.submit_practice(p_class uuid, p_answers jsonb)
returns table (question_id uuid, chosen smallint, correct_index smallint, ok boolean)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user();
begin
  if not public.is_class_student(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) not between 1 and 20 then
    raise exception 'answers do not match the questions' using errcode = 'P0001';
  end if;
  if (select count(*) from public.question_answers a
      where a.student_id = v_uid and a.source = 'practice' and a.answered_at > now() - interval '1 hour') > 400 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;
  return query
  with given as (
    select distinct on ((x->>'q')::uuid) (x->>'q')::uuid q, (x->>'a')::smallint a
    from jsonb_array_elements(p_answers) x
    where x->>'q' ~ '^[0-9a-f-]{36}$' and x->>'a' ~ '^-?[0-9]{1,2}$'
  ), checked as (
    select g.q, g.a, p.correct_index ci from given g
    join public.practice_pool(p_class, v_uid) p on p.id = g.q      -- only eligible questions
  ), saved as (
    insert into public.question_answers (question_id, student_id, class_id, chosen, correct, source)
    select c.q, v_uid, p_class, c.a, c.a = c.ci, 'practice' from checked c
    returning 1
  )
  select c.q, c.a, c.ci, c.a = c.ci from checked c, (select count(*) from saved) s;
end $$;

-- Teacher: the class by chapter (average of each student's recent accuracy).
create function public.class_mastery(p_class uuid)
returns table (chapter text, students integer, avg_accuracy numeric, struggling integer, answers integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_class_teacher(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with per_student as (
    select m.student_id, x.chapter, x.accuracy, x.answered
    from public.class_members m, lateral public.mastery_of(p_class, m.student_id) x
    where m.class_id = p_class and m.status = 'active' and x.answered > 0
  )
  select s.chapter, count(*)::int, round(avg(s.accuracy)), count(*) filter (where s.accuracy < 50)::int, sum(s.answered)::int
  from per_student s group by s.chapter order by 3 asc, 1;
end $$;

-- Parent report: add strengths and weaknesses per class.
create or replace function public.parent_child_mastery(p_student uuid)
returns table (class_id uuid, chapter text, accuracy numeric, answered integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_parent_of(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  select m.class_id, x.chapter, x.accuracy, x.answered
  from public.class_members m, lateral public.mastery_of(m.class_id, p_student) x
  where m.student_id = p_student and m.status = 'active' and x.answered > 0;
end $$;

-- Parent report: practice banks are not quizzes the child "missed".
-- The parent's report on one child. Read-only, child-scoped, nothing about classmates.
create or replace function public.parent_child_report(p_student uuid) returns jsonb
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
          where q.class_id = c.id and q.is_published and q.kind = 'exam'), '[]'::jsonb)
      ) order by c.name)
      from public.class_members m
      join public.classes c on c.id = m.class_id
      join public.academies a on a.id = c.academy_id
      join public.profiles op on op.id = a.owner_id
      left join public.profiles tp on tp.id = c.teacher_id
      where m.student_id = p_student and m.status = 'active'), '[]'::jsonb)
  );
end $$;


revoke all on function public.practice_pool(uuid, uuid), public.mastery_of(uuid, uuid), public.my_mastery(uuid),
  public.start_practice(uuid, integer), public.submit_practice(uuid, jsonb), public.class_mastery(uuid),
  public.parent_child_mastery(uuid) from public, anon, authenticated;
grant execute on function public.my_mastery(uuid), public.start_practice(uuid, integer), public.submit_practice(uuid, jsonb),
  public.class_mastery(uuid), public.parent_child_mastery(uuid) to authenticated;
