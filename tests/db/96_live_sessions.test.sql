-- الدروس المباشرة: من يُنشئ، من يرى الرابط، والروابط المقبولة
begin;
select tests.seed();

-- teacher A schedules sessions in their class
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.lives(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''حصة مراجعة'', now() + interval ''1 day'', ''https://meet.google.com/abc-defg-hij'')',
  tests.id('c_a1')), 'teacher schedules a Meet session');
select tests.lives(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''حصة جيتسي'', now() + interval ''2 days'', ''https://meet.jit.si/YahiaMath3AS'')',
  tests.id('c_a1')), 'Jitsi link is accepted');
select tests.lives(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''حصة زوم'', now() + interval ''3 days'', ''https://us05web.zoom.us/j/123'')',
  tests.id('c_a1')), 'Zoom link is accepted');
select tests.throws(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''رابط مشبوه'', now() + interval ''1 day'', ''https://evil.example/meet.google.com/'')',
  tests.id('c_a1')), 'unknown host is rejected', '23514');
select tests.throws(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''رابط http'', now() + interval ''1 day'', ''http://meet.google.com/abc'')',
  tests.id('c_a1')), 'plain http is rejected', '23514');
select tests.throws(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''حصة قديمة'', now() - interval ''1 day'', ''https://meet.google.com/abc'')',
  tests.id('c_a1')), 'a session in the past is rejected', 'P0001');
select tests.throws(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''في قسم غيري'', now() + interval ''1 day'', ''https://meet.google.com/abc'')',
  tests.id('c_b1')), 'teacher cannot schedule in another teacher''s class', '42501');
select tests.eq(tests.count('select 1 from public.live_sessions'), 3::bigint, 'teacher sees their 3 sessions');
select tests.throws('update public.live_sessions set created_by = gen_random_uuid()',
  'created_by cannot be changed by the client', '42501');

-- teacher B sees nothing and cannot touch A's sessions
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select 1 from public.live_sessions'), 0::bigint, 'other teacher sees no sessions');
select tests.lives('delete from public.live_sessions', 'other teacher delete runs');
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select 1 from public.live_sessions'), 3::bigint, '...but deleted nothing');

-- students: S1 (in class, grace period) sees the links; S2, S3 see nothing
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.live_sessions'), 3::bigint, 'enrolled student sees the sessions');
select tests.throws(format('insert into public.live_sessions (class_id, title, starts_at, meeting_url) values (%L, ''طالب'', now() + interval ''1 day'', ''https://meet.google.com/abc'')',
  tests.id('c_a1')), 'student cannot schedule', '42501');
select tests.lives('update public.live_sessions set title = ''مخترق''', 'student update runs');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.live_sessions'), 0::bigint, 'student of another class sees nothing');
select tests.login(tests.id('s3'));
select tests.eq(tests.count('select 1 from public.live_sessions'), 0::bigint, 'student without class sees nothing');
select tests.login(tests.id('t_a'));
select tests.eq(tests.count('select 1 from public.live_sessions where title = ''مخترق'''), 0::bigint, 'student update changed nothing');

-- unpaid student after the grace period loses the link
reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.live_sessions'), 0::bigint, 'unpaid student does not see the links');

-- anonymous visitors see nothing
reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.live_sessions', 'anon cannot read sessions', '42501');

rollback;
