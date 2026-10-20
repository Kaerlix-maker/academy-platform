-- Assertion helpers for database tests. Loaded after the migrations.
create schema tests;
grant usage on schema tests to authenticated, anon, service_role;

-- Create a real auth user (fires the sign-up trigger) and return its id.
create function tests.create_user(p_email text, p_type text, p_name text) returns uuid
language plpgsql security definer as $$
declare v_id uuid;
begin
  insert into auth.users (email, raw_user_meta_data)
  values (p_email, jsonb_build_object('account_type', p_type, 'full_name', p_name))
  returning id into v_id;
  return v_id;
end $$;

-- Act as a given user for the rest of the transaction (caller must then
-- `set local role authenticated`).
create function tests.login(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

create function tests.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '', true);
$$;

create function tests.eq(p_actual anyelement, p_expected anyelement, p_msg text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL: % (expected %, got %)', p_msg, p_expected, p_actual;
  end if;
  raise notice 'ok - %', p_msg;
end $$;

-- Run a statement and require it to fail. Optional SQLSTATE check.
create function tests.throws(p_sql text, p_msg text, p_state text default null) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_state is not null and sqlstate <> p_state then
      raise exception 'FAIL: % (expected error %, got % "%")', p_msg, p_state, sqlstate, sqlerrm;
    end if;
    raise notice 'ok - % [%: %]', p_msg, sqlstate, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have failed)', p_msg;
end $$;

-- Run a statement and require it to succeed.
create function tests.lives(p_sql text, p_msg text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise notice 'ok - %', p_msg;
exception when others then
  raise exception 'FAIL: % (% "%")', p_msg, sqlstate, sqlerrm;
end $$;

-- Count rows of a query as the current role (so RLS applies).
create function tests.count(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', p_sql) into n;
  return n;
end $$;

grant execute on all functions in schema tests to authenticated, anon, service_role;

-- ---------------------------------------------------------------------------
-- Standard fixture. Two independent teachers (A and B), each with one academy
-- and one class; students S1 (in class A1), S2 (in class B1), S3 (no class);
-- one platform admin. Ids are stored in a temp table and read with tests.id().
-- Must be called as the superuser, inside the test's transaction.
create function tests.seed() returns void language plpgsql as $$
declare
  t_a uuid; t_b uuid; s1 uuid; s2 uuid; s3 uuid; adm uuid;
  ac_a uuid; ac_b uuid; c_a1 uuid; c_b1 uuid;
  l_a_pub uuid; l_a_draft uuid; l_b_pub uuid;
  as_a_pub uuid; as_a_draft uuid; as_b_pub uuid;
begin
  t_a := tests.create_user('teacher.a@test.dz', 'teacher', 'الأستاذ أحمد');
  t_b := tests.create_user('teacher.b@test.dz', 'teacher', 'الأستاذة سارة');
  s1  := tests.create_user('s1@test.dz', 'student', 'طالب أول');
  s2  := tests.create_user('s2@test.dz', 'student', 'طالب ثان');
  s3  := tests.create_user('s3@test.dz', 'student', 'طالب ثالث');
  adm := tests.create_user('admin@test.dz', 'student', 'المدير');
  insert into public.platform_admins (user_id) values (adm);

  insert into public.academies (owner_id, name) values (t_a, 'أكاديمية أحمد') returning id into ac_a;
  insert into public.academies (owner_id, name) values (t_b, 'أكاديمية سارة') returning id into ac_b;
  insert into public.classes (academy_id, name, monthly_price_dzd) values (ac_a, 'رياضيات 3 ثانوي', 1500) returning id into c_a1;
  insert into public.classes (academy_id, name, monthly_price_dzd) values (ac_b, 'فيزياء 2 ثانوي', 2000) returning id into c_b1;
  insert into public.class_members (class_id, student_id) values (c_a1, s1), (c_b1, s2);

  insert into public.lessons (class_id, title, body, is_published, created_by)
    values (c_a1, 'الدوال الأسية', 'محتوى', true, t_a) returning id into l_a_pub;
  insert into public.lessons (class_id, title, body, is_published, created_by)
    values (c_a1, 'مسودة درس', 'لم ينشر', false, t_a) returning id into l_a_draft;
  insert into public.lessons (class_id, title, body, is_published, created_by)
    values (c_b1, 'قوانين نيوتن', 'محتوى', true, t_b) returning id into l_b_pub;

  insert into public.assignments (class_id, title, is_published, due_at, created_by)
    values (c_a1, 'واجب الدوال', true, now() + interval '7 days', t_a) returning id into as_a_pub;
  insert into public.assignments (class_id, title, is_published, created_by)
    values (c_a1, 'واجب غير منشور', false, t_a) returning id into as_a_draft;
  insert into public.assignments (class_id, title, is_published, created_by)
    values (c_b1, 'واجب الفيزياء', true, t_b) returning id into as_b_pub;

  create temp table fx (key text primary key, id uuid not null) on commit drop;
  insert into fx values
    ('t_a', t_a), ('t_b', t_b), ('s1', s1), ('s2', s2), ('s3', s3), ('adm', adm),
    ('ac_a', ac_a), ('ac_b', ac_b), ('c_a1', c_a1), ('c_b1', c_b1),
    ('l_a_pub', l_a_pub), ('l_a_draft', l_a_draft), ('l_b_pub', l_b_pub),
    ('as_a_pub', as_a_pub), ('as_a_draft', as_a_draft), ('as_b_pub', as_b_pub);
  grant select on fx to authenticated, anon, service_role;
end $$;

create function tests.id(p_key text) returns uuid language plpgsql stable as $$
declare v uuid;
begin
  execute 'select id from pg_temp.fx where key = $1' into v using p_key;
  if v is null then raise exception 'unknown fixture key %', p_key; end if;
  return v;
end $$;

grant execute on all functions in schema tests to authenticated, anon, service_role;
