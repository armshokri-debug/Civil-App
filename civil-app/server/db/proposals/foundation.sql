-- CIVIL-only schema proposal. Fresh disposable PostgreSQL/Supabase target only.
-- Not a production migration. No Pure Function tables, data or credentials.
begin;
create schema civil_private;
revoke all on schema civil_private from public, anon, authenticated;
grant usage on schema civil_private to authenticated;

create table public.civil_profiles (
 id uuid primary key references auth.users(id),
 role text not null check (role in ('client','expert','admin')),
 display_name text not null check (char_length(display_name) between 1 and 120),
 enabled boolean not null default false,
 password_ready boolean not null default false
);
create table public.civil_expert_skills (
 expert_id uuid not null references public.civil_profiles(id),
 category text not null check(category in ('contract','repair','paint','brick','renovate','door','cabinet','electric','plumbing','tile','ac')),
 primary key(expert_id,category)
);
create table public.civil_cases (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.civil_profiles(id),
 expert_id uuid references public.civil_profiles(id),
 kind text not null check(kind in ('project','service')),
 category text not null check(category in ('contract','repair','paint','brick','renovate','door','cabinet','electric','plumbing','tile','ac')),
 title text not null check(char_length(title) between 1 and 90),
 description text not null check(char_length(description) between 8 and 1000),
 address text not null check(char_length(address) between 1 and 150),
 requested_date date,
 budget bigint check(budget between 0 and 1000000000000),
 quote bigint check(quote between 1 and 1000000000000),
 status text not null default 'requested' check(status in ('requested','offered','accepted','quoted','approved','working','submitted','done','cancelled')),
 revision integer not null default 0 check(revision>=0),
 rating smallint check(rating between 1 and 5),
 review_text text check(char_length(review_text)<=1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (status in ('requested','cancelled') or expert_id is not null)
);
create table public.civil_case_members (
 case_id uuid not null references public.civil_cases(id),
 expert_id uuid not null references public.civil_profiles(id),
 primary key(case_id,expert_id)
);
create table public.civil_case_events (
 case_id uuid not null references public.civil_cases(id),
 revision integer not null check(revision>=0),
 actor_id uuid not null references public.civil_profiles(id),
 actor_role text not null check(actor_role in ('client','expert','admin')),
 action text not null,
 note text not null default '' check(char_length(note)<=1000),
 created_at timestamptz not null default now(),
 primary key(case_id,revision)
);
create index civil_cases_client_idx on public.civil_cases(client_id);
create index civil_cases_expert_idx on public.civil_cases(expert_id);
create index civil_case_members_expert_idx on public.civil_case_members(expert_id,case_id);
-- Explicit access grants even on installations with permissive default ACLs.
revoke all on public.civil_profiles,public.civil_expert_skills,public.civil_cases,public.civil_case_members,public.civil_case_events from public,anon,authenticated;
grant select on public.civil_profiles,public.civil_expert_skills,public.civil_cases,public.civil_case_members,public.civil_case_events to authenticated;
alter table public.civil_profiles enable row level security;
alter table public.civil_expert_skills enable row level security;
alter table public.civil_cases enable row level security;
alter table public.civil_case_members enable row level security;
alter table public.civil_case_events enable row level security;

-- Private, narrowly scoped SECURITY DEFINER helpers avoid policy recursion.
-- No role or identity argument is accepted from the browser.
create function civil_private.can_read_case(p_case uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.civil_profiles p join public.civil_cases c on c.id=p_case
  where p.id=(select auth.uid()) and p.enabled and p.password_ready
   and (p.role='admin' or (p.role='client' and c.client_id=p.id)
     or (p.role='expert' and (c.expert_id=p.id or exists(
        select 1 from public.civil_case_members m where m.case_id=c.id and m.expert_id=p.id))))
 )
$$;
revoke all on function civil_private.can_read_case(uuid) from public,anon,authenticated;
grant execute on function civil_private.can_read_case(uuid) to authenticated;
create policy civil_own_profile on public.civil_profiles for select to authenticated using (id=(select auth.uid()));
create policy civil_own_skills on public.civil_expert_skills for select to authenticated using (expert_id=(select auth.uid()) and exists(select 1 from public.civil_profiles p where p.id=expert_id and p.enabled and p.password_ready and p.role='expert'));
create policy civil_read_case on public.civil_cases for select to authenticated using (civil_private.can_read_case(id));
create policy civil_read_members on public.civil_case_members for select to authenticated using (civil_private.can_read_case(case_id));
create policy civil_read_events on public.civil_case_events for select to authenticated using (civil_private.can_read_case(case_id));

-- Creation derives owner from verified request identity; no direct INSERT.
create function civil_private.create_case(p_kind text,p_category text,p_title text,p_description text,p_address text,p_date date,p_budget bigint,p_expert uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor public.civil_profiles%rowtype; v_id uuid;
begin
 select * into v_actor from public.civil_profiles where id=auth.uid() for share;
 if not found or v_actor.role<>'client' or not v_actor.enabled or not v_actor.password_ready then
  raise exception 'not authorized' using errcode='42501';
 end if;
 if p_expert is not null and not exists(
  select 1 from public.civil_profiles p join public.civil_expert_skills s on s.expert_id=p.id
  where p.id=p_expert and p.role='expert' and p.enabled and p.password_ready and s.category=p_category
 ) then raise exception 'invalid specialist' using errcode='22023'; end if;
 insert into public.civil_cases(client_id,expert_id,kind,category,title,description,address,requested_date,budget,status)
 values(v_actor.id,p_expert,p_kind,p_category,btrim(p_title),btrim(p_description),btrim(p_address),p_date,p_budget,
  case when p_expert is null then 'requested' else 'offered' end)
 returning id into v_id;
 insert into public.civil_case_events(case_id,revision,actor_id,actor_role,action) values(v_id,0,v_actor.id,v_actor.role,'create');
 return v_id;
end
$$;
revoke all on function civil_private.create_case(text,text,text,text,text,date,bigint,uuid) from public,anon,authenticated;
grant execute on function civil_private.create_case(text,text,text,text,text,date,bigint,uuid) to authenticated;

-- Every write is serialized by row lock and requires the expected revision.
-- Team members can read and message; only the assigned expert changes execution.
create function civil_private.case_action(p_case uuid,p_revision integer,p_action text,p_expert uuid,p_amount bigint,p_note text,p_rating smallint)
returns integer language plpgsql security definer set search_path = '' as $$
declare a public.civil_profiles%rowtype; c public.civil_cases%rowtype; n text; note text:=btrim(coalesce(p_note,'')); is_client boolean; is_expert boolean;
begin
 select * into a from public.civil_profiles where id=auth.uid() for share;
 if not found or not a.enabled or not a.password_ready then raise exception 'not authorized' using errcode='42501'; end if;
 select * into c from public.civil_cases where id=p_case for update;
 if not found or not civil_private.can_read_case(p_case) then raise exception 'not authorized' using errcode='42501'; end if;
 if p_revision is distinct from c.revision then raise exception 'stale revision' using errcode='40001'; end if;
 if char_length(note)>1000 then raise exception 'invalid note' using errcode='22023'; end if;
 is_client:=a.role='client' and a.id=c.client_id;
 is_expert:=a.role='expert' and a.id is not distinct from c.expert_id;
 n:=c.status;
 if p_action='assign' and a.role='admin' and c.status in ('requested','offered','accepted') then
  if p_expert is null or not exists(select 1 from public.civil_profiles p join public.civil_expert_skills s on s.expert_id=p.id where p.id=p_expert and p.role='expert' and p.enabled and p.password_ready and s.category=c.category) then raise exception 'invalid specialist' using errcode='22023'; end if;
  c.expert_id:=p_expert; c.quote:=null; n:='offered'; note:='';
  delete from public.civil_case_members where case_id=c.id;
 elsif p_action='accept' and is_expert and c.status='offered' then n:='accepted';
 elsif p_action='decline' and is_expert and c.status='offered' then n:='requested'; c.expert_id:=null; c.quote:=null; delete from public.civil_case_members where case_id=c.id;
 elsif p_action='quote' and is_expert and c.status='accepted' then
  if p_amount is null or p_amount not between 1 and 1000000000000 then raise exception 'invalid quote' using errcode='22023'; end if;
  c.quote:=p_amount; n:='quoted'; note:=p_amount::text;
 elsif p_action='approve' and is_client and c.status='quoted' then n:='approved';
 elsif p_action='revise' and is_client and c.status='quoted' then n:='accepted'; c.quote:=null;
 elsif p_action='start' and is_expert and c.status='approved' then n:='working';
 elsif p_action='report' and is_expert and c.status='working' then
  if note='' then raise exception 'note required' using errcode='22023'; end if;
 elsif p_action='submit' and is_expert and c.status='working' then
  if note='' then raise exception 'note required' using errcode='22023'; end if; n:='submitted';
 elsif p_action='confirm' and is_client and c.status='submitted' then n:='done';
 elsif p_action='rework' and is_client and c.status='submitted' then
  if note='' then raise exception 'note required' using errcode='22023'; end if; n:='working';
 elsif p_action='cancel' and is_client and c.status in ('requested','offered','accepted','quoted') then n:='cancelled';
 elsif p_action='review' and is_client and c.status='done' and c.rating is null then
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'invalid rating' using errcode='22023'; end if;
  c.rating:=p_rating; c.review_text:=note;
 elsif p_action='message' and c.status not in ('done','cancelled') then
  if note='' then raise exception 'note required' using errcode='22023'; end if;
 else raise exception 'not authorized for action' using errcode='42501';
 end if;
 update public.civil_cases set expert_id=c.expert_id,quote=c.quote,status=n,rating=c.rating,review_text=c.review_text,revision=c.revision+1,updated_at=now() where id=c.id;
 insert into public.civil_case_events(case_id,revision,actor_id,actor_role,action,note) values(c.id,c.revision+1,a.id,a.role,p_action,note);
 return c.revision+1;
end
$$;
revoke all on function civil_private.case_action(uuid,integer,text,uuid,bigint,text,smallint) from public,anon,authenticated;
grant execute on function civil_private.case_action(uuid,integer,text,uuid,bigint,text,smallint) to authenticated;

-- Exposed invoker wrappers; private schema must not be in PostgREST exposed schemas.
create function public.civil_case_create(p_kind text,p_category text,p_title text,p_description text,p_address text,p_date date default null,p_budget bigint default null,p_expert uuid default null)
returns uuid language sql security invoker set search_path='' as $$
 select civil_private.create_case(p_kind,p_category,p_title,p_description,p_address,p_date,p_budget,p_expert)
$$;
create function public.civil_case_action(p_case uuid,p_revision integer,p_action text,p_expert uuid default null,p_amount bigint default null,p_note text default '',p_rating smallint default null)
returns integer language sql security invoker set search_path='' as $$
 select civil_private.case_action(p_case,p_revision,p_action,p_expert,p_amount,p_note,p_rating)
$$;
revoke all on function public.civil_case_create(text,text,text,text,text,date,bigint,uuid),public.civil_case_action(uuid,integer,text,uuid,bigint,text,smallint) from public,anon,authenticated;
grant execute on function public.civil_case_create(text,text,text,text,text,date,bigint,uuid),public.civil_case_action(uuid,integer,text,uuid,bigint,text,smallint) to authenticated;
commit;

-- =====================================================================
-- Part 2: server-owned identity, invitations, messaging, Storage and
-- Realtime. Same disposable-target contract as Part 1: no Supabase
-- project, no Pure Function database and no real user data. Realtime and
-- Storage sections are guarded and activate only where the Supabase
-- storage/realtime objects actually exist (a real project or sandbox).
-- Compatible contracts: server/core/invite-delivery.js adapters and the
-- session-gate access loader (id, role, enabled, passwordReady, displayName).
-- =====================================================================
begin;

-- ------------------------------------------------------------------
-- 2.1 Case thread messages, separate from the append-only audit log
-- ------------------------------------------------------------------
create table public.civil_case_messages (
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.civil_cases(id),
 sender_id uuid not null references public.civil_profiles(id),
 body text not null check (char_length(body) between 1 and 1000),
 created_at timestamptz not null default now()
);
create index civil_case_messages_case_idx on public.civil_case_messages(case_id,created_at);
create table public.civil_direct_messages (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.civil_profiles(id),
 expert_id uuid not null references public.civil_profiles(id),
 sender_id uuid not null references public.civil_profiles(id),
 body text not null check (char_length(body) between 1 and 1000),
 created_at timestamptz not null default now(),
 check (sender_id in (client_id,expert_id))
);
create index civil_direct_messages_client_idx on public.civil_direct_messages(client_id,expert_id,created_at);
create index civil_direct_messages_expert_idx on public.civil_direct_messages(expert_id,client_id,created_at);
revoke all on public.civil_case_messages,public.civil_direct_messages from public,anon,authenticated;
grant select,insert on public.civil_case_messages,public.civil_direct_messages to authenticated;
alter table public.civil_case_messages enable row level security;
alter table public.civil_direct_messages enable row level security;

-- Narrow SECURITY DEFINER helpers; no role or identity argument from the browser.
create function civil_private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.civil_profiles
  where id=(select auth.uid()) and role='admin' and enabled and password_ready
 )
$$;
create function civil_private.can_post_case(p_case uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.civil_profiles p join public.civil_cases c on c.id=p_case
  where p.id=(select auth.uid()) and p.enabled and p.password_ready
   and c.status not in ('done','cancelled')
   and (p.role='admin'
     or (p.role='client' and c.client_id=p.id)
     or (p.role='expert' and (c.expert_id=p.id or exists(
        select 1 from public.civil_case_members m where m.case_id=c.id and m.expert_id=p.id))))
 )
$$;
create function civil_private.uuid_or_null(p_text text) returns uuid
language plpgsql immutable as $$
begin
 return p_text::uuid;
exception when invalid_text_representation then return null;
end
$$;
create function civil_private.can_direct() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.civil_profiles
  where id=(select auth.uid()) and enabled and password_ready
 )
