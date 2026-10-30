-- التدريب الذكي: الفصول، نسب النجاح، اختيار الأسئلة، منع التسريب، والعزل
begin;
select tests.seed();

-- Teacher A: a practice pool (2 chapters) and a graded quiz (chapter "الهندسة")
reset role;
create temp table z (k text primary key, id uuid) on commit drop;
grant all on z to authenticated;
with x as (insert into public.quizzes (class_id, title, kind, created_by) values (tests.id('c_a1'), 'بنك التدريب', 'practice', tests.id('t_a')) returning id)
insert into z select 'pool', id from x;
with x as (insert into public.quizzes (class_id, title, created_by) values (tests.id('c_a1'), 'اختبار الهندسة', tests.id('t_a')) returning id)
insert into z select 'exam', id from x;
insert into public.quiz_questions (quiz_id, prompt, choices, correct_index, chapter, position)
select (select id from z where k = 'pool'), 'دوال ' || g, array['a','b','c'], 0, 'الدوال', g from generate_series(1, 6) g;
insert into public.quiz_questions (quiz_id, prompt, choices, correct_index, chapter, position)
select (select id from z where k = 'pool'), 'احتمالات ' || g, array['a','b'], 1, 'الاحتمالات', 10 + g from generate_series(1, 6) g;
insert into public.quiz_questions (quiz_id, prompt, choices, correct_index, chapter, position)
select (select id from z where k = 'exam'), 'هندسة ' || g, array['a','b'], 0, 'الهندسة', g from generate_series(1, 2) g;
update public.quizzes set is_published = true where id in (select id from z);

select tests.login(tests.id('s1'));
set local role authenticated;

-- graded quiz questions are NOT in practice before the student took the quiz
select tests.eq(tests.count('select 1 from public.start_practice(tests.id(''c_a1''), 20) where chapter = ''الهندسة'''), 0::bigint,
  'questions of an untaken graded quiz never appear in practice');
select tests.throws(format('select public.quiz_for_student(%L)', (select id from z where k = 'pool')), 'a practice pool cannot be taken as a graded quiz', '42501');

-- first practice: 10 questions, at most 5 per chapter, no answers leaked
create temp table s1 as select * from public.start_practice(tests.id('c_a1'), 10);
select tests.eq((select count(*) from s1)::int, 10, 'practice returns 10 questions');
select tests.eq((select max(c) from (select count(*) c from s1 group by chapter) x)::int, 5, 'at most 5 per chapter');
select tests.eq((select count(*) from information_schema.columns where table_name = 's1' and column_name = 'correct_index')::int, 0,
  'practice questions come without the answers');

-- answer: all الدوال right, all الاحتمالات wrong
create temp table r1 as select * from public.submit_practice(tests.id('c_a1'),
  (select jsonb_agg(jsonb_build_object('q', question_id, 'a', 0)) from s1));
select tests.eq((select count(*) filter (where ok) from r1)::int, 5, 'grading: 5 right (الدوال, answer a)');
select tests.eq((select count(*) filter (where not ok) from r1)::int, 5, 'grading: 5 wrong (الاحتمالات, answer is b)');
select tests.eq((select accuracy from public.my_mastery(tests.id('c_a1')) where chapter = 'الدوال'), 100::numeric, 'mastery الدوال = 100%');
select tests.eq((select accuracy from public.my_mastery(tests.id('c_a1')) where chapter = 'الاحتمالات'), 0::numeric, 'mastery الاحتمالات = 0%');

-- next practice starts with the weak chapter, preferring the questions answered wrong / unseen
create temp table s2 as select *, row_number() over () n from public.start_practice(tests.id('c_a1'), 5);
select tests.eq((select count(*) from s2 where chapter = 'الاحتمالات')::int, 5, 'a 5-question set is all from the weakest chapter');

-- cheating attempts
reset role;
create temp table geo as select id from public.quiz_questions where chapter = 'الهندسة' limit 1;
grant select on geo to authenticated;
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq((select count(*) from public.submit_practice(tests.id('c_a1'),
  jsonb_build_array(jsonb_build_object('q', (select id from geo), 'a', 0))))::int, 0,
  'submitting an untaken exam question reveals nothing');
select tests.throws('insert into public.question_answers (question_id, student_id, class_id, chosen, correct, source) select id, auth.uid(), tests.id(''c_a1''), 0, true, ''practice'' from public.quiz_questions limit 1',
  'answers cannot be written directly', '42501');

-- after taking the graded quiz, its questions join practice
select public.submit_quiz((select id from z where k = 'exam'), array[0, 1]::smallint[]);
select tests.eq((select accuracy from public.my_mastery(tests.id('c_a1')) where chapter = 'الهندسة'), 50::numeric, 'graded quiz answers count in mastery (1 of 2)');
select tests.eq(tests.count('select 1 from public.start_practice(tests.id(''c_a1''), 20) where chapter = ''الهندسة'''), 2::bigint,
  'after the quiz, its questions are available for practice');

-- recent answers matter: 10 more right answers in الاحتمالات lift it to 100%
-- (the student cannot read quiz_questions: ids come from the practice set itself)
select tests.throws(format('select * from public.submit_practice(%L, null)', tests.id('c_a1')), 'an empty answer list is refused', 'P0001');
create temp table s3 as select question_id from public.start_practice(tests.id('c_a1'), 20) where chapter = 'الاحتمالات';
select tests.eq((select count(*) from s3)::int, 5, 'weak chapter offers its 5 best questions');
select public.submit_practice(tests.id('c_a1'), (select jsonb_agg(jsonb_build_object('q', question_id, 'a', 1)) from s3));
select public.submit_practice(tests.id('c_a1'), (select jsonb_agg(jsonb_build_object('q', question_id, 'a', 1)) from s3));
select tests.eq((select accuracy from public.my_mastery(tests.id('c_a1')) where chapter = 'الاحتمالات'), 100::numeric, 'mastery uses the last 10 answers');

-- other student / other class / teacher / parent views
select tests.login(tests.id('s2'));
select tests.throws(format('select * from public.start_practice(%L)', tests.id('c_a1')), 'student of another class cannot practise', '42501');
select tests.throws(format('select * from public.my_mastery(%L)', tests.id('c_a1')), 'or read mastery', '42501');
select tests.eq(tests.count('select 1 from public.question_answers'), 0::bigint, 'and sees no answers');

select tests.login(tests.id('t_a'));
select tests.eq((select students from public.class_mastery(tests.id('c_a1')) where chapter = 'الهندسة'), 1, 'teacher sees class mastery');
select tests.eq((select struggling from public.class_mastery(tests.id('c_a1')) where chapter = 'الهندسة'), 0, 'S1 at 50% is not counted as struggling (< 50)');
select tests.login(tests.id('t_b'));
select tests.throws(format('select * from public.class_mastery(%L)', tests.id('c_a1')), 'other teacher cannot see it', '42501');

reset role;
insert into public.parent_links (parent_id, student_id) values (tests.create_user('p@test.dz', 'parent', 'وليّ'), tests.id('s1'));
select tests.login((select id from public.profiles where full_name = 'وليّ'));
set local role authenticated;
select tests.eq((select count(*) from public.parent_child_mastery(tests.id('s1')))::int, 3, 'parent sees the 3 chapters of their child');
select tests.throws(format('select * from public.parent_child_mastery(%L)', tests.id('s2')), 'but not another student', '42501');
rollback;
