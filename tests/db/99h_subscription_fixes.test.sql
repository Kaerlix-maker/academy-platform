-- إصلاحات دفع الاشتراك (الملف 019)
begin;
select tests.seed();
insert into storage.objects (bucket_id, name) values
  ('payment-receipts', tests.id('s1') || '/used.jpg'),
  ('payment-receipts', tests.id('s1') || '/unused.jpg'),
  ('payment-receipts', tests.id('s2') || '/other.jpg');

-- the admin raises the fee above the price of an existing class
update public.platform_settings set platform_fee_dzd = 1800 where id;
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.lives(format('select public.submit_baridimob_payment(%L, public.current_period(), ''TX1'', %L)',
  tests.id('c_a1'), tests.id('s1') || '/used.jpg'), 'student can still pay when the fee is above the class price');
select tests.eq((select platform_fee_dzd from public.payments), 1500, 'the fee never exceeds the price');
select tests.eq((select teacher_share_dzd from public.payments), 0, 'the teacher share is never negative');

-- receipts
delete from storage.objects where bucket_id = 'payment-receipts';
reset role;
select tests.eq((select count(*) from storage.objects where name like '%/unused.jpg'), 0::bigint, 'student can remove an unused receipt');
select tests.eq((select count(*) from storage.objects where name like '%/used.jpg'), 1::bigint, '...but not one attached to a payment');
select tests.eq((select count(*) from storage.objects where name like '%/other.jpg'), 1::bigint, '...nor another student''s');

-- gateway payments follow the same rule, and stay server only
set local role service_role;
select tests.lives(format('select public.record_gateway_payment(''g1'', %L, %L, (public.current_period() + interval ''1 month'')::date, 1500)',
  tests.id('s1'), tests.id('c_a1')), 'gateway payment works too');
reset role;
set local role authenticated;
select tests.throws(format('select public.record_gateway_payment(''g2'', %L, %L, public.current_period(), 1500)',
  tests.id('s1'), tests.id('c_a1')), 'users cannot record a gateway payment', '42501');
reset role;

-- archived class
update public.classes set is_archived = true where id = tests.id('c_b1');
select tests.login(tests.id('s2'));
set local role authenticated;
select tests.throws(format('select public.submit_baridimob_payment(%L, public.current_period(), ''TX2'', %L)',
  tests.id('c_b1'), tests.id('s2') || '/other.jpg'), 'an archived class cannot be paid', 'P0001');
rollback;
