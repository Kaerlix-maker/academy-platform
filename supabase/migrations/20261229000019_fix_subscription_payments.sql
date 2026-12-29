-- ============================================================================
-- إصلاح أخطاء دفع الاشتراك
--   1. إذا رفع المدير العمولة فوق سعر قسم موجود، كان كل دفع لذلك القسم يفشل
--      (amount_dzd >= platform_fee_dzd). العمولة الآن لا تتجاوز سعر القسم.
--   2. لا يمكن الدفع لقسم مؤرشف.
--   3. إيصال رُفع ثم فشل تسجيل دفعته كان يبقى في التخزين إلى الأبد: لم تكن
--      للطالب صلاحية حذفه. يُحذف الآن ما دام غير مرتبط بأي دفعة.
-- ============================================================================

create or replace function public.submit_baridimob_payment(
  p_class uuid, p_period date, p_reference text, p_receipt_path text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.current_active_user();
  v_class public.classes%rowtype;
  v_academy public.academies%rowtype;
  v_fee integer;
  v_id uuid;
  v_cur date := public.current_period();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.is_class_member(p_class) then
    raise exception 'not a member of this class' using errcode = '42501';
  end if;
  if p_period is null or p_period <> date_trunc('month', p_period)::date
     or p_period < v_cur or p_period > (v_cur + interval '1 month')::date then
    raise exception 'you can only pay for the current or the next month' using errcode = 'P0001';
  end if;
  if p_reference is null or char_length(btrim(p_reference)) < 3 then
    raise exception 'transaction number is required' using errcode = 'P0001';
  end if;
  if p_receipt_path is null
     or (storage.foldername(p_receipt_path))[1] is distinct from v_uid::text
     or not exists (select 1 from storage.objects o
                    where o.bucket_id = 'payment-receipts' and o.name = p_receipt_path) then
    raise exception 'upload the receipt first' using errcode = 'P0001';
  end if;
  if (select count(*) from public.payments
      where student_id = v_uid and submitted_at > now() - interval '1 day') >= 10 then
    raise exception 'too many payment submissions today' using errcode = 'P0001';
  end if;

  select * into v_class from public.classes where id = p_class;
  if v_class.is_archived then
    raise exception 'class is archived' using errcode = 'P0001';
  end if;
  select * into v_academy from public.academies a where a.id = v_class.academy_id;
  select least(platform_fee_dzd, v_class.monthly_price_dzd) into v_fee from public.platform_settings;

  insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd,
                               platform_fee_dzd, method, reference, receipt_path, collected_by)
  values (v_uid, p_class, v_academy.owner_id, p_period, v_class.monthly_price_dzd,
          v_fee, 'baridimob', btrim(p_reference), p_receipt_path,
          case when v_academy.collects_directly and v_academy.baridimob_rip is not null
               then 'teacher'::public.payment_collector else 'platform'::public.payment_collector end)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'a payment for this month is already pending or confirmed' using errcode = 'P0001';
end $$;

create or replace function public.record_gateway_payment(
  p_gateway_payment_id text, p_student uuid, p_class uuid, p_period date, p_amount_paid integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_class public.classes%rowtype;
  v_teacher uuid;
  v_fee integer;
  v_id uuid;
begin
  select id into v_id from public.payments where gateway_payment_id = p_gateway_payment_id;
  if found then
    return v_id; -- webhook delivered twice: idempotent
  end if;
  select * into v_class from public.classes where id = p_class;
  if not found then
    raise exception 'class not found' using errcode = 'P0002';
  end if;
  if p_amount_paid <> v_class.monthly_price_dzd then
    raise exception 'amount paid (%) does not match class price (%)', p_amount_paid, v_class.monthly_price_dzd
      using errcode = 'P0001';
  end if;
  select a.owner_id into v_teacher from public.academies a where a.id = v_class.academy_id;
  select least(platform_fee_dzd, v_class.monthly_price_dzd) into v_fee from public.platform_settings;
  insert into public.payments (student_id, class_id, teacher_id, period_month, amount_dzd,
                               platform_fee_dzd, method, status, gateway_payment_id, reviewed_at)
  values (p_student, p_class, v_teacher, p_period, p_amount_paid, v_fee,
          'cib_edahabia', 'confirmed', p_gateway_payment_id, now())
  returning id into v_id;
  return v_id;
end $$;

create policy receipts_delete_unused on storage.objects for delete to authenticated
  using (bucket_id = 'payment-receipts'
         and (storage.foldername(name))[1] = public.current_active_user()::text
         and not exists (select 1 from public.payments x where x.receipt_path = objects.name)
         and not exists (select 1 from public.fee_settlements f where f.receipt_path = objects.name));
