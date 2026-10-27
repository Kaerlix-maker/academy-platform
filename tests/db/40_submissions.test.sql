-- تسليم الواجبات وتصحيحها
begin;
select tests.seed();

-- an already-closed assignment for deadline tests
insert into public.assignments (class_id, title, is_published, due_at, created_by)
values (tests.id('c_a1'), 'واجب منتهي', true, now() - interval '1 hour', tests.id('t_a'));
insert into pg_temp.fx select 'as_closed', id from public.assignments where title = 'واجب منتهي';

select tests.login(tests.id('s1'));
set local role authenticated;

-- ---------------------------------------------------- submitting
select tests.lives(format('insert into public.submissions (assignment_id, content) values (%L, ''إجابتي'')', tests.id('as_a_pub')),
  'S1 submits the open assignment');
select tests.eq((select student_id from public.submissions where assignment_id = tests.id('as_a_pub')), tests.id('s1'),
  'submission is owned by the session user');
select tests.eq((select score from public.submissions where assignment_id = tests.id('as_a_pub')), null::numeric,
  'new submission has no score');
select tests.throws(format('insert into public.submissions (assignment_id, content, score) values (%L, ''x'', 20)', tests.id('as_a_pub')),
  'student cannot submit with a score', '42501');
select tests.throws(format('insert into public.submissions (assignment_id, student_id, content) values (%L, %L, ''x'')', tests.id('as_a_pub'), tests.id('s2')),
  'student cannot submit on behalf of another', '42501');
select tests.throws(format('insert into public.submissions (assignment_id, content) values (%L, ''x'')', tests.id('as_a_pub')),
  'only one submission per assignment', '23505');
select tests.throws(format('insert into public.submissions (assignment_id, content) values (%L, ''x'')', tests.id('as_a_draft')),
  'cannot submit an unpublished assignment', 'P0001');
select tests.throws(format('insert into public.submissions (assignment_id, content) values (%L, ''x'')', tests.id('as_b_pub')),
  'cannot submit to a class you are not in', '42501');
select tests.throws(format('insert into public.submissions (assignment_id, content) values (%L, ''x'')', tests.id('as_closed')),
  'cannot submit after the deadline', 'P0001');
select tests.throws(format('update public.submissions set content = repeat(''x'', 50001) where assignment_id = %L', tests.id('as_a_pub')),
  'answers over 50 000 characters are rejected', '23514');
select tests.lives(format('update public.submissions set content = ''إجابة معدلة'' where assignment_id = %L', tests.id('as_a_pub')),
  'S1 can edit answer before grading');
select tests.throws(format('update public.submissions set score = 20 where assignment_id = %L', tests.id('as_a_pub')),
  'S1 cannot grade self', '42501');

-- ---------------------------------------------------- other users
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select * from public.submissions'), 0::bigint, 'S2 cannot see S1 submission');
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select * from public.submissions'), 0::bigint, 'teacher B cannot see S1 submission');
update public.submissions set score = 0 where assignment_id = tests.id('as_a_pub');

-- ---------------------------------------------------- grading
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.submissions'), 1::bigint, 'teacher A sees the submission');
select tests.throws(format('update public.submissions set score = 25 where assignment_id = %L', tests.id('as_a_pub')),
  'score above max score is rejected', 'P0001');
select tests.throws(format('update public.submissions set score = -1 where assignment_id = %L', tests.id('as_a_pub')),
  'negative score is rejected', '23514');
select tests.throws(format('update public.submissions set content = ''غش'' where assignment_id = %L', tests.id('as_a_pub')),
  'teacher cannot change the student answer', '42501');
select tests.lives(format('update public.submissions set score = 15, feedback = ''عمل جيد'' where assignment_id = %L', tests.id('as_a_pub')),
  'teacher A grades the submission');
select tests.eq((select graded_by from public.submissions where assignment_id = tests.id('as_a_pub')), tests.id('t_a'),
  'grader is stamped');
select tests.eq((select graded_at is not null from public.submissions where assignment_id = tests.id('as_a_pub')), true,
  'grading time is stamped');

-- ---------------------------------------------------- after grading
select tests.login(tests.id('s1'));
select tests.eq((select score from public.submissions where assignment_id = tests.id('as_a_pub')), 15.00::numeric,
  'S1 sees the grade');
select tests.throws(format('update public.submissions set content = ''تغيير'' where assignment_id = %L', tests.id('as_a_pub')),
  'S1 cannot edit after grading', 'P0001');

reset role;
select tests.eq((select score from public.submissions where assignment_id = tests.id('as_a_pub')), 15.00::numeric,
  'teacher B did not alter the grade');

rollback;
