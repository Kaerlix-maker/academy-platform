-- الاشتراكات والمدفوعات: 500 دج للمنصة والباقي للأستاذ
begin;
select tests.seed();

-- S1 joined 10 days ago (grace over) and has never paid
update public.class_members set joined_at = now() - interval '10 days' where student_id = tests.id('s1');
insert into storage.objects (bucket_id, name) values ('payment-receipts', tests.id('s1') || '/recu.jpg');

create temp table v (k text primary key, val text) on commit drop;
insert into v values ('cur', public.current_period()::text),
                     ('next', (public.current_period() + interval '1 month')::date::text),
                     ('prev', (public.current_period() - interval '1 month')::date::text),
                     ('receipt', tests.id('s1') || '/recu.jpg');
grant select, insert, update on v to authenticated, service_role;
create function pg_temp.v(p text) returns text language sql as $$ select val from pg_temp.v where k = p $$;

-- ---------------------------------------------------- price rules
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.throws(format('update public.classes set monthly_price_dzd = 400 where id = %L', tests.id('c_a1')),
  'price below the platform fee is rejected', '23514');
select tests.throws(format('update public.classes set monthly_price_dzd = 60000 where id = %L', tests.id('c_a1')),
  'price above the maximum is rejected', '23514');
select tests.lives(format('update public.classes set monthly_price_dzd = 1500 where id = %L', tests.id('c_a1')),
  'teacher sets own price');
select tests.login(tests.id('t_b'));
update public.classes set monthly_price_dzd = 500 where id = tests.id('c_a1');
select tests.login(tests.id('s1'));
update public.classes set monthly_price_dzd = 500 where id = tests.id('c_a1');

-- ---------------------------------------------------- unpaid student
select tests.eq(tests.count('select * from public.classes'), 1::bigint, 'unpaid member still sees the class card (to pay)');
select tests.eq((select monthly_price_dzd from public.classes), 1500, 'price unchanged by teacher B and the student');
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'unpaid member after grace sees no lessons');
select tests.eq(tests.count('select * from public.assignments'), 0::bigint, 'unpaid member after grace sees no assignments');

-- ---------------------------------------------------- new member grace
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'newly joined student has access during grace days');

-- ---------------------------------------------------- submitting a BaridiMob payment
select tests.login(tests.id('s1'));
select tests.throws('insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd, platform_fee_dzd, method) values (auth.uid(), ''' || tests.id('c_a1') || ''', ''' || tests.id('t_a') || ''', current_date, 1, 0, ''baridimob'')',
  'payments table cannot be written directly', '42501');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, ''TX123456'', %L)', tests.id('c_b1'), pg_temp.v('cur'), pg_temp.v('receipt')),
  'cannot pay for a class you are not in', '42501');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, ''TX123456'', %L)', tests.id('c_a1'), pg_temp.v('prev'), pg_temp.v('receipt')),
  'cannot pay for a past month', 'P0001');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, ''TX123456'', %L)', tests.id('c_a1'), pg_temp.v('cur'), tests.id('s1') || '/missing.jpg'),
  'receipt must exist in storage', 'P0001');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, ''TX123456'', %L)', tests.id('c_a1'), pg_temp.v('cur'), tests.id('s2') || '/recu.jpg'),
  'cannot use another student''s receipt path', 'P0001');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, '''', %L)', tests.id('c_a1'), pg_temp.v('cur'), pg_temp.v('receipt')),
  'transaction number is required', 'P0001');

insert into v values ('pay1', public.submit_baridimob_payment(tests.id('c_a1'), pg_temp.v('cur')::date, 'TX123456', pg_temp.v('receipt'))::text);
select tests.eq((select amount_dzd from public.payments where id = pg_temp.v('pay1')::uuid), 1500, 'amount is taken from the class price');
select tests.eq((select platform_fee_dzd from public.payments where id = pg_temp.v('pay1')::uuid), 500, 'platform keeps 500 DZD');
select tests.eq((select teacher_share_dzd from public.payments where id = pg_temp.v('pay1')::uuid), 1000, 'teacher share is 1000 DZD');
select tests.eq((select teacher_id from public.payments where id = pg_temp.v('pay1')::uuid), tests.id('t_a'), 'payment is linked to the right teacher');
select tests.eq((select status::text from public.payments where id = pg_temp.v('pay1')::uuid), 'pending', 'payment starts pending');
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'pending payment gives access while under review');
select tests.throws(format('select public.submit_baridimob_payment(%L, %L, ''TX999'', %L)', tests.id('c_a1'), pg_temp.v('cur'), pg_temp.v('receipt')),
  'no second live payment for the same month', 'P0001');
