-- فيديو الدروس، أنواع الملفات، وحالة وصول الطالب
begin;
select tests.seed();

select tests.login(tests.id('t_a'));
set local role authenticated;

select tests.lives(format('update public.lessons set video_url = ''https://www.youtube.com/watch?v=dQw4w9WgXcQ'' where id = %L', tests.id('l_a_pub')),
  'YouTube link is accepted');
select tests.lives(format('update public.lessons set video_url = ''https://youtu.be/dQw4w9WgXcQ'' where id = %L', tests.id('l_a_pub')),
  'short YouTube link is accepted');
select tests.lives(format('update public.lessons set video_url = ''https://drive.google.com/file/d/abc/view'' where id = %L', tests.id('l_a_pub')),
  'Google Drive link is accepted');
select tests.throws(format('update public.lessons set video_url = ''http://youtube.com/watch?v=x'' where id = %L', tests.id('l_a_pub')),
  'plain http is rejected', '23514');
select tests.throws(format('update public.lessons set video_url = ''https://evil.example/youtube.com/'' where id = %L', tests.id('l_a_pub')),
  'unknown host is rejected', '23514');
select tests.throws(format('update public.lessons set video_url = ''javascript:alert(1)'' where id = %L', tests.id('l_a_pub')),
  'javascript: link is rejected', '23514');

reset role;
insert into storage.objects (bucket_id, name) values ('lesson-files', tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/a.pdf');
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.lives(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''a.pdf'', ''application/pdf'', 100)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/a.pdf'), 'PDF is accepted');
select tests.throws(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''x.html'', ''text/html'', 100)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/x.html'), 'HTML files are rejected', '23514');
select tests.throws(format('insert into public.lesson_files (lesson_id, class_id, storage_path, file_name, mime_type, size_bytes) values (%L, %L, %L, ''x.exe'', ''application/octet-stream'', 100)',
  tests.id('l_a_pub'), tests.id('c_a1'), tests.id('c_a1') || '/' || tests.id('l_a_pub') || '/x.exe'), 'unknown binary files are rejected', '23514');

-- access states
select tests.eq(public.my_class_access(tests.id('c_a1')), 'teacher', 'teacher sees teacher access');
select tests.login(tests.id('s1'));
select tests.eq(public.my_class_access(tests.id('c_a1')), 'open', 'new student has open access (grace)');
select tests.eq(public.my_class_access(tests.id('c_b1')), 'none', 'no access to a class you are not in');
reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(public.my_class_access(tests.id('c_a1')), 'locked', 'unpaid student after grace is locked');

rollback;
