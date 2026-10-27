-- إعدادات الدفع وأدوات الإدارة
begin;
select tests.seed();

insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd, platform_fee_dzd, method, status)
values (tests.id('s1'), tests.id('c_a1'), tests.id('t_a'), public.current_period(), 1500, 500, 'baridimob', 'confirmed'),
       (tests.id('s2'), tests.id('c_b1'), tests.id('t_b'), public.current_period(), 2000, 500, 'baridimob', 'pending');

-- ---------------------------------------------------- non-admins are refused
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.throws('select public.update_payment_details(''x'', ''00799999000000000000'', null)', 'teacher cannot set payment details', '42501');
select tests.throws('select * from public.admin_list_users()', 'teacher cannot list users', '42501');
select tests.throws('select * from public.admin_teacher_balances()', 'teacher cannot list balances', '42501');
select tests.throws('select public.admin_overview()', 'teacher cannot read the overview', '42501');
select tests.login(tests.id('s1'));
select tests.throws('select * from public.admin_list_users()', 'student cannot list users', '42501');

-- ---------------------------------------------------- admin
select tests.login(tests.id('adm'));
select tests.lives('select public.update_payment_details(''Yahia Academy'', ''0079 9999 0000 1234 5678'', ''0001234567 89'')',
  'admin saves payment details (spaces in RIP are removed)');
select tests.eq((select baridimob_rip from public.platform_settings), '00799999000012345678', 'RIP stored as 20 digits');
select tests.throws('select public.update_payment_details(''x'', ''123'', null)', 'a RIP that is not 20 digits is rejected', '23514');

select tests.eq((select count(*) from public.admin_list_users()), 6::bigint, 'admin lists all users');
select tests.eq((select email from public.admin_list_users('teacher.a')), 'teacher.a@test.dz', 'search by email works');
select tests.eq((select count(*) from public.admin_list_users('أحمد')), 1::bigint, 'search by name works');
select tests.eq((select is_admin from public.admin_list_users('admin@')), true, 'admin flag is reported');

select tests.eq((select balance_dzd from public.admin_teacher_balances() where teacher_id = tests.id('t_a')), 1000::bigint, 'teacher A is owed 1000');
select tests.eq((select count(*) from public.admin_teacher_balances() where teacher_id = tests.id('t_b')), 0::bigint, 'pending payments do not count');

select tests.eq((public.admin_overview() ->> 'pending_payments')::int, 1, 'overview counts pending payments');
select tests.eq((public.admin_overview() ->> 'month_platform_dzd')::int, 500, 'overview sums this month platform fees');
select tests.eq((public.admin_overview() ->> 'owed_to_teachers_dzd')::int, 1000, 'overview shows what is owed to teachers');

select tests.lives(format('select public.record_teacher_payout(%L, 400, ''CCP-1'')', tests.id('t_a')), 'admin pays 400');
select tests.eq((public.admin_overview() ->> 'owed_to_teachers_dzd')::int, 600, 'owed amount drops after a payout');

-- everyone logged in can read where to pay
select tests.login(tests.id('s2'));
select tests.eq((select baridimob_rip from public.platform_settings), '00799999000012345678', 'students can read the RIP to pay');

rollback;
