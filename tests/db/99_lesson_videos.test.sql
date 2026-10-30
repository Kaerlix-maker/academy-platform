-- فيديوهات الدروس: الحصة المجانية، الترقية التلقائية بعد الدفع، استثناء المدير،
-- السقف الكلي للمنصة، ومن يرى ماذا
begin;
select tests.seed();

create function pg_temp.vid_sql(p_lesson uuid, p_class uuid, p_dur int, p_size bigint default 1000) returns text language sql as $$
  select format('insert into public.lesson_videos (id, lesson_id, title, object_key, size_bytes, duration_seconds) values (%L, %L, ''فيديو'', %L, %s, %s)',
    v, p_lesson, p_class || '/' || p_lesson || '/' || v || '.mp4', p_size, p_dur)
  from (select gen_random_uuid() v) x
$$;
grant execute on function pg_temp.vid_sql(uuid, uuid, int, bigint) to authenticated;

-- ---------------------------------------------------- free tier (5 h by default)
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 18000, 'new teacher starts with 5 free hours');
select tests.eq((public.my_video_usage()->>'paying')::boolean, false, 'not paying yet');
select tests.throws(format('insert into public.lesson_videos (lesson_id, title, object_key, size_bytes, duration_seconds) values (%L, ''x'', %L, 10, 60)',
  tests.id('l_a_pub'), tests.id('c_b1') || '/' || tests.id('l_a_pub') || '/' || gen_random_uuid() || '.mp4'),
  'object key must match class, lesson and id', '23514');
select tests.lives(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 3600), '1 h video');
select tests.lives(pg_temp.vid_sql(tests.id('l_a_draft'), tests.id('c_a1'), 14400), '4 h video: exactly 5 h used');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 1), 'one second over the free tier is refused', 'P0001');
select tests.throws(pg_temp.vid_sql(tests.id('l_b_pub'), tests.id('c_b1'), 60), 'cannot add a video to another teacher''s lesson', '42501');
select tests.throws('select 1 from public.teacher_is_paying(auth.uid())', 'helper functions are not callable directly', '42501');

-- ---------------------------------------------------- automatic upgrade after a confirmed payment
reset role;
insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd, platform_fee_dzd, method, status, reviewed_at)
values (tests.id('s1'), tests.id('c_a1'), tests.id('t_a'), date_trunc('month', now())::date, 1500, 500, 'baridimob', 'pending', null);
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 18000, 'a pending payment does not upgrade');
reset role;
update public.payments set status = 'confirmed', reviewed_at = now() where student_id = tests.id('s1');
select tests.login(tests.id('t_a'));
set local role authenticated;
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 360000, 'a confirmed payment upgrades to 100 h');
select tests.lives(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 7200), 'paying teacher can add more');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 30000), 'a single file over 6 h is refused', '23514');

-- teacher B (no payment) is still on the free tier
select tests.login(tests.id('t_b'));
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 18000, 'other teacher keeps the free tier');
select tests.lives(pg_temp.vid_sql(tests.id('l_b_pub'), tests.id('c_b1'), 3600), 'teacher B adds 1 h');

-- ---------------------------------------------------- admin controls
select tests.login(tests.id('t_a'));
select tests.throws('select public.set_teacher_video_hours(auth.uid(), 1000)', 'a teacher cannot raise their own hours', '42501');
select tests.throws('select public.admin_video_overview()', 'a teacher cannot see the platform overview', '42501');
select tests.login(tests.id('adm'));
select tests.lives(format('select public.set_teacher_video_hours(%L, 2)', tests.id('t_a')), 'admin lowers teacher A to 2 h');
select tests.eq(jsonb_array_length(public.admin_video_overview()->'teachers'), 2, 'overview lists both teachers');
select tests.login(tests.id('t_a'));
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 7200, 'override wins over the automatic tier');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 60), 'over the override: refused', 'P0001');
select tests.login(tests.id('adm'));
select tests.lives(format('select public.set_teacher_video_hours(%L, null)', tests.id('t_a')), 'admin removes the override');
select tests.login(tests.id('t_a'));
select tests.eq((public.my_video_usage()->>'limit_seconds')::int, 360000, 'back to the automatic 100 h');

-- global cap: nothing more can be stored once the platform is full
select tests.login(tests.id('adm'));
select tests.lives('select public.update_video_settings(5, 100, 0)', 'admin sets the platform cap to 0 GB');
select tests.login(tests.id('t_a'));
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 60), 'platform storage cap is enforced', 'P0001');
select tests.login(tests.id('adm'));
select tests.lives('select public.update_video_settings(5, 100, 9)', 'admin restores 9 GB');

-- ---------------------------------------------------- who sees what
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'uploading videos are invisible to students');
select tests.login(tests.id('t_a'));
select tests.lives('update public.lesson_videos set status = ''ready''', 'teacher marks videos ready');
select tests.throws('update public.lesson_videos set duration_seconds = 1', 'duration cannot be changed afterwards', '42501');
select tests.lives('update public.lesson_videos set status = ''uploading'', size_bytes = 5', 'trying to roll back a ready video');
select tests.eq(tests.count('select 1 from public.lesson_videos where status = ''uploading'' or size_bytes = 5'), 0::bigint, '...is ignored');
select tests.login(tests.id('s1'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 2::bigint, 'student sees the videos of the published lesson only');
select tests.throws(pg_temp.vid_sql(tests.id('l_a_pub'), tests.id('c_a1'), 60), 'student cannot add videos', '42501');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'S2 sees nothing while the class B video is uploading');
select tests.login(tests.id('t_b'));
select tests.lives('update public.lesson_videos set status = ''ready''', 'teacher B marks ready');
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.lesson_videos'), 1::bigint, 'S2 sees only the class B video');

reset role;
delete from public.payments;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.lesson_videos'), 0::bigint, 'unpaid student sees no video');

reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.lesson_videos', 'anon cannot read videos', '42501');
rollback;
