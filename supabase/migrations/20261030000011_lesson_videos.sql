-- ============================================================================
-- فيديوهات الدروس (مخزنة على Cloudflare R2): يرفعها الأستاذ، ويشاهدها الطالب
-- المشترك فقط عبر رابط مؤقت. حد أقصى 100 ساعة لكل أستاذ.
-- Object key: <class_id>/<lesson_id>/<video_id>.<ext>
-- ============================================================================

create type public.video_status as enum ('uploading', 'ready');

create table public.lesson_videos (
  id                uuid primary key default gen_random_uuid(),
  lesson_id         uuid not null references public.lessons(id) on delete cascade,
  class_id          uuid not null references public.classes(id) on delete cascade,
  uploader_id       uuid not null references public.profiles(id),
  title             text not null check (char_length(btrim(title)) between 1 and 200),
  object_key        text not null unique,
  upload_id         text,
  status            public.video_status not null default 'uploading',
  size_bytes        bigint not null check (size_bytes between 1 and 6442450944),       -- 6 GB
  duration_seconds  integer not null check (duration_seconds between 1 and 21600),     -- 6 h
  position          integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (object_key ~ ('^' || class_id || '/' || lesson_id || '/' || id || '\.(mp4|webm|mov|m4v)$'))
);
create index lesson_videos_lesson_idx on public.lesson_videos(lesson_id, position);
create index lesson_videos_uploader_idx on public.lesson_videos(uploader_id);

create function public.lesson_videos_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_used bigint;
begin
  if tg_op = 'INSERT' then
    new.uploader_id := coalesce(auth.uid(), new.uploader_id);
    select l.class_id into new.class_id from public.lessons l where l.id = new.lesson_id;
    if (select count(*) from public.lesson_videos v where v.lesson_id = new.lesson_id) >= 10 then
      raise exception 'too many videos in this lesson' using errcode = 'P0001';
    end if;
    select coalesce(sum(v.duration_seconds), 0) into v_used
    from public.lesson_videos v where v.uploader_id = new.uploader_id;
    if v_used + new.duration_seconds > 360000 then          -- 100 hours
      raise exception 'video quota exceeded' using errcode = 'P0001';
    end if;
  else
    new.lesson_id := old.lesson_id;
    new.class_id := old.class_id;
    new.uploader_id := old.uploader_id;
    new.object_key := old.object_key;
    new.duration_seconds := old.duration_seconds;
    if old.status = 'ready' then
      new.status := 'ready';             -- a ready video never goes back
      new.size_bytes := old.size_bytes;
    end if;
  end if;
  return new;
end $$;
create trigger lesson_videos_guard before insert or update on public.lesson_videos
  for each row execute function public.lesson_videos_guard();
create trigger lesson_videos_updated_at before update on public.lesson_videos
  for each row execute function public.set_updated_at();

alter table public.lesson_videos enable row level security;

create policy lesson_videos_select on public.lesson_videos for select to authenticated
  using (
    public.is_class_teacher(class_id)
    or public.is_platform_admin()
    or (status = 'ready'
        and public.is_class_student(class_id)
        and exists (select 1 from public.lessons l where l.id = lesson_id and l.is_published))
  );
create policy lesson_videos_insert on public.lesson_videos for insert to authenticated
  with check (public.is_class_teacher((select l.class_id from public.lessons l where l.id = lesson_id)));
create policy lesson_videos_update on public.lesson_videos for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy lesson_videos_delete on public.lesson_videos for delete to authenticated
  using (public.is_class_teacher(class_id));

revoke all on public.lesson_videos from anon, authenticated;
grant select, delete on public.lesson_videos to authenticated;
grant insert (id, lesson_id, title, object_key, upload_id, size_bytes, duration_seconds, position),
      update (title, position, status, upload_id, size_bytes) on public.lesson_videos to authenticated;

-- Hours and bytes used by the current teacher (for the quota bar).
create function public.my_video_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'seconds', coalesce(sum(duration_seconds), 0),
    'bytes', coalesce(sum(size_bytes), 0),
    'limit_seconds', 360000)
  from public.lesson_videos where uploader_id = public.current_active_user()
$$;
revoke all on function public.my_video_usage() from public, anon;
grant execute on function public.my_video_usage() to authenticated;
