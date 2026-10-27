-- ============================================================================
-- الواجبات: صور وملفات حلول الطلاب
-- Students often solve on paper and send a photo. A submission may now carry
-- files, and its text may be empty when files are attached.
-- Storage path: <class_id>/<assignment_id>/<student_id>/<file>
-- ============================================================================

alter table public.submissions drop constraint submissions_content_check;
alter table public.submissions add constraint submissions_content_check
  check (char_length(content) <= 50000);

create table public.submission_files (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references public.submissions(id) on delete cascade,
  storage_path   text not null unique,
  file_name      text not null check (char_length(file_name) between 1 and 255),
  mime_type      text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes     bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_at     timestamptz not null default now()
);
create index submission_files_submission_idx on public.submission_files(submission_id);

-- Can the current student still change this submission?
create function public.submission_is_open(p_submission uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.submissions s
    join public.assignments a on a.id = s.assignment_id
    where s.id = p_submission
      and s.student_id = public.current_active_user()
      and s.graded_at is null
      and a.is_published
      and (a.due_at is null or now() <= a.due_at)
      and public.is_class_student(a.class_id)
  )
$$;

-- The file row must match its storage path and its submission.
create function public.submission_files_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_parts text[];
  v_sub record;
begin
  select s.id, s.student_id, a.id as assignment_id, a.class_id into v_sub
  from public.submissions s join public.assignments a on a.id = s.assignment_id
  where s.id = new.submission_id;
  v_parts := string_to_array(new.storage_path, '/');
  if v_sub is null or array_length(v_parts, 1) <> 4
     or v_parts[1] <> v_sub.class_id::text
     or v_parts[2] <> v_sub.assignment_id::text
     or v_parts[3] <> v_sub.student_id::text then
    raise exception 'invalid storage path' using errcode = 'P0001';
  end if;
  if (select count(*) from public.submission_files where submission_id = new.submission_id) >= 10 then
    raise exception 'too many files' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger submission_files_check before insert on public.submission_files
  for each row execute function public.submission_files_check();

revoke all on public.submission_files from anon, authenticated;
revoke all on function public.submission_is_open(uuid), public.submission_files_check() from public, anon, authenticated;
grant execute on function public.submission_is_open(uuid) to authenticated;
grant select, delete on public.submission_files to authenticated;
grant insert (submission_id, storage_path, file_name, mime_type, size_bytes) on public.submission_files to authenticated;

alter table public.submission_files enable row level security;

create policy submission_files_select on public.submission_files for select to authenticated
  using (exists (
    select 1 from public.submissions s join public.assignments a on a.id = s.assignment_id
    where s.id = submission_id
      and (s.student_id = public.current_active_user() or public.is_class_teacher(a.class_id) or public.is_platform_admin())
  ));
create policy submission_files_insert on public.submission_files for insert to authenticated
  with check (public.submission_is_open(submission_id));
create policy submission_files_delete on public.submission_files for delete to authenticated
  using (public.submission_is_open(submission_id));

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('submission-files', 'submission-files', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy submission_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'submission-files'
    and (
      (storage.foldername(name))[3] = public.current_active_user()::text
      or public.is_class_teacher(public.try_uuid((storage.foldername(name))[1]))
    )
  );

create policy submission_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'submission-files'
    and (storage.foldername(name))[3] = public.current_active_user()::text
    and exists (
      select 1 from public.submissions s
      join public.assignments a on a.id = s.assignment_id
      where a.id = public.try_uuid((storage.foldername(name))[2])
        and a.class_id = public.try_uuid((storage.foldername(name))[1])
        and s.student_id = public.current_active_user()
        and public.submission_is_open(s.id)
    )
  );

create policy submission_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'submission-files'
    and (storage.foldername(name))[3] = public.current_active_user()::text
    and exists (
      select 1 from public.submissions s
      where s.assignment_id = public.try_uuid((storage.foldername(name))[2])
        and s.student_id = public.current_active_user()
        and public.submission_is_open(s.id)
    )
  );