select tests.throws(format('select public.review_payment(%L, true)', pg_temp.v('pay1')),
  'student cannot confirm own payment', '42501');

-- ---------------------------------------------------- visibility
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.payments'), 1::bigint, 'teacher A sees payments of own classes');
select tests.throws(format('select public.review_payment(%L, true)', pg_temp.v('pay1')),
  'teacher cannot confirm payments', '42501');
select tests.eq(tests.count('select * from storage.objects where bucket_id = ''payment-receipts'''), 0::bigint,
  'teacher cannot open student receipts');
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select * from public.payments'), 0::bigint, 'teacher B sees no payment of teacher A');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select * from public.payments'), 0::bigint, 'another student sees no payment');
select tests.eq(tests.count('select * from storage.objects where bucket_id = ''payment-receipts'''), 0::bigint,
  'another student cannot open the receipt');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''payment-receipts'', %L)', tests.id('s1') || '/fake.jpg'),
  'cannot upload into another student''s receipt folder', '42501');

-- ---------------------------------------------------- admin review
select tests.login(tests.id('adm'));
select tests.eq(tests.count('select * from storage.objects where bucket_id = ''payment-receipts'''), 1::bigint, 'admin can open receipts');
select tests.throws(format('select public.review_payment(%L, false, '''')', pg_temp.v('pay1')),
  'rejection needs a reason', 'P0001');
select tests.lives(format('select public.review_payment(%L, true)', pg_temp.v('pay1')), 'admin confirms the payment');
select tests.throws(format('select public.review_payment(%L, false, ''خطأ'')', pg_temp.v('pay1')),
  'a reviewed payment cannot be reviewed again', 'P0001');
select tests.eq(tests.count('select * from public.admin_audit_log where action = ''payment.confirm'''), 1::bigint, 'confirmation is logged');

select tests.login(tests.id('s1'));
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'confirmed payment gives access');

-- ---------------------------------------------------- rejection removes access
insert into v values ('pay_next', public.submit_baridimob_payment(tests.id('c_a1'), pg_temp.v('next')::date, 'TX777', pg_temp.v('receipt'))::text);
reset role;
insert into public.class_members (class_id, student_id, joined_at) values (tests.id('c_a1'), tests.id('s3'), now() - interval '10 days');
insert into storage.objects (bucket_id, name) values ('payment-receipts', tests.id('s3') || '/r.jpg');
select tests.login(tests.id('s3'));
set local role authenticated;
insert into v values ('pay_s3', public.submit_baridimob_payment(tests.id('c_a1'), pg_temp.v('cur')::date, 'FAKE-RECEIPT', tests.id('s3') || '/r.jpg')::text);
select tests.eq(tests.count('select * from public.lessons'), 1::bigint, 'S3 has access while the payment is under review');
select tests.login(tests.id('adm'));
select tests.lives(format('select public.review_payment(%L, false, ''الإيصال غير صحيح'')', pg_temp.v('pay_s3')), 'admin rejects a fake receipt');
select tests.login(tests.id('s3'));
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'rejected payment removes access');
select tests.eq((select rejection_reason from public.payments where id = pg_temp.v('pay_s3')::uuid), 'الإيصال غير صحيح', 'student sees the rejection reason');
insert into v values ('pay_s3b', public.submit_baridimob_payment(tests.id('c_a1'), pg_temp.v('cur')::date, 'FAKE-AGAIN', tests.id('s3') || '/r.jpg')::text);
select tests.eq(tests.count('select * from public.lessons'), 0::bigint, 'resubmitting after a rejection does not restore access until confirmed');

-- ---------------------------------------------------- start-of-month grace (depends on today's date)
reset role;
select tests.eq(public.has_paid_access(tests.id('c_a1'), tests.id('s2')) is not null, true, 'access check runs');
insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd, platform_fee_dzd, method, status)
  values (tests.id('s2'), tests.id('c_b1'), tests.id('t_b'), pg_temp.v('prev')::date, 2000, 500, 'baridimob', 'confirmed');
update public.class_members set joined_at = now() - interval '60 days' where student_id = tests.id('s2');
select tests.eq(public.has_paid_access(tests.id('c_b1'), tests.id('s2')),
  extract(day from now() at time zone 'Africa/Algiers') <= 3,
  'last month''s payment covers only the first 3 days of the new month');

