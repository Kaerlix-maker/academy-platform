-- فيديوهات الدروس: الحصة 100 ساعة، من يرى، والحالة
begin;
select tests.seed();

create function pg_temp.vid_sql(p_lesson uuid, p_class uuid, p_dur int, p_title text default 'فيديو') returns text language sql as $$
  select format('insert into public.lesson_videos (id, lesson_id, title, object_key, size_bytes, duration_seconds) values (%L, %L, %L, %L, 1000, %s)',
    v, p_lesson, p_title, p_class || '/' || p_lesson || '/' || v || '.mp4', p_dur)
  from (select gen_random_uuid() v) x
$$;
grant execute on function pg_temp.vid_sql(uuid, uuid, int, text) to authenticated;

select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.lives(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 3600, 'الدرس 1'), 'teacher adds a 1 h video');
select tests.throws(format('insert into public.lesson_videos (lesson_id, title, object_key, size_bytes, duration_seconds) values (%L, ''x'', %L, 10, 60)',
  tests.id('l_a_pub'), tests.id('c_b1') || '/' || tests.id('l_a_pub') || '/' || gen_random_uuid() || '.mp4'),
  'object key must match class, lesson and id', '23514');
select tests.throws(pg_temp.vid_sql(tests.id('l_b_pub'), tests.id('c_b1'), 60), 'cannot add a video to another teacher''s lesson', '42501');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 30000), 'a single file over 6 h is refused', '23514');

-- quota: fill up to exactly 100 h, then one more second is refused
select tests.lives(pg_temp.vid_sql(tests.id('l_a_draft'), tests.id('c_a1'), 21600), 'video 2 (6 h)');
reset role;
-- bulk-fill as superuser on behalf of teacher A (16 x 6h = 96h, + 1h + 6h above = 103h > 100h: use 15 instead)
insert into public.lessons (class_id, title, created_by) select tests.id('c_a1'), 'درس ' || g, tests.id('t_a') from generate_series(1, 15) g;
insert into public.lesson_videos (id, lesson_id, class_id, uploader_id, title, object_key, size_bytes, duration_seconds)
select v, l.id, l.class_id, tests.id('t_a'), 'ملء', l.class_id || '/' || l.id || '/' || v || '.mp4', 1000, 21600
from public.lessons l, lateral (select gen_random_uuid() v) x where l.title like 'درس %' and l.class_id = tests.id('c_a1');
-- used: 1h + 6h + 15*6h = 97 h  -> 3 h left
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq((public.my_video_usage()->>'seconds')::int, 349200, 'usage is 97 h');
select tests.lives(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 10800), 'exactly reaching 100 h is allowed');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 1), 'one more second is refused', 'P0001');

-- teacher B has their own, independent quota
select tests.login(tests.id('t_b'));
select tests.lives(pg_temp.vid_sql(tests.id('l_b_pub'), tests.id('c_b1'), 3600), 'teacher B is not affected by A''s quota');
select tests.eq(tests.count('select 1 from public.lesson_videos'), 1::bigint, 'teacher B sees only their video');

-- students: only ready videos of published lessons of their class
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'uploading videos are invisible to students');
select tests.login(tests.id('t_a'));
select tests.lives('update public.lesson_videos set status = ''ready''', 'teacher marks videos ready');
select tests.throws('update public.lesson_videos set duration_seconds = 1', 'duration cannot be changed afterwards', '42501');
select tests.lives('update public.lesson_videos set status = ''uploading'', size_bytes = 5', 'trying to roll back a ready video');
select tests.eq(tests.count('select 1 from public.lesson_videos where status = ''uploading'' or size_bytes = 5'), 0::bigint, '...is ignored');
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 2::bigint, 'student sees the 2 videos of the published lesson only');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 60), 'student cannot add videos', '42501');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'S2 sees nothing while the class B video is uploading');
select tests.login(tests.id('t_b'));
select tests.lives('update public.lesson_videos set status = ''ready''', 'teacher B marks ready');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 1::bigint, 'S2 sees only the class B video');

reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'unpaid student sees no video');

reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.lesson_videos', 'anon cannot read videos', '42501');
rollback;
