-- الأستاذ يستلم دفعات طلابه بنفسه، ويدفع عمولة المنصة شهريًا
begin;
select tests.seed();
update public.class_members set joined_at = now() - interval '10 days' where student_id = tests.id('s1');
insert into public.class_members (class_id, student_id, joined_at) values (tests.id('c_a1'), tests.id('s3'), now() - interval '10 days');
insert into storage.objects (bucket_id, name) values
  ('payment-receipts', tests.id('s1') || '/recu.jpg'),
  ('payment-receipts', tests.id('s3') || '/recu.jpg'),
  ('payment-receipts', tests.id('t_a') || '/fees.jpg');
update public.platform_settings set payee_name = 'المنصة', baridimob_rip = '00799999000000000001' where id;
create temp table v (k text primary key, val text) on commit drop;
grant select, insert on v to authenticated;
create function pg_temp.v(p text) returns text language sql as $$ select val from pg_temp.v where k = p $$;

-- ------------------------------------------------ the teacher chooses to collect directly
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.throws('select public.update_collection_settings(true, ''أحمد'', null, null)', 'direct collection needs a RIP', 'P0001');
select tests.throws('select public.update_collection_settings(true, ''أحمد'', ''123'', null)', 'RIP must be 20 digits', 'P0001');
select tests.throws('update public.academies set collects_directly = true', 'cannot set it on the table directly', '42501');
select public.update_collection_settings(true, 'أحمد بن علي', '0079 9999 0000 0000 0002', '12345 67');
select tests.eq(public.my_collection_settings() ->> 'rip', '00799999000000000002', 'RIP stored without spaces');
select tests.login(tests.id('s1'));
select tests.throws('select public.update_collection_settings(false, null, null, null)', 'students cannot change it', '42501');

-- ------------------------------------------------ students see where to pay
select tests.eq(public.payee_for_class(tests.id('c_a1')) ->> 'collector', 'teacher', 'student of A pays the teacher');
select tests.eq(public.payee_for_class(tests.id('c_a1')) ->> 'rip', '00799999000000000002', '...on the teacher''s RIP');
select tests.eq(public.payee_for_class(tests.id('c_b1')), null::jsonb, 'nothing for a class you are not in');
select tests.login(tests.id('s2'));
select tests.eq(public.payee_for_class(tests.id('c_b1')) ->> 'collector', 'platform', 'other teachers still use the platform RIP');
select tests.throws('select baridimob_rip from public.academies', 'the RIP column is not readable directly', '42501');

-- ------------------------------------------------ payment goes to the teacher, who reviews it
select tests.login(tests.id('s1'));
insert into v values ('p1', public.submit_baridimob_payment(tests.id('c_a1'), public.current_period(), 'TX111', tests.id('s1') || '/recu.jpg')::text);
select tests.eq((select collected_by::text from public.payments where id = pg_temp.v('p1')::uuid), 'teacher', 'payment is collected by the teacher');
select tests.eq(tests.count('select 1 from public.lessons'), 1::bigint, 'a fresh pending payment opens the lessons');
reset role;
update public.payments set submitted_at = now() - interval '8 days' where id = pg_temp.v('p1')::uuid;
set local role authenticated;
select tests.eq(tests.count('select 1 from public.lessons'), 0::bigint, '...but not when nobody reviewed it for 8 days');
select tests.throws(format('select public.teacher_review_payment(%L, true)', pg_temp.v('p1')), 'a student cannot confirm his own payment', '42501');

select tests.login(tests.id('t_b'));
select tests.throws(format('select public.teacher_review_payment(%L, true)', pg_temp.v('p1')), 'another teacher cannot confirm it', '42501');
select tests.eq(tests.count(format('select 1 from storage.objects where name = %L', tests.id('s1') || '/recu.jpg')), 0::bigint, 'another teacher cannot see the receipt');

