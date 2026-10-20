-- منع رفع الصلاحيات والتلاعب ببيانات الآخرين
begin;
select tests.seed();

-- sign-up cannot create an admin or any unknown account type
insert into pg_temp.fx values ('hacker', tests.create_user('hacker@test.dz', 'admin', 'محاول'));
insert into pg_temp.fx values ('noname', tests.create_user('noname@test.dz', 'student', ' '));
select tests.eq((select account_type::text from public.profiles where id = tests.id('hacker')),
  'student', 'sign-up with account_type=admin becomes a plain student');
select tests.eq((select count(*) from public.platform_admins where user_id = tests.id('hacker')),
  0::bigint, 'sign-up never creates an admin');
select tests.eq((select full_name from public.profiles where id = tests.id('noname')),
  'مستخدم', 'empty name falls back to a safe default');

select tests.login(tests.id('s1'));
set local role authenticated;

-- ---------------------------------------------------- student self-escalation
select tests.throws(format('update public.profiles set account_type = ''teacher'' where id = %L', tests.id('s1')),
  'student cannot change own account type', '42501');
select tests.throws(format('update public.profiles set suspended_at = null where id = %L', tests.id('s1')),
  'student cannot touch suspension flag', '42501');
select tests.throws(format('insert into public.platform_admins (user_id) values (%L)', tests.id('s1')),
  'student cannot make self admin', '42501');
select tests.lives(format('update public.profiles set full_name = ''اسم جديد'' where id = %L', tests.id('s1')),
  'student can rename self');
select tests.throws(format('update public.profiles set full_name = ''x'' where id = %L', tests.id('s1')),
  'name shorter than 2 chars is rejected', '23514');
update public.profiles set full_name = 'تخريب' where id = tests.id('t_a');
select tests.throws(format('insert into public.academies (owner_id, name) values (%L, ''أكاديمية مزيفة'')', tests.id('s1')),
  'student cannot create an academy', '42501');
select tests.throws(format('insert into public.lessons (class_id, title) values (%L, ''درس'')', tests.id('c_a1')),
  'student cannot add a lesson', '42501');
select tests.throws(format('insert into public.class_members (class_id, student_id) values (%L, %L)', tests.id('c_b1'), tests.id('s1')),
  'student cannot add self to a class directly', '42501');
update public.lessons set title = 'مخترق' where id = tests.id('l_a_pub');

-- ---------------------------------------------------- teacher B vs teacher A
select tests.login(tests.id('t_b'));
select tests.throws(format('insert into public.academies (owner_id, name) values (%L, ''أكاديمية ثانية'')', tests.id('t_b')),
  'a teacher has only one academy', '23505');
select tests.throws(format('insert into public.academies (owner_id, name) values (%L, ''باسم غيري'')', tests.id('t_a')),
  'teacher cannot create academy owned by someone else', '42501');
select tests.throws(format('insert into public.classes (academy_id, name) values (%L, ''قسم دخيل'')', tests.id('ac_a')),
  'teacher B cannot add a class to academy A', '42501');
select tests.throws(format('insert into public.lessons (class_id, title) values (%L, ''درس دخيل'')', tests.id('c_a1')),
  'teacher B cannot add a lesson to class A1', '42501');
update public.lessons set title = 'مخترق' where id = tests.id('l_a_pub');
delete from public.lessons where id = tests.id('l_a_pub');
update public.class_members set status = 'removed' where class_id = tests.id('c_a1');
update public.classes set name = 'مخترق' where id = tests.id('c_a1');

-- ---------------------------------------------------- teacher A limits
select tests.login(tests.id('t_a'));
select tests.throws(format('update public.lessons set class_id = %L where id = %L', tests.id('c_b1'), tests.id('l_a_pub')),
  'a lesson cannot be moved to another class', '42501');
select tests.throws(format('update public.classes set academy_id = %L where id = %L', tests.id('ac_b'), tests.id('c_a1')),
  'a class cannot be moved to another academy', '42501');
select tests.throws(format('update public.classes set join_code = ''AAAAAAAA'' where id = %L', tests.id('c_a1')),
  'join code cannot be set by hand', '42501');
select tests.throws(format('delete from public.classes where id = %L', tests.id('c_a1')),
  'classes cannot be deleted (archive instead)', '42501');
select tests.lives(format('insert into public.lessons (class_id, title, is_published) values (%L, ''درس جديد'', true)', tests.id('c_a1')),
  'teacher A can add a lesson to own class');
select tests.eq((select created_by from public.lessons where title = 'درس جديد'), tests.id('t_a'),
  'author is stamped from the session, not from input');
select tests.eq((select published_at is not null from public.lessons where title = 'درس جديد'), true,
  'published_at is set on publish');

-- ---------------------------------------------------- verify nothing leaked through
reset role;
select tests.eq((select full_name from public.profiles where id = tests.id('t_a')), 'الأستاذ أحمد', 'teacher A name untouched by S1');
select tests.eq((select title from public.lessons where id = tests.id('l_a_pub')), 'الدوال الأسية', 'lesson untouched by S1 and teacher B');
select tests.eq((select name from public.classes where id = tests.id('c_a1')), 'رياضيات 3 ثانوي', 'class untouched by teacher B');
select tests.eq((select status::text from public.class_members where class_id = tests.id('c_a1') and student_id = tests.id('s1')), 'active', 'roster untouched by teacher B');

-- ---------------------------------------------------- suspension
update public.profiles set suspended_at = now() where id = tests.id('t_a');
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'suspended teacher loses access to classes');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'suspended teacher loses access to lessons');
select tests.throws(format('insert into public.lessons (class_id, title) values (%L, ''درس'')', tests.id('c_a1')),
  'suspended teacher cannot write', '42501');

rollback;
