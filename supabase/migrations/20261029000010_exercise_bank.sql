-- ============================================================================
-- بنك التمارين والمواضيع: لكل قسم، مرتب حسب الفصول. نص PDF وحل PDF،
-- والأستاذ يقرر متى يظهر الحل للطلاب.
-- Storage path: <class_id>/<item_id>/statement.pdf | solution.pdf
-- ============================================================================

create type public.bank_kind as enum ('exercise', 'exam');

create table public.bank_items (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes(id) on delete cascade,
  kind              public.bank_kind not null default 'exercise',
  chapter           text not null default '' check (char_length(chapter) <= 120),
  title             text not null check (char_length(btrim(title)) between 2 and 200),
  exam_year         integer check (exam_year between 1990 and 2100),
  statement_path    text,
  solution_path     text,
  solution_visible  boolean not null default false,
  is_published      boolean not null default false,
  created_by        uuid not null references public.profiles(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (statement_path is null or statement_path = class_id || '/' || id || '/statement.pdf'),
  check (solution_path is null or solution_path = class_id || '/' || id || '/solution.pdf'),
  check (not is_published or statement_path is not null)
);
create index bank_items_class_idx on public.bank_items(class_id, chapter);

create function public.bank_items_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.class_id := old.class_id;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;
create trigger bank_items_guard before insert or update on public.bank_items
  for each row execute function public.bank_items_guard();
create trigger bank_items_updated_at before update on public.bank_items
  for each row execute function public.set_updated_at();

alter table public.bank_items enable row level security;

create policy bank_items_select on public.bank_items for select to authenticated
  using (public.is_class_teacher(class_id)
         or (is_published and public.is_class_student(class_id))
         or public.is_platform_admin());
create policy bank_items_insert on public.bank_items for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy bank_items_update on public.bank_items for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy bank_items_delete on public.bank_items for delete to authenticated
  using (public.is_class_teacher(class_id));

revoke all on public.bank_items from anon, authenticated;
grant select, delete on public.bank_items to authenticated;
grant insert (class_id, kind, chapter, title, exam_year, solution_visible),
      update (kind, chapter, title, exam_year, statement_path, solution_path, solution_visible, is_published)
  on public.bank_items to authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bank-files', 'bank-files', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

-- Teachers write only into an item of their own class, with the two fixed names.
create policy bank_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'bank-files'
    and (storage.foldername(name))[3] is null
    and split_part(name, '/', 3) in ('statement.pdf', 'solution.pdf')
    and exists (select 1 from public.bank_items b
                where b.id = public.try_uuid((storage.foldername(name))[2])
                  and b.class_id = public.try_uuid((storage.foldername(name))[1])
                  and public.is_class_teacher(b.class_id))
  );
create policy bank_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'bank-files' and public.is_class_teacher(public.try_uuid((storage.foldername(name))[1])));
create policy bank_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'bank-files' and public.is_class_teacher(public.try_uuid((storage.foldername(name))[1])));

-- Students: statement of a published item; solution only once the teacher shows it.
create policy bank_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'bank-files'
    and (
      public.is_class_teacher(public.try_uuid((storage.foldername(name))[1]))
      or exists (
        select 1 from public.bank_items b
        where b.id = public.try_uuid((storage.foldername(name))[2])
          and b.class_id = public.try_uuid((storage.foldername(name))[1])
          and b.is_published
          and public.is_class_student(b.class_id)
          and (split_part(name, '/', 3) = 'statement.pdf'
               or (split_part(name, '/', 3) = 'solution.pdf' and b.solution_visible))
      )
    )
  );