-- ---------------------------------------------------- teacher balance and payouts
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq((select earned_dzd from public.teacher_balance(tests.id('t_a'))), 1000::bigint, 'teacher A earned 1000 DZD (one confirmed payment)');
select tests.throws(format('select * from public.teacher_balance(%L)', tests.id('t_b')), 'teacher cannot read another teacher balance', '42501');
select tests.throws(format('select public.record_teacher_payout(%L, 1000, ''CCP-1'')', tests.id('t_a')), 'teacher cannot record own payout', '42501');

select tests.login(tests.id('adm'));
select tests.throws(format('select public.record_teacher_payout(%L, 1001, ''CCP-1'')', tests.id('t_a')), 'payout above balance is rejected', 'P0001');
select tests.throws(format('select public.record_teacher_payout(%L, 0, ''CCP-1'')', tests.id('t_a')), 'zero payout is rejected', 'P0001');
select tests.lives(format('select public.record_teacher_payout(%L, 600, ''CCP-VIR-001'')', tests.id('t_a')), 'admin pays teacher 600 DZD');
select tests.eq((select balance_dzd from public.teacher_balance(tests.id('t_a'))), 400::bigint, 'teacher A balance is now 400 DZD');
select tests.lives(format('select public.review_payment(%L, true)', pg_temp.v('pay_next')), 'admin confirms next month payment');
select tests.eq((select balance_dzd from public.teacher_balance(tests.id('t_a'))), 1400::bigint, 'balance grows with each confirmed payment');

select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.teacher_payouts'), 1::bigint, 'teacher sees own payout history');
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select * from public.teacher_payouts'), 0::bigint, 'teacher B sees no payout of teacher A');

-- ---------------------------------------------------- price change does not rewrite history
reset role;
update public.classes set monthly_price_dzd = 3000 where id = tests.id('c_a1');
select tests.eq((select amount_dzd from public.payments where id = pg_temp.v('pay1')::uuid), 1500, 'old payments keep the old price');

-- ---------------------------------------------------- admin account tools
select tests.login(tests.id('adm'));
set local role authenticated;
select tests.throws(format('select public.set_account_suspended(%L, true)', tests.id('adm')), 'admin cannot suspend self', 'P0001');
select tests.lives(format('select public.set_account_suspended(%L, true, ''مخالفة'')', tests.id('s3')), 'admin suspends a student');
select tests.lives('select public.update_platform_fee(600)', 'admin changes the platform fee');
select tests.eq(tests.count('select * from public.admin_audit_log'), 6::bigint, 'all admin actions are logged');
select tests.login(tests.id('t_a'));
select tests.throws('select public.update_platform_fee(0)', 'teacher cannot change the platform fee', '42501');
select tests.throws(format('select public.set_account_suspended(%L, true)', tests.id('s1')), 'teacher cannot suspend accounts', '42501');
select tests.eq(tests.count('select * from public.admin_audit_log'), 0::bigint, 'teacher cannot read the audit log');
select tests.login(tests.id('s3'));
select tests.eq(tests.count('select * from public.classes'), 0::bigint, 'suspended student sees nothing');

-- ---------------------------------------------------- gateway (server only)
select tests.throws(format('select public.record_gateway_payment(''gw_1'', %L, %L, %L, 3000)', tests.id('s3'), tests.id('c_a1'), pg_temp.v('cur')),
  'users cannot record card payments themselves', '42501');
reset role;
set local role service_role;
select tests.throws(format('select public.record_gateway_payment(''gw_1'', %L, %L, %L, 100)', tests.id('s1'), tests.id('c_b1'), pg_temp.v('cur')),
  'gateway payment with wrong amount is rejected', 'P0001');
insert into v values ('gw', public.record_gateway_payment('gw_1', tests.id('s2'), tests.id('c_b1'), pg_temp.v('cur')::date, 2000)::text);
select tests.eq(public.record_gateway_payment('gw_1', tests.id('s2'), tests.id('c_b1'), pg_temp.v('cur')::date, 2000), pg_temp.v('gw')::uuid,
  'same webhook twice records one payment');
reset role;
select tests.eq((select count(*) from public.payments where gateway_payment_id = 'gw_1'), 1::bigint, 'no duplicate card payment');
select tests.eq((select platform_fee_dzd from public.payments where gateway_payment_id = 'gw_1'), 600, 'card payment uses the current fee');

rollback;
