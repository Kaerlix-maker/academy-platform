-- البحث برمز العلامة المائية
begin;
select tests.seed();
select tests.login(tests.id('adm'));
set local role authenticated;
select tests.eq((select count(*) from public.admin_list_users(upper(left(tests.id('s1')::text, 8))))::int, 1, 'admin finds a student by watermark code (upper case)');
select tests.eq((select id from public.admin_list_users(left(tests.id('s1')::text, 8))), tests.id('s1'), '...and it is the right student');
select tests.eq((select count(*) from public.admin_list_users('zzzzzzzz'))::int, 0, 'a code that is not hex matches nobody');
select tests.login(tests.id('t_a'));
select tests.throws(format('select * from public.admin_list_users(%L)', left(tests.id('s1')::text, 8)), 'teachers cannot search users', '42501');
rollback;
