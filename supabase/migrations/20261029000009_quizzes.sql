-- ============================================================================
-- اختبارات QCM: الأستاذ يكتب الأسئلة والإجابة الصحيحة، الطالب يجيب مرة واحدة،
-- والتصحيح تلقائي داخل قاعدة البيانات. الطالب لا يرى الإجابات الصحيحة قبل أن يُسلّم.
-- ============================================================================

create table public.quizzes (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  is_published  boolean not null default false,
  created_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index quizzes_class_idx on public.quizzes(class_id);

create table public.quiz_questions (
  id             uuid primary key default gen_random_uuid(),
  quiz_id        uuid not null references public.quizzes(id) on delete cascade,
  class_id       uuid not null references public.classes(id) on delete cascade,
  prompt         text not null check (char_length(btrim(prompt)) between 1 and 2000),
  choices        text[] not null check (array_length(choices, 1) between 2 and 6
                                        and array_position(choices, null) is null),
  correct_index  smallint not null,
  position       integer not null default 0,
  created_at     timestamptz not null default now(),
  check (correct_index >= 0 and correct_index < array_length(choices, 1))
);
create index quiz_questions_quiz_idx on public.quiz_questions(quiz_id, position);

create table public.quiz_attempts (
  id            uuid primary key default gen_random_uuid(),
  quiz_id       uuid not null references public.quizzes(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  student_id    uuid not null references public.profiles(id) on delete cascade,
  answers       smallint[] not null,
  score         integer not null,
  total         integer not null,
  submitted_at  timestamptz not null default now(),
  unique (quiz_id, student_id)
);
create index quiz_attempts_class_idx on public.quiz_attempts(class_id);

-- ---------------------------------------------------------------- guards
create function public.quizzes_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.class_id := old.class_id;
    new.created_by := old.created_by;
    if new.is_published and not exists (select 1 from public.quiz_questions q where q.quiz_id = new.id) then
      raise exception 'quiz has no questions' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'INSERT' and new.is_published then
    raise exception 'quiz has no questions' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger quizzes_guard before insert or update on public.quizzes
  for each row execute function public.quizzes_guard();
create trigger quizzes_updated_at before update on public.quizzes
  for each row execute function public.set_updated_at();

-- Questions: class_id always comes from the quiz; frozen once a student answered.
create function public.quiz_questions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_quiz uuid := coalesce(new.quiz_id, old.quiz_id);
begin
  -- deleting the whole quiz (cascade) is always allowed
  if tg_op = 'DELETE' and not exists (select 1 from public.quizzes z where z.id = old.quiz_id) then
    return old;
  end if;
  if exists (select 1 from public.quiz_attempts a where a.quiz_id = v_quiz) then
    raise exception 'quiz already answered by students' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  select q.class_id into new.class_id from public.quizzes q where q.id = new.quiz_id;
  if tg_op = 'UPDATE' then
    new.quiz_id := old.quiz_id;
  end if;
  return new;
end $$;
create trigger quiz_questions_guard before insert or update or delete on public.quiz_questions
  for each row execute function public.quiz_questions_guard();

-- A published quiz cannot lose its last question.
create function public.quiz_questions_keep_one() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.quizzes z where z.id = old.quiz_id and z.is_published)
     and not exists (select 1 from public.quiz_questions q where q.quiz_id = old.quiz_id) then
    raise exception 'a published quiz needs at least one question' using errcode = 'P0001';
  end if;
  return null;
end $$;
create constraint trigger quiz_questions_keep_one after delete on public.quiz_questions
  deferrable initially immediate
  for each row execute function public.quiz_questions_keep_one();

-- ---------------------------------------------------------------- RLS
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;

create policy quizzes_select on public.quizzes for select to authenticated
  using (public.is_class_teacher(class_id)
         or (is_published and public.is_class_student(class_id))
         or public.is_platform_admin());
create policy quizzes_insert on public.quizzes for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy quizzes_update on public.quizzes for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy quizzes_delete on public.quizzes for delete to authenticated
  using (public.is_class_teacher(class_id));

-- Only teachers read the question table (it holds the answers). Students go
-- through quiz_for_student() / quiz_result().
create policy quiz_questions_select on public.quiz_questions for select to authenticated
  using (public.is_class_teacher(class_id) or public.is_platform_admin());
create policy quiz_questions_insert on public.quiz_questions for insert to authenticated
  with check (public.is_class_teacher((select z.class_id from public.quizzes z where z.id = quiz_id)));
create policy quiz_questions_update on public.quiz_questions for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy quiz_questions_delete on public.quiz_questions for delete to authenticated
  using (public.is_class_teacher(class_id));

-- Attempts are written only by submit_quiz().
create policy quiz_attempts_select on public.quiz_attempts for select to authenticated
  using (student_id = public.current_active_user()
         or public.is_class_teacher(class_id) or public.is_platform_admin());

revoke all on public.quizzes, public.quiz_questions, public.quiz_attempts from anon, authenticated;
grant select, delete on public.quizzes to authenticated;
grant insert (class_id, title, is_published), update (title, is_published) on public.quizzes to authenticated;
grant select, delete on public.quiz_questions to authenticated;
grant insert (quiz_id, prompt, choices, correct_index, position),
      update (prompt, choices, correct_index, position) on public.quiz_questions to authenticated;
grant select on public.quiz_attempts to authenticated;

-- ---------------------------------------------------------------- RPCs

-- Questions without the answers, for a student who may take the quiz.
create function public.quiz_for_student(p_quiz uuid)
returns table (question_id uuid, prompt text, choices text[], q_position integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_class uuid;
begin
  select z.class_id into v_class from public.quizzes z where z.id = p_quiz and z.is_published;
  if v_class is null or not public.is_class_student(v_class) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select q.id, q.prompt, q.choices, q.position
    from public.quiz_questions q where q.quiz_id = p_quiz
    order by q.position, q.created_at;
end $$;

-- One attempt per student. Answers are indexes in question order (-1 = no answer).
create function public.submit_quiz(p_quiz uuid, p_answers smallint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class uuid;
  v_correct smallint[];
  v_score integer := 0;
  i integer;
begin
  select z.class_id into v_class from public.quizzes z where z.id = p_quiz and z.is_published;
  if v_uid is null or v_class is null or not public.is_class_student(v_class) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.quiz_attempts a where a.quiz_id = p_quiz and a.student_id = v_uid) then
    raise exception 'quiz already submitted' using errcode = 'P0001';
  end if;
  select array_agg(q.correct_index order by q.position, q.created_at) into v_correct
  from public.quiz_questions q where q.quiz_id = p_quiz;
  if coalesce(array_length(p_answers, 1), 0) <> coalesce(array_length(v_correct, 1), 0) then
    raise exception 'answers do not match the questions' using errcode = 'P0001';
  end if;
  for i in 1 .. array_length(v_correct, 1) loop
    if p_answers[i] = v_correct[i] then v_score := v_score + 1; end if;
  end loop;
  insert into public.quiz_attempts (quiz_id, class_id, student_id, answers, score, total)
  values (p_quiz, v_class, v_uid, p_answers, v_score, array_length(v_correct, 1));
  return jsonb_build_object('score', v_score, 'total', array_length(v_correct, 1));
end $$;

-- After submitting: each question with the student's answer and the right one.
create function public.quiz_result(p_quiz uuid)
returns table (prompt text, choices text[], chosen smallint, correct smallint)
language plpgsql stable security definer set search_path = '' as $$
declare v_attempt public.quiz_attempts%rowtype;
begin
  select * into v_attempt from public.quiz_attempts a
  where a.quiz_id = p_quiz and a.student_id = public.current_active_user();
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select q.prompt, q.choices, v_attempt.answers[(row_number() over (order by q.position, q.created_at))::int], q.correct_index
    from public.quiz_questions q where q.quiz_id = p_quiz
    order by q.position, q.created_at;
end $$;

revoke all on function public.quiz_for_student(uuid), public.submit_quiz(uuid, smallint[]), public.quiz_result(uuid) from public, anon;
grant execute on function public.quiz_for_student(uuid), public.submit_quiz(uuid, smallint[]), public.quiz_result(uuid) to authenticated;
