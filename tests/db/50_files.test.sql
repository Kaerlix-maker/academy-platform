-- حماية الملفات: التخزين وسجلات الملفات
begin;
select tests.seed();

create temp table p (k text primary key, path text) on commit drop;
insert into p values
  ('a_pub',   tests.id('c_a1') || '/' || tests.id('l_a_pub')   || '/cours.pdf'),
  ('a_draft', tests.id('c_a1') || '/' || tests.id('l_a_draft') || '/draft.pdf'),
  ('cross',   tests.id('c_a1') || '/' || tests.id('l_b_pub')   || '/x.pdf'),
  ('b_pub',   tests.id('c_b1') || '/' || tests.id('l_b_pub')   || '/newton.pdf');
grant select on p to authenticated;

-- objects that already exist (uploaded earlier)
insert into storage.objects (bucket_id, name) values ('lesson-files', (select path from p where k = 'a_draft'));
insert into storage.objects (bucket_id, name) values ('lesson-files', (select path from p where k = 'b_pub'));

-- ---------------------------------------------------- uploads
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.lives(format('insert into storage.objects (bucket_id, name) values (''lesson-files'', %L)', (select path from p where k = 'a_pub')),
  'teacher A uploads into own lesson');
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''lesson-files'', %L)', (select path from p where k = 'cross')),
  'teacher A cannot attach a file under another teacher''s lesson', '42501');
select tests.throws('insert into storage.objects (bucket_id, name) values (''lesson-files'', ''not-a-uuid/also-not/x.pdf'')',
  'malformed path is rejected', '42501');
select tests.throws('insert into storage.objects (bucket_id, name) values (''lesson-files'', ''x.pdf'')',
  'path outside a class folder is rejected', '42501');

select tests.login(tests.id('t_b'));
select tests.throws(format('insert into storage.objects (bucket_id, name) values (''lesson-files'', %L)',
  tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/evil.pdf'),
  'teacher B cannot upload into class A1', '42501');
select tests.eq(tests.count(format('select * from storage.objects where name like %L', tests.id('c_a1') || '/%')), 0::bigint,
  'teacher B cannot list files of class A1');

-- ---------------------------------------------------- downloads
select tests.login(tests.id('s1'));
select tests.eq(tests.count(format('select * from storage.objects where name = %L', (select path from p where k = 'a_pub'))), 1::bigint,
  'S1 can download a file of a published lesson');
select tests.eq(tests.count(format('select * from storage.objects where name = %L', (select path from p where k = 'a_draft'))), 0::bigint,
  'S1 cannot download a file of a draft lesson');
select tests.eq(tests.count(format('select * from storage.objects where name = %L', (select path from p where k = 'b_pub'))), 0::bigint,
  'S1 cannot download a file of another class');
delete from storage.objects where name = (select path from p where k = 'a_pub');

select tests.login(tests.id('s3'));
select tests.eq(tests.count('select * from storage.objects'), 0::bigint, 'student with no class sees no file');

-- ---------------------------------------------------- file records
select tests.login(tests.id('t_a'));
select tests.lives(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''cours.pdf'', ''application/pdf'', 1000)',
  tests.id('l_a_pub'), tests.id('c_a1'), (select path from p where k = 'a_pub')), 'teacher A records the file');
select tests.throws(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''x.pdf'', ''application/pdf'', 1000)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_b1') || '/' || tests.id('l_a_pub') || '/x.pdf'),
  'file record with a path from another class is rejected', 'P0001');
select tests.throws(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''big.pdf'', ''application/pdf'', 11000000)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/big.pdf'),
  'files over 10 MB are rejected', '23514');
select tests.lives(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''draft.pdf'', ''application/pdf'', 10)',
  tests.id('l_a_draft'), tests.id('c_a1'), (select path from p where k = 'a_draft')), 'teacher A records a draft file');

select tests.login(tests.id('t_b'));
select tests.throws(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''e.pdf'', ''application/pdf'', 10)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/e.pdf'),
  'teacher B cannot record a file in class A1', '42501');

select tests.login(tests.id('s1'));
select tests.eq(tests.count('select * from public.lesson_files'), 1::bigint, 'S1 sees only files of published lessons');

reset role;
select tests.eq((select count(*) from storage.objects where name = (select path from p where k = 'a_pub')), 1::bigint,
  'S1 delete attempt had no effect');

rollback;
