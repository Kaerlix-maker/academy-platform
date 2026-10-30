-- ============================================================================
-- بطاقات الذاكرة بالتكرار المتباعد (خوارزمية SM-2 مثل Anki):
--   * الأستاذ ينشئ مجموعات بطاقات لكل قسم (وجه: سؤال / ظهر: جواب).
--   * الطالب يراجع كل يوم ما حان موعده: بطاقات جديدة (10 يوميًا) + ما يوشك أن يُنسى.
--   * تقييمه لنفسه (نسيت/صعب/جيد/سهل) يحدد موعد ظهور البطاقة التالي.
-- ============================================================================

create table public.flashcard_decks (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  is_published  boolean not null default false,
  created_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index flashcard_decks_class_idx on public.flashcard_decks(class_id);

create table public.flashcards (
  id          uuid primary key default gen_random_uuid(),
  deck_id     uuid not null references public.flashcard_decks(id) on delete cascade,
  class_id    uuid not null references public.classes(id) on delete cascade,
  front       text not null check (char_length(btrim(front)) between 1 and 1000),
  back        text not null check (char_length(btrim(back)) between 1 and 1000),
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);
create index flashcards_deck_idx on public.flashcards(deck_id, position);

-- One row per (student, card) once the student has seen it.
create table public.card_states (
  card_id        uuid not null references public.flashcards(id) on delete cascade,
  student_id     uuid not null references public.profiles(id) on delete cascade,
  class_id       uuid not null references public.classes(id) on delete cascade,
  ease           numeric(4,2) not null default 2.5,
  interval_days  numeric(8,3) not null default 0,
  repetitions    integer not null default 0,
  lapses         integer not null default 0,
  due_at         timestamptz not null default now(),
  first_seen_at  timestamptz not null default now(),
  last_review_at timestamptz not null default now(),
  primary key (card_id, student_id)
);
create index card_states_due_idx on public.card_states(student_id, class_id, due_at);

-- ---------------------------------------------------------------- guards
create function public.flashcard_decks_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.class_id := old.class_id;
    new.created_by := old.created_by;
    if new.is_published and not exists (select 1 from public.flashcards f where f.deck_id = new.id) then
      raise exception 'deck has no cards' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger flashcard_decks_guard before insert or update on public.flashcard_decks
  for each row execute function public.flashcard_decks_guard();
create trigger flashcard_decks_updated_at before update on public.flashcard_decks
  for each row execute function public.set_updated_at();

create function public.flashcards_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select d.class_id into new.class_id from public.flashcard_decks d where d.id = new.deck_id;
  if tg_op = 'UPDATE' then new.deck_id := old.deck_id; end if;
  if tg_op = 'INSERT' and (select count(*) from public.flashcards f where f.deck_id = new.deck_id) >= 500 then
    raise exception 'too many cards in this deck' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger flashcards_guard before insert or update on public.flashcards
  for each row execute function public.flashcards_guard();

-- ---------------------------------------------------------------- RLS
alter table public.flashcard_decks enable row level security;
alter table public.flashcards enable row level security;
alter table public.card_states enable row level security;

create policy flashcard_decks_select on public.flashcard_decks for select to authenticated
  using (public.is_class_teacher(class_id) or (is_published and public.is_class_student(class_id)) or public.is_platform_admin());
create policy flashcard_decks_insert on public.flashcard_decks for insert to authenticated
  with check (public.is_class_teacher(class_id));
create policy flashcard_decks_update on public.flashcard_decks for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy flashcard_decks_delete on public.flashcard_decks for delete to authenticated
  using (public.is_class_teacher(class_id));

create policy flashcards_select on public.flashcards for select to authenticated
  using (public.is_class_teacher(class_id) or public.is_platform_admin()
         or (public.is_class_student(class_id)
             and exists (select 1 from public.flashcard_decks d where d.id = deck_id and d.is_published)));
create policy flashcards_insert on public.flashcards for insert to authenticated
  with check (public.is_class_teacher((select d.class_id from public.flashcard_decks d where d.id = deck_id)));
create policy flashcards_update on public.flashcards for update to authenticated
  using (public.is_class_teacher(class_id)) with check (public.is_class_teacher(class_id));
create policy flashcards_delete on public.flashcards for delete to authenticated
  using (public.is_class_teacher(class_id));

create policy card_states_select on public.card_states for select to authenticated
  using (student_id = public.current_active_user() or public.is_class_teacher(class_id) or public.is_platform_admin());

revoke all on public.flashcard_decks, public.flashcards, public.card_states from anon, authenticated;
grant select, delete on public.flashcard_decks, public.flashcards to authenticated;
grant insert (class_id, title), update (title, is_published) on public.flashcard_decks to authenticated;
grant insert (deck_id, front, back, position), update (front, back, position) on public.flashcards to authenticated;
grant select on public.card_states to authenticated;

-- ---------------------------------------------------------------- scheduling (SM-2)
-- grade: 0 = نسيت (again), 1 = صعب (hard), 2 = جيد (good), 3 = سهل (easy).
-- Returns the new (ease, interval_days, repetitions). interval 0.007 day ≈ 10 minutes.
create function public.sm2_next(p_ease numeric, p_interval numeric, p_reps integer, p_grade integer,
                                out ease numeric, out interval_days numeric, out repetitions integer)
language plpgsql immutable set search_path = '' as $$
begin
  if p_grade = 0 then
    ease := greatest(1.3, p_ease - 0.2); interval_days := 0.007; repetitions := 0;
  elsif p_grade = 1 then
    ease := greatest(1.3, p_ease - 0.15);
    interval_days := case when p_reps = 0 then 0.5 else greatest(1, round(p_interval * 1.2, 3)) end;
    repetitions := p_reps + 1;
  elsif p_grade = 2 then
    ease := p_ease;
    interval_days := case when p_reps = 0 then 1 when p_reps = 1 then 3 else round(p_interval * p_ease, 3) end;
    repetitions := p_reps + 1;
  elsif p_grade = 3 then
    ease := least(3.5, p_ease + 0.15);
    interval_days := case when p_reps = 0 then 3 when p_reps = 1 then 6 else round(p_interval * p_ease * 1.3, 3) end;
    repetitions := p_reps + 1;
  else
    raise exception 'grade must be 0..3' using errcode = '22023';
  end if;
  interval_days := least(interval_days, 365);
end $$;

-- Today's queue for a class: due reviews first, then up to 10 new cards a day.
create function public.cards_due(p_class uuid, p_limit integer default 30)
returns table (card_id uuid, deck_title text, front text, back text, is_new boolean,
               ease numeric, interval_days numeric, repetitions integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_new_today integer;
begin
  if not public.is_class_student(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) into v_new_today from public.card_states s
  where s.student_id = v_uid and s.class_id = p_class
    and s.first_seen_at >= date_trunc('day', now() at time zone 'Africa/Algiers') at time zone 'Africa/Algiers';
  return query
  (select f.id, d.title, f.front, f.back, false, s.ease, s.interval_days, s.repetitions
   from public.card_states s
   join public.flashcards f on f.id = s.card_id
   join public.flashcard_decks d on d.id = f.deck_id and d.is_published
   where s.student_id = v_uid and s.class_id = p_class and s.due_at <= now()
   order by s.due_at
   limit least(greatest(coalesce(p_limit, 30), 1), 100))
  union all
  (select f.id, d.title, f.front, f.back, true, 2.5::numeric, 0::numeric, 0
   from public.flashcards f
   join public.flashcard_decks d on d.id = f.deck_id and d.is_published
   where f.class_id = p_class
     and not exists (select 1 from public.card_states s where s.card_id = f.id and s.student_id = v_uid)
   order by d.created_at, f.position, f.created_at
   limit greatest(0, 10 - v_new_today));
end $$;

-- Counts for badges: due now, new available today, and total cards learned.
create function public.cards_summary(p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := public.current_active_user(); v_new_today integer;
begin
  if not public.is_class_student(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) into v_new_today from public.card_states s
  where s.student_id = v_uid and s.class_id = p_class
    and s.first_seen_at >= date_trunc('day', now() at time zone 'Africa/Algiers') at time zone 'Africa/Algiers';
  return jsonb_build_object(
    'due', (select count(*) from public.card_states s join public.flashcards f on f.id = s.card_id
            join public.flashcard_decks d on d.id = f.deck_id and d.is_published
            where s.student_id = v_uid and s.class_id = p_class and s.due_at <= now()),
    'new', least(greatest(0, 10 - v_new_today), (
            select count(*) from public.flashcards f join public.flashcard_decks d on d.id = f.deck_id and d.is_published
            where f.class_id = p_class and not exists (select 1 from public.card_states s where s.card_id = f.id and s.student_id = v_uid))),
    'learned', (select count(*) from public.card_states s where s.student_id = v_uid and s.class_id = p_class and s.repetitions >= 2),
    'total', (select count(*) from public.flashcards f join public.flashcard_decks d on d.id = f.deck_id and d.is_published where f.class_id = p_class));
end $$;

-- Record one answer and schedule the next review. Returns the next due time.
create function public.review_card(p_card uuid, p_grade integer) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class uuid;
  v_state public.card_states%rowtype;
  v_next record;
begin
  select f.class_id into v_class from public.flashcards f
  join public.flashcard_decks d on d.id = f.deck_id and d.is_published where f.id = p_card;
  if v_class is null or not public.is_class_student(v_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_state from public.card_states where card_id = p_card and student_id = v_uid;
  if not found then
    v_state.ease := 2.5; v_state.interval_days := 0; v_state.repetitions := 0; v_state.lapses := 0;
  end if;
  select * into v_next from public.sm2_next(v_state.ease, v_state.interval_days, v_state.repetitions, p_grade);
  insert into public.card_states (card_id, student_id, class_id, ease, interval_days, repetitions, lapses, due_at, last_review_at)
  values (p_card, v_uid, v_class, v_next.ease, v_next.interval_days, v_next.repetitions,
          case when p_grade = 0 then 1 else 0 end, now() + make_interval(secs => v_next.interval_days * 86400), now())
  on conflict (card_id, student_id) do update
    set ease = excluded.ease, interval_days = excluded.interval_days, repetitions = excluded.repetitions,
        lapses = public.card_states.lapses + excluded.lapses, due_at = excluded.due_at, last_review_at = now()
    where public.card_states.card_id = excluded.card_id and public.card_states.student_id = excluded.student_id;
  return now() + make_interval(secs => v_next.interval_days * 86400);
end $$;

-- Teacher: how the class uses each deck.
create function public.deck_stats(p_class uuid)
returns table (deck_id uuid, cards integer, students integer, learned integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_class_teacher(p_class) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  select d.id, (select count(*)::int from public.flashcards f where f.deck_id = d.id),
         (select count(distinct s.student_id)::int from public.card_states s join public.flashcards f on f.id = s.card_id where f.deck_id = d.id),
         (select count(*)::int from public.card_states s join public.flashcards f on f.id = s.card_id where f.deck_id = d.id and s.repetitions >= 2)
  from public.flashcard_decks d where d.class_id = p_class;
end $$;

revoke all on function public.sm2_next(numeric, numeric, integer, integer), public.cards_due(uuid, integer),
  public.cards_summary(uuid), public.review_card(uuid, integer), public.deck_stats(uuid) from public, anon, authenticated;
grant execute on function public.sm2_next(numeric, numeric, integer, integer), public.cards_due(uuid, integer),
  public.cards_summary(uuid), public.review_card(uuid, integer), public.deck_stats(uuid) to authenticated;
