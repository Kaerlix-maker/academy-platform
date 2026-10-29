-- اختبارات QCM: إخفاء الإجابات، التصحيح التلقائي، محاولة واحدة، والعزل
begin;
select tests.seed();

-- teacher A builds a quiz with 3 questions
select tests.login(tests.id('t_a'));
set local role authenticated;
create temp table qz (id uuid) on commit drop;
grant all on qz to authenticated;
with x as (insert into public.quizzes (class_id, title) values (tests.id('c_a1'), 'اختبار الدوال') returning id)
insert into qz select id from x;
select tests.throws('update public.quizzes set is_published = true', 'cannot publish a quiz without questions', 'P0001');
select tests.lives(format($q$insert into public.quiz_questions (quiz_id, prompt, choices, correct_index, position) values
  (%1$L, 'مشتقة e^x؟', array['e^x','x','1'], 0, 1),
  (%1$L, '2+2؟', array['3','4'], 1, 2),
  (%1$L, 'ln(1)؟', array['1','0','e'], 1, 3)$q$, (select id from qz)), 'teacher adds 3 questions');
select tests.throws(format($q$insert into public.quiz_questions (quiz_id, prompt, choices, correct_index) values (%L, 'خطأ', array['a','b'], 5)$q$, (select id from qz)),
  'correct answer must be one of the choices', '23514');
select tests.throws(format($q$insert into public.quiz_questions (quiz_id, prompt, choices, correct_index) values (%L, 'خطأ', array['a'], 0)$q$, (select id from qz)),
  'a question needs at least 2 choices', '23514');
select tests.lives('update public.quizzes set is_published = true', 'teacher publishes');

-- teacher B cannot see or add questions to it
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select 1 from public.quizzes'), 0::bigint, 'other teacher sees no quiz');
select tests.eq(tests.count('select 1 from public.quiz_questions'), 0::bigint, 'other teacher sees no questions');
select tests.throws(format($q$insert into public.quiz_questions (quiz_id, prompt, choices, correct_index) values (%L, 'دخيل', array['a','b'], 0)$q$, (select id from qz)),
  'other teacher cannot add questions', '42501');

-- student S1: sees the quiz, never the answers
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.quizzes'), 1::bigint, 'student sees the published quiz');
select tests.eq(tests.count('select 1 from public.quiz_questions'), 0::bigint, 'student cannot read the question table (answers)');
select tests.eq(tests.count(format('select * from public.quiz_for_student(%L)', (select id from qz))), 3::bigint, 'student gets the 3 questions without answers');
select tests.throws(format('select * from public.quiz_result(%L)', (select id from qz)), 'no result before submitting', '42501');
select tests.throws(format('select public.submit_quiz(%L, array[0]::smallint[])', (select id from qz)), 'wrong number of answers is refused', 'P0001');
select tests.eq((public.submit_quiz((select id from qz), array[0,0,1]::smallint[]))->>'score', '2', 'auto grading: 2 of 3');
select tests.throws(format('select public.submit_quiz(%L, array[0,1,1]::smallint[])', (select id from qz)), 'only one attempt', 'P0001');
select tests.eq(tests.count(format('select * from public.quiz_result(%L) where chosen = correct', (select id from qz))), 2::bigint, 'result shows 2 right answers');
select tests.throws('insert into public.quiz_attempts (quiz_id, class_id, student_id, answers, score, total) select id, null, null, array[0], 99, 1 from qz',
  'student cannot write a fake attempt', '42501');

-- other students
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.quizzes'), 0::bigint, 'student of another class sees no quiz');
select tests.throws(format('select * from public.quiz_for_student(%L)', (select id from qz)), 'other student cannot load questions', '42501');
select tests.throws(format('select public.submit_quiz(%L, array[0,1,1]::smallint[])', (select id from qz)), 'other student cannot submit', '42501');
select tests.eq(tests.count('select 1 from public.quiz_attempts'), 0::bigint, 'other student sees no attempts');

-- teacher sees the score; questions are frozen once answered
select tests.login(tests.id('t_a'));
select tests.eq((select score from public.quiz_attempts), 2, 'teacher sees the student score');
select tests.throws('update public.quiz_questions set correct_index = 0', 'answered quiz cannot be edited', 'P0001');
select tests.throws('delete from public.quiz_questions', 'answered quiz questions cannot be deleted', 'P0001');
select tests.lives('delete from public.quizzes', 'teacher can still delete the whole quiz');
select tests.eq(tests.count('select 1 from public.quiz_attempts'), 0::bigint, 'attempts go with it');

-- unpublished quiz is invisible to students; unpaid student is locked out
with x as (insert into public.quizzes (class_id, title) values (tests.id('c_a1'), 'مسودة') returning id)
insert into qz select id from x;
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.quizzes'), 0::bigint, 'draft quiz is hidden');

reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.quizzes', 'anon cannot read quizzes', '42501');
rollback;
