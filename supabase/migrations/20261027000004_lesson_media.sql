-- ============================================================================
-- الدروس: رابط فيديو، أنواع الملفات المسموحة، ومعرفة الطالب لحالة وصوله
-- ============================================================================

-- Video links: only well-known hosts, https only. The page embeds YouTube and
-- opens other hosts in a new tab.
alter table public.lessons add column video_url text
  check (video_url is null or (
    char_length(video_url) <= 500
    and video_url ~ '^https://((www|m)\.)?(youtube\.com|youtu\.be|drive\.google\.com|vimeo\.com)/'
  ));
grant insert (video_url), update (video_url) on public.lessons to authenticated;

-- Lesson files: documents and images only (no executables, no HTML).
alter table public.lesson_files add constraint lesson_files_mime_check check (mime_type in (
  'application/pdf',
  'image/jpeg', 'image/png', 'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
));
update storage.buckets set allowed_mime_types = array[
  'application/pdf',
  'image/jpeg', 'image/png', 'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
] where id = 'lesson-files';

-- Lets a student's page say "pay to unlock" instead of an empty list.
-- Returns: 'teacher' | 'open' | 'locked' | 'none'
create function public.my_class_access(p_class uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_class_teacher(p_class) then 'teacher'
    when public.is_class_student(p_class) then 'open'
    when public.is_class_member(p_class) then 'locked'
    else 'none'
  end
$$;
revoke all on function public.my_class_access(uuid) from public, anon;
grant execute on function public.my_class_access(uuid) to authenticated;