$$;
revoke all on function civil_private.is_admin(),civil_private.can_post_case(uuid),civil_private.uuid_or_null(text),civil_private.can_direct() from public,anon,authenticated;
grant execute on function civil_private.is_admin(),civil_private.can_post_case(uuid),civil_private.uuid_or_null(text),civil_private.can_direct() to authenticated;

-- Messages are append-only for users: INSERT with RLS check, no UPDATE/DELETE.
create policy civil_read_case_message on public.civil_case_messages for select to authenticated
 using (civil_private.can_read_case(case_id));
create policy civil_post_case_message on public.civil_case_messages for insert to authenticated
 with check (sender_id=(select auth.uid()) and civil_private.can_post_case(case_id));
create policy civil_read_direct_message on public.civil_direct_messages for select to authenticated
 using (((select auth.uid()) in (client_id,expert_id) and civil_private.can_direct()) or civil_private.is_admin());
create policy civil_post_direct_message on public.civil_direct_messages for insert to authenticated
 with check (civil_private.can_direct() and sender_id=(select auth.uid()) and (select auth.uid()) in (client_id,expert_id));

-- ------------------------------------------------------------------
-- 2.2 Server-owned identity: provisioning, access contract, activation
-- ------------------------------------------------------------------
create function civil_private.civil_handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.civil_profiles(id,role,display_name,enabled,password_ready)
 values (new.id,'client',
  left(btrim(coalesce(new.raw_user_meta_data->>'display_name',new.raw_user_meta_data->>'name','کاربر سیویل')),120),
  false,false)
 on conflict (id) do nothing;
 return new;