select tests.login(tests.id('t_a'));
select tests.eq(tests.count(format('select 1 from storage.objects where name = %L', tests.id('s1') || '/recu.jpg')), 1::bigint, 'the teacher sees the receipt');
select tests.throws(format('select public.teacher_review_payment(%L, false, '''')', pg_temp.v('p1')), 'rejecting needs a reason', 'P0001');
select public.teacher_review_payment(pg_temp.v('p1')::uuid, true);
select tests.throws(format('select public.teacher_review_payment(%L, false, ''خطأ'')', pg_temp.v('p1')), 'cannot review twice', 'P0001');
select tests.eq((select earned_dzd from public.teacher_balance(tests.id('t_a'))), 0::bigint, 'platform owes nothing: the money is with the teacher');
select tests.eq((select owed_dzd from public.teacher_fees(tests.id('t_a'))), 500::bigint, 'the teacher owes the 500 DZD fee');
select tests.eq((select due_dzd from public.teacher_fees(tests.id('t_a'))), 0::bigint, 'nothing due yet: confirmed this month');
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.lessons'), 1::bigint, 'confirmed payment opens the lessons');

-- the admin no longer has to review teacher-collected payments
select tests.login(tests.id('adm'));
select tests.eq((public.admin_overview() ->> 'pending_payments')::int, 0, 'admin queue skips teacher-collected payments');
select tests.eq((public.admin_overview() ->> 'fees_owed_by_teachers_dzd')::int, 500, 'admin sees fees owed by teachers');
select tests.login(tests.id('t_b'));
select tests.throws(format('select * from public.teacher_fees(%L)', tests.id('t_a')), 'a teacher cannot read another''s fees', '42501');

-- ------------------------------------------------ last month's fee unpaid after the due day blocks new confirmations
reset role;
update public.payments set reviewed_at = (public.current_period()::timestamp at time zone 'Africa/Algiers') - interval '1 day'
 where id = pg_temp.v('p1')::uuid;
update public.platform_settings set fee_due_day = 1 where id;
set local role authenticated;
select tests.login(tests.id('t_a'));
select tests.eq((select due_dzd from public.teacher_fees(tests.id('t_a'))), 500::bigint, 'last month''s fee is due');
select tests.eq((select overdue from public.teacher_fees(tests.id('t_a'))),
  extract(day from now() at time zone 'Africa/Algiers') > 1, 'overdue once the due day has passed');
select tests.login(tests.id('s3'));
insert into v values ('p3', public.submit_baridimob_payment(tests.id('c_a1'), public.current_period(), 'TX333', tests.id('s3') || '/recu.jpg')::text);
select tests.login(tests.id('t_a'));
select case when (select overdue from public.teacher_fees(tests.id('t_a')))
  then tests.throws(format('select public.teacher_review_payment(%L, true)', pg_temp.v('p3')), 'overdue teacher cannot confirm', 'P0001')
  else tests.lives('select 1', 'day 1 of the month: not overdue yet') end;

-- ------------------------------------------------ the teacher settles; the admin confirms
select tests.throws(format('select public.submit_fee_settlement(600, ''FEE1'', %L)', tests.id('t_a') || '/fees.jpg'), 'cannot pay more than owed', 'P0001');
select tests.throws(format('select public.submit_fee_settlement(500, ''FEE1'', %L)', tests.id('s1') || '/recu.jpg'), 'receipt must be in own folder', 'P0001');
insert into v values ('f1', public.submit_fee_settlement(500, 'FEE1', tests.id('t_a') || '/fees.jpg')::text);
select tests.eq((select overdue from public.teacher_fees(tests.id('t_a'))), false, 'a settlement under review lifts the block');
select tests.lives(format('select public.teacher_review_payment(%L, true)', pg_temp.v('p3')), 'teacher confirms again');
select tests.throws(format('select public.review_fee_settlement(%L, true)', pg_temp.v('f1')), 'a teacher cannot confirm his own settlement', '42501');
select tests.throws('update public.fee_settlements set status = ''confirmed''', 'settlements cannot be edited', '42501');
select tests.login(tests.id('adm'));
select public.review_fee_settlement(pg_temp.v('f1')::uuid, true);
select tests.eq((select settled_dzd from public.teacher_fees(tests.id('t_a'))), 500::bigint, 'settlement counted');
select tests.eq((select balance_dzd from public.teacher_fees(tests.id('t_a'))), 500::bigint, 'only this month''s new fee remains');
select tests.eq(tests.count('select 1 from public.admin_teacher_fees()'), 1::bigint, 'admin fee list shows the teacher');

-- ------------------------------------------------ anon
reset role;
select tests.logout();
set local role anon;
select tests.throws('select public.payee_for_class(gen_random_uuid())', 'anon cannot call', '42501');
rollback;
