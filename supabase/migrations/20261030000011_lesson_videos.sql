-- ============================================================================
-- فيديوهات الدروس (مخزنة على Cloudflare R2): يرفعها الأستاذ، ويشاهدها الطالب
-- المشترك فقط عبر رابط مؤقت.
-- الحصة: ساعات مجانية لكل أستاذ جديد، ترتفع تلقائيًا (100 ساعة) بعد أول دفعة مؤكدة
-- لطلابه، مع سقف كلي للمنصة يمنع أي فاتورة مفاجئة. كل القيم يعدّلها المدير.
-- Object key: <class_id>/<lesson_id>/<video_id>.<ext>
-- ============================================================================

create type public.video_status as enum ('uploading', 'ready');

alter table public.platform_settings
  add column free_video_hours integer not null default 5 check (free_video_hours between 0 and 1000),
  add column paid_video_hours integer not null default 100 check (paid_video_hours between 0 and 1000),
  add column video_storage_cap_bytes bigint not null default 9663676416   -- 9 GB: under R2's free 10 GB
    check (video_storage_cap_bytes between 0 and 10995116277760);          -- 10 TB

-- Admin override per teacher (e.g. a school that needs more hours).
create table public.teacher_video_quota (
  teacher_id  uuid primary key references public.profiles(id) on delete cascade,
  hours       integer not null check (hours between 0 and 1000),
  set_by      uuid not null references public.profiles(id),
  set_at      timestamptz not null default now()
);
alter table public.teacher_video_quota enable row level security;
create policy teacher_video_quota_select on public.teacher_video_quota for select to authenticated
  using (teacher_id = public.current_active_user() or public.is_platform_admin());
revoke all on public.teacher_video_quota from anon, authenticated;
grant select on public.teacher_video_quota to authenticated;

-- A teacher "pays their way" once a student payment they earn from was confirmed
-- in the last 62 days (owner of the academy, or the staff teacher of the class).
create function public.teacher_is_paying(p_teacher uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.payments p join public.classes c on c.id = p.class_id
    where p.status = 'confirmed' and p.reviewed_at > now() - interval '62 days'
      and (p.teacher_id = p_teacher or c.teacher_id = p_teacher))
$$;

create function public.video_limit_seconds(p_teacher uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select 3600 * coalesce(
    (select q.hours from public.teacher_video_quota q where q.teacher_id = p_teacher),
    (select case when public.teacher_is_paying(p_teacher) then s.paid_video_hours else s.free_video_hours end
     from public.platform_settings s))
$$;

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
    -- permission first (RLS runs after this trigger), so strangers learn nothing about quotas
    if auth.uid() is not null and not public.is_class_teacher(new.class_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if (select count(*) from public.lesson_videos v where v.lesson_id = new.lesson_id) >= 10 then
      raise exception 'too many videos in this lesson' using errcode = 'P0001';
    end if;
    select coalesce(sum(v.duration_seconds), 0) into v_used
    from public.lesson_videos v where v.uploader_id = new.uploader_id;
    if v_used + new.duration_seconds > public.video_limit_seconds(new.uploader_id) then
      raise exception 'video quota exceeded' using errcode = 'P0001';
    end if;
    -- platform-wide safety cap: no surprise storage bill
    if (select coalesce(sum(v.size_bytes), 0) from public.lesson_videos v) + new.size_bytes
       > (select s.video_storage_cap_bytes from public.platform_settings s) then
      raise exception 'video storage full' using errcode = 'P0001';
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
    'seconds', coalesce((select sum(duration_seconds) from public.lesson_videos where uploader_id = public.current_active_user()), 0),
    'bytes', coalesce((select sum(size_bytes) from public.lesson_videos where uploader_id = public.current_active_user()), 0),
    'limit_seconds', public.video_limit_seconds(public.current_active_user()),
    'paying', public.teacher_is_paying(public.current_active_user()))
$$;

-- ---------------------------------------------------------------- admin
create function public.update_video_settings(p_free integer, p_paid integer, p_cap_gb integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings
     set free_video_hours = p_free, paid_video_hours = p_paid,
         video_storage_cap_bytes = p_cap_gb::bigint * 1073741824
   where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.video', jsonb_build_object('free', p_free, 'paid', p_paid, 'cap_gb', p_cap_gb));
end $$;

-- null hours removes the override (back to automatic free/paid hours)
create function public.set_teacher_video_hours(p_teacher uuid, p_hours integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  if p_hours is null then
    delete from public.teacher_video_quota where teacher_id = p_teacher;
  else
    insert into public.teacher_video_quota (teacher_id, hours, set_by) values (p_teacher, p_hours, v_admin)
    on conflict (teacher_id) do update set hours = excluded.hours, set_by = excluded.set_by, set_at = now()
      where public.teacher_video_quota.teacher_id = excluded.teacher_id;
  end if;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'teacher.video_hours', jsonb_build_object('teacher', p_teacher, 'hours', p_hours));
end $$;

create function public.admin_video_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'bytes', (select coalesce(sum(size_bytes), 0) from public.lesson_videos),
    'seconds', (select coalesce(sum(duration_seconds), 0) from public.lesson_videos),
    'cap_bytes', (select video_storage_cap_bytes from public.platform_settings),
    'free_hours', (select free_video_hours from public.platform_settings),
    'paid_hours', (select paid_video_hours from public.platform_settings),
    'teachers', (select coalesce(jsonb_agg(t order by t.seconds desc), '[]'::jsonb) from (
       select p.id, p.full_name, sum(v.duration_seconds) seconds, sum(v.size_bytes) bytes,
              public.video_limit_seconds(p.id) limit_seconds,
              (select q.hours from public.teacher_video_quota q where q.teacher_id = p.id) override_hours
       from public.lesson_videos v join public.profiles p on p.id = v.uploader_id
       group by p.id, p.full_name) t));
end $$;

revoke all on function public.my_video_usage(), public.teacher_is_paying(uuid), public.video_limit_seconds(uuid),
  public.update_video_settings(integer, integer, integer), public.set_teacher_video_hours(uuid, integer),
  public.admin_video_overview() from public, anon, authenticated;
grant execute on function public.my_video_usage(), public.update_video_settings(integer, integer, integer),
  public.set_teacher_video_hours(uuid, integer), public.admin_video_overview() to authenticated;