end
$$;
revoke all on function civil_private.civil_handle_new_user() from public,anon,authenticated;
create trigger civil_on_auth_user_created after insert on auth.users
 for each row execute function civil_private.civil_handle_new_user();

-- Access loader contract for src/lib/auth/session-gate.js. Returns only the
-- caller's own server-owned profile; the browser cannot query other rows.
create function public.civil_access()
returns table("id" uuid,"role" text,"enabled" boolean,"passwordReady" boolean,"displayName" text)
language sql stable security definer set search_path = '' as $$
 select p.id,p.role,p.enabled,p.password_ready,p.display_name
 from public.civil_profiles p
 where p.id=(select auth.uid())
$$;

-- Activation requires a completed Supabase Auth signup (a real password).
-- Role elevation only through an admin invitation whose token the caller holds.
create function public.civil_activate(p_token uuid default null,p_name text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_email text; v_pw text; v_name text; v_me record; v_inv record; v_role text;
begin
 select email,encrypted_password into v_email,v_pw from auth.users where id=(select auth.uid());
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if v_pw is null or v_pw='' then raise exception 'password not set' using errcode='55000'; end if;
 select * into v_me from public.civil_profiles where id=(select auth.uid());
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if v_me.password_ready then raise exception 'already activated' using errcode='55000'; end if;
 v_name:=left(btrim(coalesce(p_name,'')),120);
 select * into v_inv from civil_private.civil_invitations
  where lower(email)=lower(v_email) and state='pending'
  order by created_at desc limit 1 for update;
 if found then
  if p_token is null or p_token is distinct from v_inv.token then
   raise exception 'invitation token required' using errcode='42501';
  end if;
  update public.civil_profiles set role=v_inv.role where id=(select auth.uid());
  update civil_private.civil_invitations set state='accepted',updated_at=now() where id=v_inv.id;
 end if;
 update public.civil_profiles
  set password_ready=true,
      enabled = enabled or role='client',
      display_name = case when v_name<>'' then v_name else display_name end
  where id=(select auth.uid())
  returning role into v_role;
 return v_role;
end
$$;

-- Administrator profile control; an admin can never lock themselves out.
create function public.civil_admin_profile(p_user uuid,p_role text default null,p_enabled boolean default null,p_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_target public.civil_profiles%rowtype; v_admins integer;
begin
 if not civil_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
 if p_user is null then raise exception 'invalid user' using errcode='22023'; end if;
 if p_user=(select auth.uid()) then raise exception 'cannot modify own account' using errcode='55000'; end if;
 if p_role is not null and p_role not in ('client','expert','admin') then raise exception 'invalid role' using errcode='22023'; end if;
 select * into v_target from public.civil_profiles where id=p_user;
 if not found then raise exception 'unknown profile' using errcode='22023'; end if;
 if v_target.role='admin' and (p_role is distinct from 'admin' or p_enabled=false) then
  select count(*) into v_admins from public.civil_profiles where role='admin' and enabled;
  if v_admins<=1 then raise exception 'last administrator' using errcode='55000'; end if;
 end if;
 update public.civil_profiles set
  role=coalesce(p_role,role),
  enabled=coalesce(p_enabled,enabled),
  display_name=case when btrim(coalesce(p_name,''))<>'' then left(btrim(p_name),120) else display_name end
 where id=p_user;
end
$$;

-- ------------------------------------------------------------------
-- 2.3 Durable invitation reservations and deduplication contracts.
-- Token, email and attempts live only in the private, non-exposed schema.
-- The idempotency key is built by server/core/invite-delivery.js as
-- 'civil.invite.'+operation_id; operation_id matches its required charset.
-- ------------------------------------------------------------------
create table civil_private.civil_invitations (
 id uuid primary key default gen_random_uuid(),
 email text not null check (char_length(email)<=254 and email=lower(email)
  and email ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$'),
 role text not null check (role in ('client','expert')),
 display_name text check (char_length(display_name)<=120),
 token uuid not null default gen_random_uuid(),
 state text not null default 'pending' check (state in ('pending','accepted','cancelled')),
 invited_by uuid not null references public.civil_profiles(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index civil_invitations_open_email_idx on civil_private.civil_invitations(email) where state='pending';
create table civil_private.civil_invite_attempts (
 operation_id text primary key default gen_random_uuid()::text
  check (operation_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 intent_id uuid not null references civil_private.civil_invitations(id),
 outcome text not null default 'pending' check (outcome in ('pending','accepted','unknown','rejected')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index civil_invite_attempts_open_idx on civil_private.civil_invite_attempts(intent_id) where outcome='pending';
revoke all on civil_private.civil_invitations,civil_private.civil_invite_attempts from public,anon,authenticated;

create function public.civil_invite_create(p_email text,p_role text,p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_email text:=lower(btrim(coalesce(p_email,''))); v_id uuid;
begin
 if not civil_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
 if v_email !~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' or char_length(v_email)>254 then
  raise exception 'invalid email' using errcode='22023';
 end if;
 if p_role not in ('client','expert') then raise exception 'invalid role' using errcode='22023'; end if;
 if exists(select 1 from auth.users where lower(email)=v_email) then
  raise exception 'account exists' using errcode='23505';
 end if;
 insert into civil_private.civil_invitations(email,role,display_name,invited_by)
 values(v_email,p_role,left(btrim(coalesce(p_name,'')),120),auth.uid())
 returning id into v_id;
 return v_id;
end
$$;

-- resolveAuthorizedIntent adapter for server/core/invite-delivery.js.
create function public.civil_invite_resolve(p_intent uuid)
returns table("id" uuid,"actorId" uuid,"state" text,"email" text,"token" text,"name" text)
language sql stable security definer set search_path = '' as $$
 select i.id,(select auth.uid()),i.state,i.email,i.token::text,i.display_name
 from civil_private.civil_invitations i
 where i.id=p_intent and civil_private.is_admin()
$$;

-- Durable reservation: the same pending intent always yields the same
-- operation id, so provider retries share one Idempotency-Key. Concurrent
-- reservations are serialized by the intent row lock. A resolved
-- ('accepted') delivery is never re-sent; an ambiguous ('unknown') one must
-- be resolved first; only an explicit 'rejected' classification permits a
-- new attempt with a fresh operation id.
create function public.civil_invite_reserve(p_intent uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_inv civil_private.civil_invitations%rowtype; v_op text; v_outcome text;
begin
 if not civil_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_inv from civil_private.civil_invitations where id=p_intent for update;
 if not found or v_inv.state<>'pending' then raise exception 'invitation not pending' using errcode='55000'; end if;
 select outcome into v_outcome from civil_private.civil_invite_attempts
  where intent_id=p_intent
  order by created_at desc limit 1;
 if v_outcome='pending' then
  select operation_id into v_op from civil_private.civil_invite_attempts
   where intent_id=p_intent and outcome='pending';
  return v_op;
 end if;
 if v_outcome in ('unknown','accepted') then
  raise exception 'delivery not retryable' using errcode='55000';
 end if;
 insert into civil_private.civil_invite_attempts(intent_id) values (p_intent);
 select operation_id into v_op from civil_private.civil_invite_attempts
  where intent_id=p_intent and outcome='pending';
 return v_op;
end
$$;

-- recordOutcome adapter: pending accepts any classification; an ambiguous
-- ('unknown') delivery may be resolved once; terminal outcomes are immutable.
create function public.civil_invite_record(p_operation text,p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_op text:=btrim(coalesce(p_operation,''));
begin
 if not civil_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
 if p_outcome not in ('accepted','unknown','rejected') then raise exception 'invalid outcome' using errcode='22023'; end if;
 update civil_private.civil_invite_attempts
  set outcome=p_outcome,updated_at=now()
  where operation_id=v_op
    and (outcome='pending' or (outcome='unknown' and p_outcome in ('accepted','rejected')));
 if not found then
  if exists(select 1 from civil_private.civil_invite_attempts where operation_id=v_op) then
   raise exception 'outcome already final' using errcode='55000';
  end if;
  raise exception 'unknown operation' using errcode='22023';
 end if;
end
$$;

create function public.civil_invite_list()
returns table("id" uuid,"email" text,"role" text,"name" text,"state" text,"createdAt" timestamptz)
language sql stable security definer set search_path = '' as $$
 select id,email,role,display_name,state,created_at
 from civil_private.civil_invitations
 where civil_private.is_admin()
$$;

create function public.civil_invite_cancel(p_intent uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not civil_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
 update civil_private.civil_invitations
  set state='cancelled',updated_at=now()
  where id=p_intent and state='pending';
 if not found then
  if exists(select 1 from civil_private.civil_invitations where id=p_intent) then
   raise exception 'invitation not pending' using errcode='55000';
  end if;
  raise exception 'unknown invitation' using errcode='22023';
 end if;
end
$$;

revoke all on function public.civil_access(),public.civil_activate(uuid,text),public.civil_admin_profile(uuid,text,boolean,text),public.civil_invite_create(text,text,text),public.civil_invite_resolve(uuid),public.civil_invite_reserve(uuid),public.civil_invite_record(text,text),public.civil_invite_list(),public.civil_invite_cancel(uuid) from public,anon,authenticated;
grant execute on function public.civil_access(),public.civil_activate(uuid,text),public.civil_admin_profile(uuid,text,boolean,text),public.civil_invite_create(text,text,text),public.civil_invite_resolve(uuid),public.civil_invite_reserve(uuid),public.civil_invite_record(text,text),public.civil_invite_list(),public.civil_invite_cancel(uuid) to authenticated;

-- ------------------------------------------------------------------
-- 2.4 Realtime synchronization and private Storage (guarded).
-- ------------------------------------------------------------------
do $civil_realtime$ begin
 if exists (select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='civil_cases') then
   execute 'alter publication supabase_realtime add table public.civil_cases';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='civil_case_messages') then
   execute 'alter publication supabase_realtime add table public.civil_case_messages';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='civil_direct_messages') then
   execute 'alter publication supabase_realtime add table public.civil_direct_messages';
  end if;
 end if;
end
$civil_realtime$;

do $civil_storage$ begin
 if to_regclass('storage.objects') is not null then
  insert into storage.buckets (id,name,"public",file_size_limit,allowed_mime_types)
  values ('civil-media','civil-media',false,5242880,array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set "public"=false,file_size_limit=5242880,
   allowed_mime_types=array['image/jpeg','image/png','image/webp'];
  -- Path contract: case/<case-uuid>/<file> and avatar/<profile-uuid>/<file>.
  execute 'create policy civil_media_select on storage.objects for select to authenticated using (bucket_id=''civil-media'' and (civil_private.is_admin() or (name like ''avatar/%'' and split_part(name,''/'',2)=(select auth.uid())::text) or (name like ''case/%'' and civil_private.can_read_case(civil_private.uuid_or_null(split_part(name,''/'',2))))))';
  execute 'create policy civil_media_insert on storage.objects for insert to authenticated with check (bucket_id=''civil-media'' and (civil_private.is_admin() or (name like ''avatar/%'' and split_part(name,''/'',2)=(select auth.uid())::text) or (name like ''case/%'' and civil_private.can_post_case(civil_private.uuid_or_null(split_part(name,''/'',2))))))';
 end if;
end
$civil_storage$;

commit;
