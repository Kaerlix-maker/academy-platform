-- مدارس الدعم: صاحب المدرسة، أساتذتها، أقسامهم، وتوزيع المستحقات
begin;
select tests.seed();

-- teacher C joins school A (owned by teacher A); teacher B stays independent
insert into pg_temp.fx values ('t_c', tests.create_user('teacher.c@test.dz', 'teacher', 'الأستاذ كريم'));
create temp table v (k text primary key, val text) on commit drop;
insert into v values ('invite_a', (select teacher_invite_code from public.academies where id = tests.id('ac_a')));
grant select, insert, update on v to authenticated;
create function pg_temp.v(p text) returns text language sql as $$ select val from pg_temp.v where k = p $$;

select tests.eq(pg_temp.v('invite_a') ~ '^T[A-HJ-NP-Z2-9]{9}$', true, 'teacher invite code has the T + 9 format');

-- ---------------------------------------------------- invite code is private to the owner
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.throws('select teacher_invite_code from public.academies', 'students cannot read the invite code', '42501');
select tests.eq(public.my_teacher_invite_code(), null::text, 'a student has no invite code');
select tests.throws(format('select public.join_academy_as_teacher(%L)', pg_temp.v('invite_a')),
  'students cannot join as teachers', '42501');
select tests.login(tests.id('t_a'));
select tests.eq(public.my_teacher_invite_code(), pg_temp.v('invite_a'), 'owner reads own invite code');

-- ---------------------------------------------------- joining
select tests.login(tests.id('t_c'));
select tests.eq(public.join_academy_as_teacher('TWRONGCODE'), null::uuid, 'wrong invite code is refused');
select tests.eq(public.join_academy_as_teacher(lower(pg_temp.v('invite_a'))), tests.id('ac_a'), 'teacher C joins school A');
select tests.eq(public.join_academy_as_teacher(pg_temp.v('invite_a')), tests.id('ac_a'), 'joining twice is harmless');
select tests.login(tests.id('t_a'));
select tests.throws(format('select public.join_academy_as_teacher(%L)', pg_temp.v('invite_a')),
  'owner cannot join own academy as staff', 'P0001');

-- ---------------------------------------------------- what teacher C sees before having a class
select tests.login(tests.id('t_c'));
select tests.eq(tests.count('select id from public.academies'), 1::bigint, 'teacher C sees school A');
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'teacher C sees no class yet');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'teacher C sees no lessons of other teachers');
select tests.eq(tests.count('select * from public.payments'), 0::bigint, 'teacher C sees no payments');

-- ---------------------------------------------------- teacher C creates a class for themself
select tests.lives(format('insert into public.classes (academy_id, name, monthly_price_dzd) values (%L, ''فيزياء كريم'', 1200)', tests.id('ac_a')),
  'teacher C creates a class in school A');
select tests.eq((select teacher_id from public.classes where name = 'فيزياء كريم'), tests.id('t_c'), 'the class is assigned to teacher C');
insert into v values ('c_c', (select id::text from public.classes where name = 'فيزياء كريم'));
select tests.throws(format('insert into public.classes (academy_id, name, monthly_price_dzd, teacher_id) values (%L, ''قسم باسم غيري'', 1200, %L)', tests.id('ac_a'), tests.id('t_a')),
  'teacher C cannot create a class assigned to someone else', '42501');
select tests.throws(format('update public.classes set teacher_id = %L where id = %L', tests.id('t_a'), pg_temp.v('c_c')),
  'teacher C cannot reassign a class', '42501');
select tests.lives(format('insert into public.lessons (class_id, title, is_published) values (%L, ''درس كريم'', true)', pg_temp.v('c_c')),
  'teacher C publishes a lesson in own class');
select tests.throws(format('insert into public.lessons (class_id, title) values (%L, ''دخيل'')', tests.id('c_a1')),
  'teacher C cannot add a lesson to the owner''s class', '42501');
select tests.throws(format('insert into public.classes (academy_id, name, monthly_price_dzd) values (%L, ''دخيل'', 1200)', tests.id('ac_b')),
  'teacher C cannot add a class to another academy');

