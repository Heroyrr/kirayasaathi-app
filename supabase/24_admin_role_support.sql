-- =====================================================================
-- KirayaSaathi  |  PART 24: admin role + KirayaSaathi Support requests + lead tag
--   1. users.role      'owner' (default) or 'admin'. The app sends "role" with the user, so the app knows who is admin.
--   2. support_requests  the form in More > KirayaSaathi Support (name, number, request)
--   3. leads.admin_tag   a tag only the admin sees and sets (hot, fake, duplicate, partner-x ...)
--   4. api_admin_* functions for your future admin panel. Each one checks that the caller is an admin.
--      The panel can log in with the normal Supabase login (email + password) and call them. No service key needed.
-- Email + password login needs NO SQL: it uses Supabase Auth, and api_bootstrap (part 21) already makes the owner profile.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

-- ---------- 1. role ----------
alter table public.users add column if not exists role text not null default 'owner';
alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check check (role in ('owner', 'admin'));

create or replace function public._is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from users where auth_id = auth.uid() and role = 'admin' and disabled_at is null)
$$;

create or replace function public._need_admin() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public._is_admin() then perform public._err('FORBIDDEN', 'This is only for the KirayaSaathi admin.', 403); end if;
end $$;

-- same as part 18, plus "role"
create or replace function public._user_json(u users) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', u.id, 'name', u.name, 'phone', u.phone, 'email', u.email, 'language', u.language,
    'role', u.role,
    'partner', (select jsonb_build_object('name', pa.name, 'slug', pa.slug, 'logo_key', pa.logo_key)
                  from partners pa where pa.id = u.partner_id))
$$;

