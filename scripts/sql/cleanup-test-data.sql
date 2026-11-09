-- ============================================================================
-- تنظيف بيانات التجربة قبل الإطلاق: يحذف كل المستخدمين ما عدا المدير/المديرين،
-- وكل الأقسام والدروس والدفعات والاختبارات... ويُبقي إعدادات المنصة (RIP، الأسعار).
-- يُشغَّل مرة واحدة في Supabase → SQL Editor. لا رجوع بعده.
-- (الملفات المرفوعة تُحذف من Storage يدويًا: انظر التعليمات.)
-- ============================================================================
begin;

do $$
begin
  if not exists (select 1 from public.platform_admins a join auth.users u on u.id = a.user_id) then
    raise exception 'لا يوجد حساب مدير. توقّف التنظيف حتى لا تفقد الدخول إلى لوحة الإدارة.';
  end if;
end $$;

-- everything that belongs to classes, students, parents and payments
truncate table
  public.classes, public.class_members, public.lessons, public.lesson_files, public.assignments,
  public.submissions, public.submission_files, public.join_attempts, public.payments,
  public.teacher_payouts, public.staff_payouts, public.fee_settlements, public.academy_teachers,
  public.live_sessions, public.live_attendance, public.quizzes, public.quiz_questions,
  public.quiz_attempts, public.question_answers, public.bank_items, public.lesson_videos,
  public.lesson_views, public.teacher_video_quota, public.parent_codes, public.parent_links,
  public.parent_link_attempts, public.flashcard_decks, public.flashcards, public.card_states,
  public.discussion_threads, public.discussion_replies, public.admin_audit_log
cascade;

-- academies of non-admin users, then the users themselves (profiles follow)
delete from public.academies x
 where not exists (select 1 from public.platform_admins a where a.user_id = x.owner_id);
delete from auth.users u
 where not exists (select 1 from public.platform_admins a where a.user_id = u.id);

commit;

-- what is left (should be: your admin account(s) only, and zero classes)
select (select count(*) from auth.users)      as users_left,
       (select count(*) from public.profiles) as profiles_left,
       (select count(*) from public.classes)  as classes_left,
       (select count(*) from public.payments) as payments_left;
