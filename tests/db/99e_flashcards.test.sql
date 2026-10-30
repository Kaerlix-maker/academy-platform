-- بطاقات الذاكرة: الجدولة SM-2، الحد اليومي للجديد، المراجعات المستحقة، والعزل
begin;
select tests.seed();

-- ---------------------------------------------------- SM-2 arithmetic
select tests.eq((select interval_days from public.sm2_next(2.5, 0, 0, 2)), 1::numeric, 'new card + good: tomorrow');
select tests.eq((select interval_days from public.sm2_next(2.5, 1, 1, 2)), 3::numeric, 'second good: 3 days');
select tests.eq((select interval_days from public.sm2_next(2.5, 3, 2, 2)), 7.5::numeric, 'third good: 3 x 2.5 = 7.5 days');
select tests.eq((select interval_days from public.sm2_next(2.5, 7.5, 3, 0)), 0.007::numeric, 'forgot: back in ~10 minutes');
select tests.eq((select repetitions from public.sm2_next(2.5, 7.5, 3, 0)), 0, 'forgot: repetitions reset');
select tests.eq((select ease from public.sm2_next(1.35, 2, 2, 0)), 1.3::numeric, 'ease never drops below 1.3');
select tests.eq((select interval_days from public.sm2_next(2.5, 0, 0, 3)), 3::numeric, 'new card + easy: 3 days');
select tests.eq((select interval_days from public.sm2_next(3.5, 300, 9, 3)), 365::numeric, 'intervals are capped at a year');
select tests.throws('select public.sm2_next(2.5, 0, 0, 7)', 'invalid grade refused', '22023');

-- ---------------------------------------------------- teacher builds a deck
select tests.login(tests.id('t_a'));
set local role authenticated;
create temp table dk (id uuid) on commit drop;
grant all on dk to authenticated;
with x as (insert into public.flashcard_decks (class_id, title) values (tests.id('c_a1'), 'قوانين الفيزياء') returning id)
insert into dk select id from x;
select tests.throws('update public.flashcard_decks set is_published = true', 'empty deck cannot be published', 'P0001');
insert into public.flashcards (deck_id, front, back, position)
select (select id from dk), 'سؤال ' || g, 'جواب ' || g, g from generate_series(1, 14) g;
select tests.lives('update public.flashcard_decks set is_published = true', 'deck published');
select tests.login(tests.id('t_b'));
select tests.throws(format('insert into public.flashcards (deck_id, front, back) values (%L, ''دخيل'', ''x'')', (select id from dk)),
  'other teacher cannot add cards', '42501');
select tests.eq(tests.count('select 1 from public.flashcards'), 0::bigint, 'other teacher sees no cards');

-- ---------------------------------------------------- student: day 1
select tests.login(tests.id('s1'));
select tests.eq((public.cards_summary(tests.id('c_a1'))->>'new')::int, 10, '10 new cards a day');
select tests.eq((public.cards_summary(tests.id('c_a1'))->>'total')::int, 14, 'deck has 14 cards');
create temp table q1 as select * from public.cards_due(tests.id('c_a1'));
select tests.eq((select count(*) from q1)::int, 10, 'first queue: 10 new cards (not all 14)');
select tests.eq((select front from q1 limit 1), 'سؤال 1', 'new cards come in deck order');

-- answer: card 1 forgotten, the 9 others good
select public.review_card(card_id, case when front = 'سؤال 1' then 0 else 2 end) from q1;
select tests.eq((public.cards_summary(tests.id('c_a1'))->>'new')::int, 0, 'daily new limit reached');
select tests.eq(tests.count('select 1 from public.cards_due(tests.id(''c_a1''))'), 0::bigint, 'nothing due right now (forgotten card returns in 10 min)');

-- 15 minutes later the forgotten card is due again; good ones are not
reset role;
update public.card_states set due_at = due_at - interval '15 minutes' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq((select string_agg(front, ',') from public.cards_due(tests.id('c_a1'))), 'سؤال 1', 'only the forgotten card is due');

-- next day: the 9 "good" cards are due, plus the 4 remaining new ones
reset role;
update public.card_states set due_at = due_at - interval '1 day', first_seen_at = first_seen_at - interval '1 day' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.eq(tests.count('select 1 from public.cards_due(tests.id(''c_a1'')) where not is_new'), 10::bigint, 'next day: 10 reviews due');
select tests.eq(tests.count('select 1 from public.cards_due(tests.id(''c_a1'')) where is_new'), 4::bigint, 'and the 4 remaining new cards');
select tests.throws('insert into public.card_states (card_id, student_id, class_id) select id, auth.uid(), class_id from public.flashcards limit 1',
  'states cannot be written directly', '42501');

-- other students / classes / anon
select tests.login(tests.id('s2'));
select tests.throws(format('select * from public.cards_due(%L)', tests.id('c_a1')), 'other class student gets nothing', '42501');
select tests.throws(format('select public.review_card(%L, 3)', (select card_id from q1 limit 1)), 'and cannot review', '42501');
select tests.eq(tests.count('select 1 from public.card_states'), 0::bigint, 'and sees no states');

select tests.login(tests.id('t_a'));
select tests.eq((select students from public.deck_stats(tests.id('c_a1'))), 1, 'teacher sees 1 student uses the deck');

reset role;
update public.class_members set joined_at = now() - interval '30 days' where student_id = tests.id('s1');
select tests.login(tests.id('s1'));
set local role authenticated;
select tests.throws(format('select * from public.cards_due(%L)', tests.id('c_a1')), 'unpaid student cannot review', '42501');
reset role;
select tests.logout();
set local role anon;
select tests.throws('select 1 from public.flashcards', 'anon cannot read cards', '42501');
rollback;
