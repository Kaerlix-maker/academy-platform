-- بنك التمارين: من يكتب، من يرى، والحل المخفي
begin;
select tests.seed();

select tests.login(tests.id('t_a'));
set local role authenticated;
create temp table b (k text, id uuid) on commit drop;
grant all on b to authenticated;
with x as (insert into public.bank_items (class_id, kind, chapter, title) values (tests.id('c_a1'), 'exercise', 'الدوال', 'تمرين 1') returning id)
insert into b select 'ex', id from x;
with x as (insert into public.bank_items (class_id, kind, chapter, title, exam_year) values (tests.id('c_a1'), 'exam', 'مواضيع BAC', 'موضوع 2023', 2023) returning id)
insert into b select 'exam', id from x;

select tests.throws(format('update public.bank_items set is_published = true where id = %L', (select id from b where k = 'ex')),
  'cannot publish without a statement file', '23514');
select tests.throws(format('update public.bank_items set statement_path = %L where id = %L',
  tests.id('c_b1') || '/' || (select id from b where k = 'ex') || '/statement.pdf', (select id from b where k = 'ex')),
  'statement path must belong to this item', '23514');
select tests.throws(format('insert into public.bank_items (class_id, title) values (%L, ''دخيل'')', tests.id('c_b1')),
  'teacher A cannot add to class B', '42501');

-- teacher A uploads files (storage policy) and publishes
select tests.lives(format('insert into storage.objects (bucket_id, name) values (''bank-files'', %L), (''bank-files'', %L)',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/statement.pdf',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/solution.pdf'), 'teacher uploads statement and solution');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''bank-files'', %L)',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/virus.exe'), 'other file names are refused', '42501');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''bank-files'', %L)',
  tests.id('c_a1') || '/' || gen_random_uuid() || '/statement.pdf'), 'upload for a non-existent item is refused', '42501');
select tests.lives(format('update public.bank_items set statement_path = %L, solution_path = %L, is_published = true where id = %L',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/statement.pdf',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/solution.pdf',
  (select id from b where k = 'ex')), 'teacher publishes the exercise');

-- teacher B cannot upload into A's item
select tests.login(tests.id('t_b'));
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''bank-files'', %L)',
  tests.id('c_a1') || '/' || (select id from b where k = 'exam') || '/statement.pdf'), 'teacher B cannot upload into class A', '42501');
select tests.eq(tests.count('select 1 from public.bank_items'), 0::bigint, 'teacher B sees nothing');

-- student S1: published item yes, draft no; statement yes, hidden solution no
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.bank_items'), 1::bigint, 'student sees only the published item');
select tests.eq(tests.count($q$select 1 from storage.objects where bucket_id = 'bank-files' and name like '%/statement.pdf'$q$), 1::bigint,
  'student can download the statement');
select tests.eq(tests.count($q$select 1 from storage.objects where bucket_id = 'bank-files' and name like '%/solution.pdf'$q$), 0::bigint,
  'hidden solution cannot be downloaded');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''bank-files'', %L)',
  tests.id('c_a1') || '/' || (select id from b where k = 'ex') || '/statement.pdf'), 'student cannot upload', '42501');

select tests.login(tests.id('t_a'));
select tests.lives(format('update public.bank_items set solution_visible = true where id = %L', (select id from b where k = 'ex')), 'teacher reveals the solution');
select tests.login(tests.id('s1'));
select tests.eq(tests.count($q$select 1 from storage.objects where bucket_id = 'bank-files' and name like '%/solution.pdf'$q$), 1::bigint,
  'revealed solution can be downloaded');

-- other students see nothing
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.bank_items'), 0::bigint, 'student of another class sees nothing');
select tests.eq(tests.count($q$select 1 from storage.objects where bucket_id = 'bank-files'$q$), 0::bigint, 'and downloads nothing');

-- unpaid student after the grace period is locked out
reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.bank_items'), 0::bigint, 'unpaid student sees no bank');
select tests.eq(tests.count($q$select 1 from storage.objects where bucket_id = 'bank-files'$q$), 0::bigint, 'unpaid student downloads nothing');

reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.bank_items', 'anon cannot read the bank', '42501');
rollback;
