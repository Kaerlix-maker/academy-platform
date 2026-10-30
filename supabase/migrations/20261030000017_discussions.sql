-- ============================================================================
-- مجتمع النقاش لكل قسم: أسئلة الطلاب وردود الأستاذ والزملاء.
--   * يقرأ ويكتب: أستاذ القسم وطلابه المشتركون فقط.
--   * أفضل جواب يحدده الأستاذ أو صاحب السؤال، فيصبح السؤال "مُجابًا".
--   * الأستاذ يثبّت ويحذف؛ كل كاتب يحذف ما كتبه.
--   * حدّ للنشر في الساعة ضد الإغراق.
--   * اسم الكاتب يُحفظ مع المنشور، فلا تُفتح ملفات الطلاب لزملائهم.
-- ============================================================================

create table public.discussion_threads (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes(id) on delete cascade,
  author_id         uuid not null references public.profiles(id) on delete cascade,
  author_name       text not null,
  author_is_teacher boolean not null default false,
  title             text not null check (char_length(btrim(title)) between 3 and 200),
  body              text not null default '' check (char_length(body) <= 5000),
  chapter           text not null default '' check (char_length(chapter) <= 120),
  is_pinned         boolean not null default false,
  is_resolved       boolean not null default false,
  reply_count       integer not null default 0,
  last_activity_at  timestamptz not null default now(),
  created_at        timestamptz not null default now()
);
create index discussion_threads_class_idx on public.discussion_threads(class_id, is_pinned desc, last_activity_at desc);

create table public.discussion_replies (
  id                uuid primary key default gen_random_uuid(),
  thread_id         uuid not null references public.discussion_threads(id) on delete cascade,
  class_id          uuid not null references public.classes(id) on delete cascade,
  author_id         uuid not null references public.profiles(id) on delete cascade,
  author_name       text not null,
  author_is_teacher boolean not null default false,
  body              text not null check (char_length(btrim(body)) between 1 and 5000),
  is_answer         boolean not null default false,
  created_at        timestamptz not null default now()
);
create index discussion_replies_thread_idx on public.discussion_replies(thread_id, created_at);
create index discussion_replies_author_idx on public.discussion_replies(author_id, created_at);
create index discussion_threads_author_idx on public.discussion_threads(author_id, created_at);

create function public.can_discuss(p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_class_teacher(p_class) or public.is_class_student(p_class)
$$;

-- Author, class and counters are set by the database, never by the client.
create function public.discussion_threads_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.discussion_threads t where t.author_id = v_uid and t.created_at > now() - interval '1 hour') >= 10 then
      raise exception 'too many posts, try again later' using errcode = 'P0001';
    end if;
    new.author_id := v_uid;
    new.author_name := (select p.full_name from public.profiles p where p.id = v_uid);
    new.author_is_teacher := public.is_class_teacher(new.class_id);
    new.is_pinned := false; new.is_resolved := false; new.reply_count := 0;
    new.last_activity_at := now(); new.created_at := now();
  else
    new.class_id := old.class_id; new.author_id := old.author_id; new.author_name := old.author_name;
    new.author_is_teacher := old.author_is_teacher; new.created_at := old.created_at;
    new.title := old.title; new.body := old.body; new.chapter := old.chapter;
    if new.is_pinned is distinct from old.is_pinned and not public.is_class_teacher(old.class_id) then
      new.is_pinned := old.is_pinned;           -- only the teacher pins
    end if;
    if current_setting('app.counter_update', true) is distinct from 'on' then
      new.reply_count := old.reply_count; new.last_activity_at := old.last_activity_at; new.is_resolved := old.is_resolved;
    end if;
  end if;
  return new;
end $$;
create trigger discussion_threads_guard before insert or update on public.discussion_threads
  for each row execute function public.discussion_threads_guard();

