-- عزل البيانات: كل مستخدم يرى ما يخصه فقط
begin;
select tests.seed();

-- ---------------------------------------------------- not logged in
set local role anon;
select tests.throws('select * from public.profiles', 'anon cannot read profiles', '42501');
select tests.throws('select * from public.classes', 'anon cannot read classes', '42501');
select tests.throws('select * from public.lessons', 'anon cannot read lessons', '42501');
select tests.throws('select * from public.submissions', 'anon cannot read submissions', '42501');
reset role;

-- ---------------------------------------------------- student S1 (class A1)
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select id from public.academies'), 1::bigint, 'S1 sees exactly one academy');
select tests.eq((select id from public.academies), tests.id('ac_a'), 'S1 sees academy A');
select tests.eq(tests.count('select * from public.classes'), 1::bigint, 'S1 sees only class A1');
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'S1 sees only the published lesson of A1');
select tests.eq(tests.count(format('select * from public.lessons where id = %L', tests.id('l_a_draft'))), 0::bigint, 'S1 cannot see draft lesson');
select tests.eq(tests.count(format('select * from public.lessons where id = %L', tests.id('l_b_pub'))), 0::bigint, 'S1 cannot see lesson of teacher B');
select tests.eq(tests.count('select * from public.assignments'), 1::bigint, 'S1 sees only the published assignment of A1');
select tests.eq(tests.count('select * from public.profiles'), 2::bigint, 'S1 sees own profile and teacher A');
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('s2'))), 0::bigint, 'S1 cannot see another student');
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('t_b'))), 0::bigint, 'S1 cannot see teacher B');
select tests.eq(tests.count('select * from public.class_members'), 1::bigint, 'S1 sees only own membership');
select tests.eq(tests.count('select * from public.platform_admins'), 0::bigint, 'S1 cannot list admins');
select tests.throws('select * from public.join_attempts', 'join attempts are not readable', '42501');

-- ---------------------------------------------------- student S3 (no class)
select tests.login(tests.id('s3'));
select tests.eq(tests.count('select id from public.academies'), 0::bigint, 'S3 sees no academy');
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'S3 sees no class');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'S3 sees no lesson');
select tests.eq(tests.count('select * from public.profiles'), 1::bigint, 'S3 sees only own profile');

-- ---------------------------------------------------- teacher A
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select id from public.academies'), 1::bigint, 'teacher A sees only own academy');
select tests.eq(tests.count('select * from public.classes'), 1::bigint, 'teacher A sees only own class');
select tests.eq(tests.count('select * from public.lessons'), 2::bigint, 'teacher A sees own published + draft lessons');
select tests.eq(tests.count('select * from public.assignments'), 2::bigint, 'teacher A sees own assignments incl. draft');
select tests.eq(tests.count('select * from public.profiles'), 2::bigint, 'teacher A sees self and own student');
select tests.eq(tests.count(format('select * from public.profiles where id = %L', tests.id('s2'))), 0::bigint, 'teacher A cannot see student of teacher B');
select tests.eq(tests.count('select * from public.class_members'), 1::bigint, 'teacher A sees only own class roster');

-- ---------------------------------------------------- teacher B
select tests.login(tests.id('t_b'));
select tests.eq(tests.count(format('select * from public.classes where id = %L', tests.id('c_a1'))), 0::bigint, 'teacher B cannot see class of teacher A');
select tests.eq(tests.count(format('select * from public.lessons where class_id = %L', tests.id('c_a1'))), 0::bigint, 'teacher B cannot see lessons of teacher A');
select tests.eq(tests.count(format('select id from public.academies where id = %L', tests.id('ac_a'))), 0::bigint, 'teacher B cannot see academy A');

-- ---------------------------------------------------- platform admin
select tests.login(tests.id('adm'));
select tests.eq(tests.count('select * from public.classes'), 2::bigint, 'admin sees all classes');
select tests.eq(tests.count('select * from public.lessons'), 3::bigint, 'admin sees all lessons');
select tests.eq(tests.count('select * from public.profiles'), 6::bigint, 'admin sees all profiles');

rollback;