-- Make someone admin (SQL Editor only). The person must log in to the app once first (email or Google).
--   select admin_set_role('you@gmail.com', 'admin');
--   select admin_set_role('you@gmail.com', 'owner');     -- back to a normal owner
create or replace function public.admin_set_role(p_email text, p_role text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_role not in ('owner', 'admin') then raise exception 'Role must be owner or admin'; end if;
  update users set role = p_role where lower(email) = lower(trim(p_email));
  if not found then raise exception 'No user with email % (they must log in once first)', p_email; end if;
  return format('%s is now %s', p_email, p_role);
end $$;
revoke all on function public.admin_set_role(text, text) from public, anon, authenticated;

-- ---------- 2. support requests ----------
create table if not exists public.support_requests (
  id          bigint generated always as identity primary key,
  user_id     bigint references public.users(id) on delete set null,
  name        text not null,
  phone       text not null,
  request     text not null,
  status      text not null default 'new' check (status in ('new', 'processing', 'done')),
  created_at  timestamptz not null default now()
);
create index if not exists support_requests_status_idx on public.support_requests(status, created_at desc);
create index if not exists support_requests_user_idx on public.support_requests(user_id);
alter table public.support_requests enable row level security;
revoke all on public.support_requests from anon, authenticated;

-- an owner sends a request. Allowed even when the plan has ended (they may want help with exactly that).
create or replace function public.api_add_support_request(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid bigint := public._uid();
  v_name text := trim(coalesce(p->>'name', ''));
  v_ph text := right(regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g'), 10);
  v_req text := trim(coalesce(p->>'request', ''));
  v_id bigint;
begin
  if length(v_name) < 2 or length(v_name) > 80 or v_ph !~ '^[6-9][0-9]{9}$' or length(v_req) < 3 or length(v_req) > 1000 then
    perform public._err('E_VALIDATION', 'Please check the details you entered.');
  end if;
  if (select count(*) from support_requests where user_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    perform public._err('SUPPORT_TOO_MANY', 'You sent many requests. Please wait a while, or chat with us on WhatsApp.', 429);
  end if;
  insert into support_requests(user_id, name, phone, request) values (v_uid, v_name, v_ph, v_req) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- ---------- 3. lead tag (admin only) ----------
alter table public.leads add column if not exists admin_tag text;
create index if not exists leads_admin_tag_idx on public.leads(admin_tag) where admin_tag is not null;

-- ---------- 4. admin functions (for the future admin panel) ----------
-- numbers: how big is everything
create or replace function public.api_admin_overview(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._need_admin();
  return jsonb_build_object(
    'owners',       (select count(*) from users where role = 'owner'),
    'admins',       (select count(*) from users where role = 'admin'),
    'properties',   (select count(*) from properties),
    'leads',        (select count(*) from leads),
    'leads_today',  (select count(*) from leads where created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'support_new',  (select count(*) from support_requests where status = 'new'));
end $$;

-- all owners. p: q (name / phone / email), role, limit (max 200), offset
create or replace function public.api_admin_owners(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_q text := nullif(trim(coalesce(p->>'q', '')), ''); v_role text := nullif(p->>'role', '');
  v_lim int := least(greatest(coalesce(public._bid(p->>'limit'), 50), 1), 200);
  v_off int := greatest(coalesce(public._bid(p->>'offset'), 0), 0);
  v_total bigint; v_rows jsonb;
begin
  perform public._need_admin();
  select count(*) into v_total from users u
   where (v_role is null or u.role = v_role)
     and (v_q is null or u.name ilike '%' || v_q || '%' or coalesce(u.phone, '') like '%' || v_q || '%' or coalesce(u.email, '') ilike '%' || v_q || '%');
  select coalesce(jsonb_agg(r.j order by r.id desc), '[]'::jsonb) into v_rows from (
    select u.id, jsonb_build_object(
      'id', u.id, 'name', u.name, 'phone', u.phone, 'email', u.email, 'role', u.role,
      'disabled', u.disabled_at is not null, 'created_at', u.created_at,
      'partner', (select pa.name from partners pa where pa.id = u.partner_id),
      'plan', s.plan, 'plan_ends_at', s.ends_at,
      'properties', (select count(*) from properties pr where pr.user_id = u.id),
      'leads', (select count(*) from leads l where l.user_id = u.id)) j
      from users u left join subscriptions s on s.user_id = u.id
     where (v_role is null or u.role = v_role)
       and (v_q is null or u.name ilike '%' || v_q || '%' or coalesce(u.phone, '') like '%' || v_q || '%' or coalesce(u.email, '') ilike '%' || v_q || '%')
     order by u.id desc limit v_lim offset v_off) r;
  return jsonb_build_object('total', v_total, 'owners', v_rows);
end $$;

-- all properties. p: q (property name / address), owner_id, limit, offset
create or replace function public.api_admin_properties(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_q text := nullif(trim(coalesce(p->>'q', '')), ''); v_owner bigint := public._bid(p->>'owner_id');
  v_lim int := least(greatest(coalesce(public._bid(p->>'limit'), 50), 1), 200);
  v_off int := greatest(coalesce(public._bid(p->>'offset'), 0), 0);
  v_total bigint; v_rows jsonb;
begin
  perform public._need_admin();
  select count(*) into v_total from properties pr
   where (v_owner is null or pr.user_id = v_owner)
     and (v_q is null or pr.name ilike '%' || v_q || '%' or coalesce(pr.address, '') ilike '%' || v_q || '%');
  select coalesce(jsonb_agg(r.j order by r.id desc), '[]'::jsonb) into v_rows from (
    select pr.id, jsonb_build_object(
      'id', pr.id, 'name', pr.name, 'type', pr.type, 'address', pr.address, 'created_at', pr.created_at,
      'owner', jsonb_build_object('id', u.id, 'name', u.name, 'phone', u.phone, 'email', u.email),
      'partner', (select pa.name from partners pa where pa.id = u.partner_id),
      'leads', (select count(*) from lead_properties lp where lp.property_id = pr.id)) j
      from properties pr join users u on u.id = pr.user_id
     where (v_owner is null or pr.user_id = v_owner)
       and (v_q is null or pr.name ilike '%' || v_q || '%' or coalesce(pr.address, '') ilike '%' || v_q || '%')
     order by pr.id desc limit v_lim offset v_off) r;
  return jsonb_build_object('total', v_total, 'properties', v_rows);
end $$;

-- all leads of all owners. p: q (name / phone), status, source, tag ('none' = untagged), owner_id, limit, offset
create or replace function public.api_admin_leads(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_q text := nullif(trim(coalesce(p->>'q', '')), ''); v_st text := nullif(p->>'status', ''); v_src text := nullif(p->>'source', '');
  v_tag text := nullif(trim(coalesce(p->>'tag', '')), ''); v_owner bigint := public._bid(p->>'owner_id');
  v_lim int := least(greatest(coalesce(public._bid(p->>'limit'), 50), 1), 200);
  v_off int := greatest(coalesce(public._bid(p->>'offset'), 0), 0);
  v_total bigint; v_rows jsonb;
begin
  perform public._need_admin();
  select count(*) into v_total from leads l
   where (v_owner is null or l.user_id = v_owner) and (v_st is null or l.status = v_st) and (v_src is null or l.source = v_src)
     and (v_tag is null or (v_tag = 'none' and l.admin_tag is null) or l.admin_tag = v_tag)
     and (v_q is null or l.name ilike '%' || v_q || '%' or coalesce(l.phone, '') like '%' || v_q || '%');
  select coalesce(jsonb_agg(r.j order by r.id desc), '[]'::jsonb) into v_rows from (
    select l.id, jsonb_build_object(
      'id', l.id, 'name', l.name, 'phone', l.phone, 'note', l.note, 'status', l.status, 'source', l.source,
      'admin_tag', l.admin_tag, 'created_at', l.created_at,
      'owner', jsonb_build_object('id', u.id, 'name', u.name, 'phone', u.phone),
      'partner', (select pa.name from partners pa where pa.id = u.partner_id),
      'properties', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name) order by pr.id)
                                from lead_properties lp join properties pr on pr.id = lp.property_id where lp.lead_id = l.id), '[]'::jsonb)) j
      from leads l join users u on u.id = l.user_id
     where (v_owner is null or l.user_id = v_owner) and (v_st is null or l.status = v_st) and (v_src is null or l.source = v_src)
       and (v_tag is null or (v_tag = 'none' and l.admin_tag is null) or l.admin_tag = v_tag)
       and (v_q is null or l.name ilike '%' || v_q || '%' or coalesce(l.phone, '') like '%' || v_q || '%')
     order by l.id desc limit v_lim offset v_off) r;
  return jsonb_build_object('total', v_total, 'leads', v_rows);
end $$;

-- tag a lead. p: id, tag (empty = remove the tag)
create or replace function public.api_admin_tag_lead(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint := public._bid(p->>'id'); v_tag text := nullif(trim(coalesce(p->>'tag', '')), '');
begin
  perform public._need_admin();
  if v_tag is not null and length(v_tag) > 40 then perform public._err('E_VALIDATION', 'Tag is too long (40 letters).'); end if;
  update leads set admin_tag = v_tag where id = v_id;
  if not found then perform public._nf(); end if;
  return jsonb_build_object('id', v_id, 'admin_tag', v_tag);
end $$;

-- support requests. p: status (new | processing | done), limit, offset
create or replace function public.api_admin_support_requests(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_st text := nullif(p->>'status', '');
  v_lim int := least(greatest(coalesce(public._bid(p->>'limit'), 50), 1), 200);
  v_off int := greatest(coalesce(public._bid(p->>'offset'), 0), 0);
  v_total bigint; v_rows jsonb;
begin
  perform public._need_admin();
  select count(*) into v_total from support_requests s where v_st is null or s.status = v_st;
  select coalesce(jsonb_agg(r.j order by r.id desc), '[]'::jsonb) into v_rows from (
    select s.id, jsonb_build_object(
      'id', s.id, 'name', s.name, 'phone', s.phone, 'request', s.request, 'status', s.status, 'created_at', s.created_at,
      'owner', case when u.id is null then null else jsonb_build_object('id', u.id, 'name', u.name, 'email', u.email) end) j
      from support_requests s left join users u on u.id = s.user_id
     where v_st is null or s.status = v_st
     order by s.id desc limit v_lim offset v_off) r;
  return jsonb_build_object('total', v_total, 'requests', v_rows);
end $$;

create or replace function public.api_admin_set_support_status(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint := public._bid(p->>'id'); v_st text := coalesce(p->>'status', '');
begin
  perform public._need_admin();
  if v_st not in ('new', 'processing', 'done') then perform public._err('E_VALIDATION', 'Status must be new, processing or done.'); end if;
  update support_requests set status = v_st where id = v_id;
  if not found then perform public._nf(); end if;
  return jsonb_build_object('id', v_id, 'status', v_st);
end $$;

-- ---------- permissions ----------
revoke all on function public._is_admin() from public, anon, authenticated;
revoke all on function public._need_admin() from public, anon, authenticated;
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'api\_admin\_%' or p.proname = 'api_add_support_request')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ---------- how to use ----------
-- 1) Log in to the app once with your own email (or Google).
-- 2) select admin_set_role('you@gmail.com', 'admin');
-- 3) Log out and in again in the app: the user now has role = 'admin'.
-- 4) Check:  select name, email, role from users where role = 'admin';
--    (an owner who calls an api_admin_* function gets "This is only for the KirayaSaathi admin.")
