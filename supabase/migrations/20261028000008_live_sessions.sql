-- ============================================================================
-- الدروس المباشرة: الأستاذ يحدد موعدًا ورابط Meet / Jitsi / Zoom / Teams
-- يظهر الرابط فقط لطلاب القسم الذين لهم حق الوصول (مدفوع أو فترة سماح)
-- ============================================================================

create table public.live_sessions (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  starts_at     timestamptz not null,
  duration_min  integer not null default 60 check (duration_min between 10 and 300),
  meeting_url   text not null check (
    char_length(meeting_url) <= 500
    and meeting_url ~ '^https://(meet\.google\.com|meet\.jit\.si|([a-z0-9-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com)/'
  ),
  created_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index live_sessions_class_idx on public.live_sessions(class_id, starts_at);

create function public.live_sessions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if new.starts_at < now() - interval '1 hour' then
      raise exception 'live session cannot start in the past' using errcode = 'P0001';
    end if;
  else
    new.class_id := old.class_id;       -- a session never moves to another class
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

create trigger live_sessions_guard before insert or update on public.live_sessions
  for each row execute function public.live_sessions_guard();
create trigger live_sessions_updated_at before update on public.live_sessions
  for each row execute function public.set_updated_at();

alter table public.live_sessions enable row level security;

create policy live_sessions_select on public.live_sessions for select to authenticated
  using (public.is_class_teacher(class_id) or public.is_class_student(class_id) or public.is_platform_admin());
create policy live_sessions_insert on public.live_sessions for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy live_sessions_update on public.live_sessions for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy live_sessions_delete on public.live_sessions for delete to authenticated
  using (public.is_class_teacher(class_id));

revoke all on public.live_sessions from anon, authenticated;
grant select, delete on public.live_sessions to authenticated;
grant insert (class_id, title, starts_at, duration_min, meeting_url),
      update (title, starts_at, duration_min, meeting_url) on public.live_sessions to authenticated;
