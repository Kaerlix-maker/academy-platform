-- مجتمع النقاش: من يقرأ ويكتب، الأستاذ يثبّت ويحذف، أفضل جواب، العدادات، والحد من الإغراق
begin;
select tests.seed();
create temp table th (k text primary key, id uuid) on commit drop;
grant all on th to authenticated;

-- S1 asks
select tests.login(tests.id('s1'));
set local role authenticated;
with x as (insert into public.discussion_threads (class_id, title, body, chapter) values (tests.id('c_a1'), 'كيف أحسب النهاية؟', 'لم أفهم التمرين 3', 'النهايات') returning id)
insert into th select 'q', id from x;
select tests.eq((select author_name from public.discussion_threads), 'طالب أول', 'author name is stored by the database');
select tests.throws(format('insert into public.discussion_threads (class_id, title) values (%L, ''دخيل'')', tests.id('c_b1')),
  'cannot post in another class', '42501');
select tests.lives('update public.discussion_threads set is_pinned = true', 'student update runs');
select tests.eq((select is_pinned from public.discussion_threads), false, '...but a student cannot pin');

-- teacher replies (highlighted), S1 replies too
select tests.login(tests.id('t_a'));
insert into public.discussion_replies (thread_id, body) select id, 'استعمل القسمة على أعلى قوة' from th where k = 'q';
select tests.eq((select author_is_teacher from public.discussion_replies), true, 'teacher reply is flagged as teacher');
select tests.lives('update public.discussion_threads set is_pinned = true', 'teacher pins');
select tests.eq((select is_pinned from public.discussion_threads), true, 'thread pinned');
select tests.login(tests.id('s1'));
insert into public.discussion_replies (thread_id, body) select id, 'شكرًا فهمت' from th where k = 'q';
select tests.eq((select reply_count from public.discussion_threads), 2, 'reply counter = 2');
select tests.eq((select is_resolved from public.discussion_threads), false, 'not resolved yet');

-- the asker marks the teacher's reply as the answer
select public.mark_answer((select id from public.discussion_replies where author_is_teacher), true);
select tests.eq((select is_resolved from public.discussion_threads), true, 'thread resolved');
select tests.eq((select count(*) from public.discussion_replies where is_answer)::int, 1, 'exactly one answer');
select tests.throws('update public.discussion_replies set is_answer = true', 'answers cannot be set directly', '42501');
select tests.throws('update public.discussion_threads set title = ''x'', reply_count = 99', 'student cannot edit thread', '42501');

-- other students / classes / strangers
select tests.login(tests.id('s2'));
select tests.eq(tests.count('select 1 from public.discussion_threads'), 0::bigint, 'student of another class sees nothing');
select tests.throws(format('insert into public.discussion_replies (thread_id, body) values (%L, ''دخيل'')', (select id from th where k = 'q')),
  'cannot reply in another class', '42501');
select tests.login(tests.id('t_b'));
select tests.eq(tests.count('select 1 from public.discussion_replies'), 0::bigint, 'other teacher sees nothing');

-- deleting: a student deletes own reply only; the teacher deletes anything
select tests.login(tests.id('s1'));
select tests.lives('delete from public.discussion_replies where author_is_teacher', 'student tries to delete the teacher reply');
select tests.eq(tests.count('select 1 from public.discussion_replies where author_is_teacher'), 1::bigint, '...it is still there');
select tests.lives('delete from public.discussion_replies where not author_is_teacher', 'student deletes own reply');
select tests.eq((select reply_count from public.discussion_threads), 1, 'counter follows deletions');
select tests.login(tests.id('t_a'));
select tests.lives('delete from public.discussion_replies', 'teacher deletes the answer');
select tests.eq((select is_resolved from public.discussion_threads), false, 'deleting the answer un-resolves the thread');

-- flood protection: 10 threads an hour
select tests.login(tests.id('s1'));
insert into public.discussion_threads (class_id, title) select tests.id('c_a1'), 'سؤال رقم ' || g from generate_series(1, 9) g;
select tests.throws(format('insert into public.discussion_threads (class_id, title) values (%L, ''سؤال زائد'')', tests.id('c_a1')),
  'the 11th thread in an hour is refused', 'P0001');

-- unpaid student loses access
reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.discussion_threads'), 0::bigint, 'unpaid student cannot read the discussion');
reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.discussion_threads', 'anon cannot read', '42501');
rollback;
