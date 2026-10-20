-- الانضمام إلى قسم بالكود، الطرد، الأرشفة، تغيير الكود، الحد من التخمين
begin;
select tests.seed();

create temp table codes (k text primary key, code text) on commit drop;
insert into codes select 'a1', join_code from public.classes where id = tests.id('c_a1');
grant select, insert, update on codes to authenticated;

select tests.eq((select char_length(code) from codes where k = 'a1'), 8, 'join code has 8 characters');
select tests.eq((select code ~ '^[A-HJ-NP-Z2-9]{8}$' from codes where k = 'a1'), true, 'join code uses unambiguous alphabet');

-- ---------------------------------------------------- S3 joins A1
select tests.login(tests.id('s3'));
set local role authenticated;
select tests.eq(public.join_class('  ' || lower((select code from codes where k = 'a1')) || ' '), tests.id('c_a1'),
  'code is case- and space-insensitive');
select tests.eq(tests.count('select * from public.classes'), 1::bigint, 'S3 now sees class A1');
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'S3 now sees the published lesson');
select tests.eq(public.join_class((select code from codes where k = 'a1')), tests.id('c_a1'), 'joining twice is harmless');
select tests.eq(tests.count('select * from public.class_members'), 1::bigint, 'no duplicate membership');

-- ---------------------------------------------------- teacher cannot join as student
select tests.login(tests.id('t_b'));
select tests.throws(format('select public.join_class(%L)', (select code from codes where k = 'a1')),
  'teachers cannot join a class as students', '42501');

-- ---------------------------------------------------- removal
select tests.login(tests.id('t_b'));
update public.class_members set status = 'removed' where student_id = tests.id('s1');
select tests.login(tests.id('t_a'));
select tests.lives(format('update public.class_members set status = ''removed'' where class_id = %L and student_id = %L',
  tests.id('c_a1'), tests.id('s1')), 'teacher A removes S1');
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'removed student loses the class');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'removed student loses the lessons');
select tests.throws(format('select public.join_class(%L)', (select code from codes where k = 'a1')),
  'removed student cannot rejoin with the code', 'P0001');

-- ---------------------------------------------------- regenerate code
select tests.login(tests.id('t_b'));
select tests.throws(format('select public.regenerate_join_code(%L)', tests.id('c_a1')),
  'teacher B cannot regenerate code of class A1', '42501');
select tests.login(tests.id('t_a'));
insert into codes values ('old', (select code from codes where k = 'a1'));
update codes set code = public.regenerate_join_code(tests.id('c_a1')) where k = 'a1';
select tests.eq((select code from codes where k = 'a1') <> (select code from codes where k = 'old'), true, 'regenerated code differs');
select tests.eq((select code from codes where k = 'a1') = (select join_code from public.classes where id = tests.id('c_a1')),
  true, 'new code is stored');

select tests.login(tests.id('s2'));
select tests.eq(public.join_class((select code from codes where k = 'old')), null::uuid, 'old code stops working');

-- ---------------------------------------------------- archived class
select tests.login(tests.id('t_a'));
select tests.lives(format('update public.classes set is_archived = true where id = %L', tests.id('c_a1')), 'teacher archives class');
select tests.login(tests.id('s2'));
select tests.eq(public.join_class((select code from codes where k = 'a1')), null::uuid, 'archived class cannot be joined');

-- ---------------------------------------------------- brute-force limit
select tests.login(tests.id('s2'));
select tests.eq(public.join_class('WRONG' || g::text), null::uuid, 'wrong code ' || g) from generate_series(1, 7) g;
-- s2 failures so far: old code (1) + archived (1) + 7 = 9; one more reaches 10
select tests.eq(public.join_class('ZZZZZZZZ'), null::uuid, 'tenth wrong code still answered');
select tests.throws('select public.join_class(''ANYCODE1'')', 'eleventh attempt within the hour is blocked', 'P0001');

-- ---------------------------------------------------- anonymous
reset role;
select tests.logout();
set local role anon;
select tests.throws('select public.join_class(''ABCDEFGH'')', 'anonymous users cannot call join_class', '42501');

rollback;
