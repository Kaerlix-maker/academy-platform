-- ============================================================================
-- إصلاح: تحديث الإعدادات كان يفشل على Supabase
-- Supabase enables pg-safeupdate for API calls, which rejects any UPDATE
-- without a WHERE clause ("UPDATE requires a WHERE clause"). platform_settings
-- has a single row (id = true), so both functions now target it explicitly.
-- scripts/lint-sql.py now fails the build on this pattern.
-- ============================================================================

create or replace function public.update_platform_fee(p_fee integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings set platform_fee_dzd = p_fee where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.platform_fee', jsonb_build_object('platform_fee_dzd', p_fee));
end $$;

create or replace function public.update_payment_details(p_name text, p_rip text, p_ccp text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := public.require_admin();
begin
  update public.platform_settings
     set payee_name = nullif(btrim(coalesce(p_name, '')), ''),
         baridimob_rip = nullif(regexp_replace(coalesce(p_rip, ''), '\s', '', 'g'), ''),
         ccp_account = nullif(btrim(coalesce(p_ccp, '')), '')
   where id;
  insert into public.admin_audit_log (admin_id, action, details)
  values (v_admin, 'settings.payment_details', jsonb_build_object('rip', p_rip, 'ccp', p_ccp));
end $$;