-- ---------------------------------------------------- owner manages everything in the school
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.classes'), 2::bigint, 'owner sees all school classes');
select tests.eq(tests.count(format('select * from public.lessons where class_id = %L', pg_temp.v('c_c'))), 1::bigint, 'owner sees teacher C lessons');
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('t_c'))), 1::bigint, 'owner sees staff profile');
select tests.throws(format('update public.classes set teacher_id = %L where id = %L', tests.id('t_b'), pg_temp.v('c_c')),
  'cannot assign a class to a teacher outside the school', 'P0001');
select tests.lives(format('update public.classes set teacher_id = %L where id = %L', tests.id('t_c'), tests.id('c_a1')),
  'owner assigns class A1 to teacher C');

-- ---------------------------------------------------- students see the right people
select tests.login(tests.id('s1'));
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('t_c'))), 1::bigint, 'student sees the teacher of their class');
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('t_a'))), 1::bigint, 'student still sees the school owner');

-- ---------------------------------------------------- teacher B (independent) sees nothing of the school
select tests.login(tests.id('t_b'));
select tests.eq(tests.count(format('select * from public.classes where academy_id = %L', tests.id('ac_a'))), 0::bigint, 'independent teacher B sees no class of school A');
select tests.eq(tests.count(format('select * from public.academy_teachers where academy_id = %L', tests.id('ac_a'))), 0::bigint, 'teacher B cannot list school A staff');

-- ---------------------------------------------------- removal
select tests.login(tests.id('t_c'));
update public.academy_teachers set status = 'removed' where teacher_id = tests.id('t_c');
select tests.eq((select status::text from public.academy_teachers where teacher_id = tests.id('t_c')), 'active', 'teacher cannot change own staff status');
select tests.login(tests.id('t_a'));
select tests.lives(format('update public.academy_teachers set status = ''removed'' where teacher_id = %L', tests.id('t_c')), 'owner removes teacher C');
select tests.login(tests.id('t_c'));
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'removed teacher loses access to their classes');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'removed teacher loses access to lessons');
select tests.throws(format('select public.join_academy_as_teacher(%L)', pg_temp.v('invite_a')), 'removed teacher cannot rejoin with the code', 'P0001');
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.classes'), 2::bigint, 'owner keeps the classes after removing a teacher');

-- ---------------------------------------------------- staff payouts
reset role;
update public.academy_teachers set status = 'active' where teacher_id = tests.id('t_c');
insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd, platform_fee_dzd, method, status)
values (tests.id('s1'), tests.id('c_a1'), tests.id('t_a'), public.current_period(), 1500, 500, 'baridimob', 'confirmed');

select tests.login(tests.id('t_c'));
set local role authenticated;
select tests.throws(format('select public.record_staff_payout(%L, 100)', tests.id('t_c')), 'a staff teacher cannot record payouts', '42501');
select tests.login(tests.id('t_a'));
select tests.throws(format('select public.record_staff_payout(%L, 100)', tests.id('t_b')), 'cannot pay a teacher outside the school', 'P0001');
select tests.throws(format('select public.record_staff_payout(%L, 1001)', tests.id('t_c')), 'cannot distribute more than earned (1000)', 'P0001');
select tests.lives(format('select public.record_staff_payout(%L, 700, ''أجرة أكتوبر'')', tests.id('t_c')), 'owner records 700 DZD to teacher C');
select tests.throws(format('select public.record_staff_payout(%L, 400)', tests.id('t_c')), 'second payout cannot exceed what is left (300)', 'P0001');
select tests.login(tests.id('t_c'));
select tests.eq((select sum(amount_dzd) from public.staff_payouts)::int, 700, 'teacher C sees what they received');
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select * from public.staff_payouts'), 0::bigint, 'students cannot see staff payouts');

-- ---------------------------------------------------- regenerate invite code
select tests.login(tests.id('t_c'));
select tests.throws('select public.regenerate_teacher_invite_code()', 'staff cannot regenerate the invite code', '42501');
select tests.login(tests.id('t_a'));
select tests.eq(public.regenerate_teacher_invite_code() <> pg_temp.v('invite_a'), true, 'owner regenerates the invite code');
select tests.login(tests.id('t_b'));
select tests.eq(public.join_academy_as_teacher(pg_temp.v('invite_a')), null::uuid, 'old invite code stops working');

rollback;