create function public.discussion_replies_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.discussion_replies r where r.author_id = v_uid and r.created_at > now() - interval '1 hour') >= 60 then
      raise exception 'too many posts, try again later' using errcode = 'P0001';
    end if;
    select t.class_id into new.class_id from public.discussion_threads t where t.id = new.thread_id;
    new.author_id := v_uid;
    new.author_name := (select p.full_name from public.profiles p where p.id = v_uid);
    new.author_is_teacher := public.is_class_teacher(new.class_id);
    new.is_answer := false; new.created_at := now();
  else
    new.thread_id := old.thread_id; new.class_id := old.class_id; new.author_id := old.author_id;
    new.author_name := old.author_name; new.author_is_teacher := old.author_is_teacher;
    new.body := old.body; new.created_at := old.created_at;
    if current_setting('app.counter_update', true) is distinct from 'on' then
      new.is_answer := old.is_answer;            -- only through mark_answer()
    end if;
  end if;
  return new;
end $$;
create trigger discussion_replies_guard before insert or update on public.discussion_replies
  for each row execute function public.discussion_replies_guard();

-- Keep reply_count / last_activity_at / is_resolved in sync.
create function public.discussion_counters() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_thread uuid := coalesce(new.thread_id, old.thread_id);
begin
  perform set_config('app.counter_update', 'on', true);
  update public.discussion_threads t
     set reply_count = (select count(*) from public.discussion_replies r where r.thread_id = v_thread),
         last_activity_at = greatest(t.last_activity_at, coalesce((select max(r.created_at) from public.discussion_replies r where r.thread_id = v_thread), t.created_at)),
         is_resolved = exists (select 1 from public.discussion_replies r where r.thread_id = v_thread and r.is_answer)
   where t.id = v_thread;
  perform set_config('app.counter_update', 'off', true);
  return null;
end $$;
create trigger discussion_replies_counters after insert or delete on public.discussion_replies
  for each row execute function public.discussion_counters();

-- Teacher or the asker marks (or unmarks) the best answer.
create function public.mark_answer(p_reply uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_thread public.discussion_threads%rowtype;
begin
  select t.* into v_thread from public.discussion_threads t join public.discussion_replies r on r.thread_id = t.id where r.id = p_reply;
  if not found or not (public.is_class_teacher(v_thread.class_id)
                       or (v_thread.author_id = public.current_active_user() and public.can_discuss(v_thread.class_id))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform set_config('app.counter_update', 'on', true);
  update public.discussion_replies set is_answer = (id = p_reply and p_on) where thread_id = v_thread.id;
  update public.discussion_threads set is_resolved = p_on where id = v_thread.id;
  perform set_config('app.counter_update', 'off', true);
end $$;

-- ---------------------------------------------------------------- RLS
alter table public.discussion_threads enable row level security;
alter table public.discussion_replies enable row level security;

create policy discussion_threads_select on public.discussion_threads for select to authenticated
  using (public.can_discuss(class_id) or public.is_platform_admin());
create policy discussion_threads_insert on public.discussion_threads for insert to authenticated
  with check (public.can_discuss(class_id));
create policy discussion_threads_update on public.discussion_threads for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy discussion_threads_delete on public.discussion_threads for delete to authenticated
  using (public.is_class_teacher(class_id) or (author_id = public.current_active_user() and public.can_discuss(class_id)));

create policy discussion_replies_select on public.discussion_replies for select to authenticated
  using (public.can_discuss(class_id) or public.is_platform_admin());
create policy discussion_replies_insert on public.discussion_replies for insert to authenticated
  with check (public.can_discuss((select t.class_id from public.discussion_threads t where t.id = thread_id)));
create policy discussion_replies_delete on public.discussion_replies for delete to authenticated
  using (public.is_class_teacher(class_id) or (author_id = public.current_active_user() and public.can_discuss(class_id)));

revoke all on public.discussion_threads, public.discussion_replies from anon, authenticated;
grant select, delete on public.discussion_threads, public.discussion_replies to authenticated;
grant insert (class_id, title, body, chapter), update (is_pinned) on public.discussion_threads to authenticated;
grant insert (thread_id, body) on public.discussion_replies to authenticated;

revoke all on function public.can_discuss(uuid), public.mark_answer(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mark_answer(uuid, boolean), public.can_discuss(uuid) to authenticated; -- can_discuss is used by RLS and only answers about the current user
