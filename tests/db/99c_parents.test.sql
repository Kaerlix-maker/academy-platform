-- وليّ الأمر: الربط بالرمز، التقرير، العزل، والحضور ومشاهدة الدروس
begin;
select tests.seed();
create temp table px (k text primary key, v text) on commit drop;
grant all on px to authenticated;
insert into px values ('parent', tests.create_user('parent@test.dz', 'parent', 'وليّ الطالب')::text),
                      ('stranger', tests.create_user('parent2@test.dz', 'parent', 'وليّ آخر')::text);
create function pg_temp.v(k text) returns uuid language sql as $$ select v::uuid from px where px.k = $1 $$;
grant execute on function pg_temp.v(text) to authenticated;

select tests.eq((select account_type::text from public.profiles where id = pg_temp.v('parent')), 'parent', 'sign-up creates a parent account');

-- live session now, so attendance can be recorded (S1 joined the class yesterday)
update public.class_members set joined_at = now() - interval '1 day' where student_id = tests.id('s1');
insert into public.live_sessions (class_id, title, starts_at, meeting_url, created_by)
values (tests.id('c_a1'), 'حصة', now() - interval '10 minutes', 'https://meet.jit.si/Room', tests.id('t_a'));

-- ---------------------------------------------------- student side
select tests.login(tests.id('s1'));
set local role authenticated;
insert into px select 'code', public.my_parent_code()->>'code';
select tests.eq((select v from px where k = 'code') ~ '^P[A-HJ-NP-Z2-9]{9}$', true, 'student gets a parent code');
select tests.eq(public.my_parent_code()->>'code', (select v from px where k = 'code'), 'the same code while it is valid');
select public.mark_lesson_viewed(tests.id('l_a_pub'));
select public.mark_lesson_viewed(tests.id('l_a_pub'));
select public.mark_lesson_viewed(tests.id('l_a_draft')); -- draft: not recorded
select tests.eq((select views from public.lesson_views where lesson_id = tests.id('l_a_pub')), 2, 'lesson views are counted');
select tests.eq(tests.count('select 1 from public.lesson_views'), 1::bigint, 'opening a draft is not recorded');
select tests.eq(public.join_live_session((select id from public.live_sessions limit 1)), 'https://meet.jit.si/Room', 'join returns the meeting link');
select tests.eq(tests.count('select 1 from public.live_attendance'), 1::bigint, 'attendance is recorded');
select tests.throws('insert into public.lesson_views (lesson_id, student_id, class_id) select id, auth.uid(), class_id from public.lessons limit 1',
  'views cannot be faked directly', '42501');
select tests.throws('select * from public.parent_codes', 'codes table is closed', '42501');

-- S2 cannot join a session of another class (and is not recorded)
select tests.login(tests.id('s2'));
select tests.throws(format('select public.join_live_session(%L)', (select id from public.live_sessions limit 1)), 'other student cannot join', '42501');

-- ---------------------------------------------------- parent side
select tests.login(pg_temp.v('parent'));
select tests.throws(format('select public.parent_child_report(%L)', tests.id('s1')), 'no report before linking', '42501');
select tests.throws('select public.my_parent_code()', 'a parent cannot create a student code', '42501');
select tests.eq(public.link_child('PWRONGCODE'), null::uuid, 'wrong code links nothing');
select tests.eq(public.link_child(lower((select v from px where k = 'code'))), tests.id('s1'), 'right code (any case) links the child');
select tests.eq(tests.count('select 1 from public.my_parent_links()'), 1::bigint, 'parent sees one child');

insert into px select 'report', public.parent_child_report(tests.id('s1'))::text;
select tests.eq((select v::jsonb->'student'->>'full_name' from px where k = 'report'), 'طالب أول', 'report names the child');
select tests.eq((select jsonb_array_length(v::jsonb->'classes') from px where k = 'report'), 1, 'report has the child''s one class');
select tests.eq((select (v::jsonb->'classes'->0->>'lessons_viewed')::int from px where k = 'report'), 1, 'report: 1 lesson viewed');
select tests.eq((select (v::jsonb->'classes'->0->>'lessons_published')::int from px where k = 'report'), 1, 'report: of 1 published');
select tests.eq((select (v::jsonb->'classes'->0->'live'->>'attended')::int from px where k = 'report'), 1, 'report: live attendance');
select tests.eq((select jsonb_array_length(v::jsonb->'classes'->0->'assignments') from px where k = 'report'), 1, 'report: only published assignments');
select tests.eq((select v::jsonb::text from px where k = 'report') like '%طالب ثان%', false, 'report never mentions another student');

select tests.throws(format('select public.parent_child_report(%L)', tests.id('s2')), 'parent cannot read another student', '42501');
select tests.eq(tests.count('select 1 from public.lessons'), 0::bigint, 'parent cannot read lessons directly');
select tests.eq(tests.count('select 1 from public.payments'), 0::bigint, 'parent cannot read payments directly');
select tests.throws('select public.join_class(''ABCDEFGH'')', 'parent cannot join classes', '42501');
select tests.throws(format('insert into public.academies (owner_id, name) values (%L, ''أكاديمية'')', pg_temp.v('parent')),
  'parent cannot create an academy', '42501');

-- a stranger parent with a guessed code gets rate-limited
select tests.login(pg_temp.v('stranger'));
select public.link_child('PAAAAAAA' || g) from generate_series(10, 19) g;
select tests.throws(format('select public.link_child(%L)', (select v from px where k = 'code')), 'after 10 wrong tries even the right code is refused', 'P0001');
select tests.throws(format('select public.parent_child_report(%L)', tests.id('s1')), 'stranger has no access', '42501');

-- the student ends the link
select tests.login(tests.id('s1'));
select tests.eq((select full_name from public.my_parent_links()), 'وليّ الطالب', 'student sees who follows them');
select public.unlink_parent(pg_temp.v('parent'));
select tests.login(pg_temp.v('parent'));
select tests.throws(format('select public.parent_child_report(%L)', tests.id('s1')), 'after unlinking: no access', '42501');

-- expired code
reset role;
update public.parent_codes set expires_at = now() - interval '1 minute' where student_id = tests.id('s1');
select tests.login(pg_temp.v('parent'));
set local role authenticated;
select tests.eq(public.link_child((select v from px where k = 'code')), null::uuid, 'an expired code links nothing');
rollback;
