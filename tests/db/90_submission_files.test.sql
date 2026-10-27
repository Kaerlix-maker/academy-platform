-- صور حلول الطلاب
begin;
select tests.seed();

create temp table v (k text primary key, val text) on commit drop;
grant select, insert on v to authenticated;
create function pg_temp.v(p text) returns text language sql as $$ select val from pg_temp.v where k = p $$;

-- S1 submits with an empty text (the answer is in the photo)
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.lives(format('insert into public.submissions (assignment_id, content) values (%L, '''')', tests.id('as_a_pub')),
  'a submission may have empty text');
insert into v values ('sub', (select id::text from public.submissions where assignment_id = tests.id('as_a_pub')));
insert into v values ('path', tests.id('c_a1') || '/' || tests.id('as_a_pub') || '/' || tests.id('s1') || '/p1.jpg');

-- storage: own folder only
select tests.lives(format('insert into storage.objects (bucket_id, name) values (''submission-files'', %L)', pg_temp.v('path')),
  'S1 uploads a photo into own folder');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''submission-files'', %L)',
  tests.id('c_a1') || '/' || tests.id('as_a_pub') || '/' || tests.id('s2') || '/x.jpg'),
  'S1 cannot upload into another student folder', '42501');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''submission-files'', %L)',
  tests.id('c_b1') || '/' || tests.id('as_b_pub') || '/' || tests.id('s1') || '/x.jpg'),
  'S1 cannot upload to an assignment of another class', '42501');

-- file rows
select tests.lives(format('insert into public.submission_files (submission_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, ''حل.jpg'', ''image/jpeg'', 5000)',
  pg_temp.v('sub'), pg_temp.v('path')), 'S1 records the photo');
select tests.throws(format('insert into public.submission_files (submission_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, ''x.jpg'', ''image/jpeg'', 10)',
  pg_temp.v('sub'), tests.id('c_b1') || '/' || tests.id('as_a_pub') || '/' || tests.id('s1') || '/x.jpg'),
  'a path that does not match the submission is rejected', 'P0001');
select tests.throws(format('insert into public.submission_files (submission_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, ''x.docx'', ''application/vnd.openxmlformats-officedocument.wordprocessingml.document'', 10)',
  pg_temp.v('sub'), tests.id('c_a1') || '/' || tests.id('as_a_pub') || '/' || tests.id('s1') || '/x.docx'),
  'only photos and PDF are accepted', '23514');

-- visibility
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select * from public.submission_files'), 0::bigint, 'another student sees no file');
select tests.eq(tests.count('select * from storage.objects where bucket_id = ''submission-files'''), 0::bigint, 'another student cannot open the photo');
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select * from public.submission_files'), 0::bigint, 'another teacher sees no file');
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select * from public.submission_files'), 1::bigint, 'class teacher sees the file');
select tests.eq(tests.count('select * from storage.objects where bucket_id = ''submission-files'''), 1::bigint, 'class teacher can open the photo');

-- after grading the submission is frozen
select tests.lives(format('update public.submissions set score = 18 where id = %L', pg_temp.v('sub')), 'teacher grades');
select tests.login(tests.id('s1'));
select tests.throws(format('insert into public.submission_files (submission_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, ''p2.jpg'', ''image/jpeg'', 10)',
  pg_temp.v('sub'), tests.id('c_a1') || '/' || tests.id('as_a_pub') || '/' || tests.id('s1') || '/p2.jpg'),
  'no new files after grading', '42501');
delete from public.submission_files where submission_id = pg_temp.v('sub')::uuid;
reset role;
select tests.eq((select count(*) from public.submission_files), 1::bigint, 'student cannot delete files after grading');

rollback;
