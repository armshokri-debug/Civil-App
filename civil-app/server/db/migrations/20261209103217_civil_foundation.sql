-- CIVIL-only versioned baseline migration, derived from the reviewed schema proposal.
-- Fresh dedicated CIVIL target only; no Pure Function tables, data or credentials.
--
-- Part 1 is the pre-existing case lifecycle foundation (contract unchanged).
-- Part 2 is the additive server-owned identity, invitation, messaging,
-- Storage and Realtime surface.
--
-- Security boundary for Part 2:
--   * Every public function is SECURITY INVOKER. Only civil_private functions
--     are SECURITY DEFINER, always with an empty search_path.
--   * Invitation token reads, attempt reservation and outcome recording are
--     executable only by the NOLOGIN role civil_delivery (a server context;
--     service_role is a member on Supabase). No browser role holds EXECUTE.
--   * authenticated has no UPDATE or DELETE grant on any business table.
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

-- Explicitly deny schema creation to browser roles. Object creation stays
-- with the migration role.
revoke create on schema public from public,anon,authenticated;

-- ------------------------------------------------------------------
-- 2.1 Server-only delivery role. Invitation token handling runs with this
-- NOLOGIN role; on Supabase service_role is a member so a server process
-- holding the service key can call the delivery wrappers. Browsers hold
-- neither the role nor the service key.
-- ------------------------------------------------------------------
do $civil_delivery_role$ begin
 if not exists (select 1 from pg_roles where rolname='civil_delivery') then
  execute 'create role civil_delivery nologin';
 end if;
end $civil_delivery_role$;
do $civil_delivery_member$ begin
 if exists (select 1 from pg_roles where rolname='service_role') then
  execute 'grant civil_delivery to service_role';
 end if;
end $civil_delivery_member$;
grant usage on schema civil_private to civil_delivery;

-- ------------------------------------------------------------------
-- 2.2 Private invitation intents and delivery attempts. Token, email and
-- attempts never live in an exposed schema.
-- ------------------------------------------------------------------
create table civil_private.civil_invitations (
 id uuid primary key default gen_random_uuid(),
 email text not null check (char_length(email)<=254 and email=lower(email)
  and email ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$'),
 role text not null check (role in ('client','expert')),
 display_name text check (char_length(display_name)<=120),
 token uuid not null default gen_random_uuid(),
 state text not null default 'pending' check (state in ('pending','accepted','expired','cancelled')),
 invited_by uuid not null references public.civil_profiles(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '14 days',
 accepted_at timestamptz,
 accepted_by uuid references public.civil_profiles(id),
 updated_at timestamptz not null default now()
);
create unique index civil_invitations_open_email_idx on civil_private.civil_invitations(email) where state='pending';
create index civil_invitations_created_idx on civil_private.civil_invitations(created_at desc);
create table civil_private.civil_invite_attempts (
 operation_id text primary key default gen_random_uuid()::text
  check (operation_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 intent_id uuid not null references civil_private.civil_invitations(id),
 payload_hash text not null check (payload_hash ~ '^[a-f0-9]{32}$'),
 outcome text not null default 'pending' check (outcome in ('pending','accepted','unknown','rejected')),
 reserved_by uuid not null references public.civil_profiles(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index civil_invite_attempts_open_idx on civil_private.civil_invite_attempts(intent_id) where outcome='pending';
create index civil_invite_attempts_intent_idx on civil_private.civil_invite_attempts(intent_id,created_at desc);
revoke all on civil_private.civil_invitations,civil_private.civil_invite_attempts from public,anon,authenticated,civil_delivery;

-- ------------------------------------------------------------------
-- 2.3 Case thread messages, separate from the append-only audit log, and
-- direct conversations.
-- ------------------------------------------------------------------
create table public.civil_case_messages (
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.civil_cases(id),
 sender_id uuid not null references public.civil_profiles(id),
 body text not null check (char_length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default now()
);
create index civil_case_messages_case_idx on public.civil_case_messages(case_id,created_at);
create table public.civil_direct_messages (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.civil_profiles(id),
 expert_id uuid not null references public.civil_profiles(id),
 sender_id uuid not null references public.civil_profiles(id),
 body text not null check (char_length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default now(),
 check (sender_id in (client_id,expert_id))
);
create index civil_direct_messages_client_idx on public.civil_direct_messages(client_id,expert_id,created_at);
create index civil_direct_messages_expert_idx on public.civil_direct_messages(expert_id,client_id,created_at);
revoke all on public.civil_case_messages,public.civil_direct_messages from public,anon,authenticated;
grant select,insert on public.civil_case_messages,public.civil_direct_messages to authenticated;
alter table public.civil_case_messages enable row level security;
alter table public.civil_direct_messages enable row level security;

-- ------------------------------------------------------------------
-- 2.4 Narrow SECURITY DEFINER helpers; no role or identity argument is
-- accepted from the browser. Explicit EXECUTE grants are issued in 2.10.
-- ------------------------------------------------------------------
create function civil_private.is_admin_actor(p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select p_actor is not null and exists (
  select 1 from public.civil_profiles p
  where p.id=p_actor and p.role='admin' and p.enabled and p.password_ready
 )
$$;
create function civil_private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
 select civil_private.is_admin_actor((select auth.uid()))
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
create function civil_private.can_direct() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.civil_profiles
  where id=(select auth.uid()) and enabled and password_ready
 )
$$;
-- Direct conversations follow the existing demo contract exactly: the client
-- starts the thread, the expert may only reply once the client wrote, the
-- administrator is read-only and both profiles must be active.
create function civil_private.direct_post_allowed(p_client uuid,p_expert uuid,p_sender uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select p_sender is not null and p_sender=(select auth.uid())
  and exists (select 1 from public.civil_profiles c
   where c.id=p_client and c.role='client' and c.enabled and c.password_ready)
  and exists (select 1 from public.civil_profiles e
   where e.id=p_expert and e.role='expert' and e.enabled and e.password_ready)
  and (
   p_sender=p_client
   or (p_sender=p_expert and exists (
    select 1 from public.civil_direct_messages m
    where m.client_id=p_client and m.expert_id=p_expert and m.sender_id=p_client))
  )
$$;
-- Strict single-segment media paths. Returns the owning uuid or null, so a
-- traversal or multi-segment name can never authorize.
create function civil_private.media_path_owner(p_name text,p_kind text) returns uuid
language sql immutable set search_path = '' as $$
 select case
  when p_kind='avatar' and p_name ~* '^avatar/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$'
   then split_part(p_name,'/',2)::uuid
  when p_kind='case' and p_name ~* '^case/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$'
   then split_part(p_name,'/',2)::uuid
  else null end
$$;

-- ------------------------------------------------------------------
-- 2.5 Message guards. They force server timestamps, reject forged senders
-- and serialize message writes against case closure (FOR SHARE conflicts
-- with the FOR UPDATE taken by case_action).
-- ------------------------------------------------------------------
create function civil_private.civil_guard_case_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
 new.body:=btrim(new.body);
 new.created_at:=now();
 if new.sender_id is distinct from (select auth.uid()) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 select c.status into v_status from public.civil_cases c where c.id=new.case_id for share;
 if not found then raise exception 'unknown case' using errcode='22023'; end if;
 if v_status in ('done','cancelled') then
  raise exception 'case closed' using errcode='42501';
 end if;
 return new;
end
$$;
create function civil_private.civil_guard_direct_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 new.body:=btrim(new.body);
 new.created_at:=now();
 if new.sender_id is distinct from (select auth.uid()) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 if new.client_id=new.expert_id then
  raise exception 'invalid thread' using errcode='22023';
 end if;
 if not civil_private.direct_post_allowed(new.client_id,new.expert_id,new.sender_id) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 return new;
end
$$;
create trigger civil_case_message_guard before insert on public.civil_case_messages
 for each row execute function civil_private.civil_guard_case_message();
create trigger civil_direct_message_guard before insert on public.civil_direct_messages
 for each row execute function civil_private.civil_guard_direct_message();

-- Messages are append-only for users: INSERT with RLS check, no UPDATE/DELETE.
create policy civil_read_case_message on public.civil_case_messages for select to authenticated
 using (civil_private.can_read_case(case_id));
create policy civil_post_case_message on public.civil_case_messages for insert to authenticated
 with check (sender_id=(select auth.uid()) and civil_private.can_post_case(case_id));
create policy civil_read_direct_message on public.civil_direct_messages for select to authenticated
 using (civil_private.is_admin() or ((select auth.uid()) in (client_id,expert_id) and civil_private.can_direct()));
create policy civil_post_direct_message on public.civil_direct_messages for insert to authenticated
 with check (civil_private.direct_post_allowed(client_id,expert_id,sender_id));

-- ------------------------------------------------------------------
-- 2.6 Server-owned identity: provisioning, access contract, activation.
-- ------------------------------------------------------------------
create function civil_private.civil_handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
 -- Metadata may only supply a display name. Any role-like metadata is
 -- ignored: authorization lives in civil_profiles, never in JWT metadata.
 v_name:=btrim(coalesce(new.raw_user_meta_data->>'display_name',new.raw_user_meta_data->>'name',''));
 if v_name='' then
  v_name:=coalesce(nullif(split_part(coalesce(new.email,''),'@',1),''),'کاربر سیویل');
 end if;
 insert into public.civil_profiles(id,role,display_name,enabled,password_ready)
 values (new.id,'client',left(v_name,120),false,false)
 on conflict (id) do nothing;
 return new;
end
$$;
create trigger civil_on_auth_user_created after insert on auth.users
 for each row execute function civil_private.civil_handle_new_user();

-- Access loader contract for src/lib/auth/session-gate.js. Invoker function:
-- the own-profile RLS policy is the only rows visible to the caller. The
-- additive approvalState distinguishes pending activation from an expert
-- awaiting administrator approval and from a disabled account.
create function public.civil_access()
returns table("id" uuid,"role" text,"enabled" boolean,"passwordReady" boolean,"displayName" text,"approvalState" text)
language sql stable security invoker set search_path = '' as $$
 select p.id,p.role,p.enabled,p.password_ready,p.display_name,
  case when not p.password_ready then 'pending_activation'
       when p.role='expert' and not p.enabled then 'awaiting_approval'
       when not p.enabled then 'disabled'
       else 'active' end
 from public.civil_profiles p
 where p.id=(select auth.uid())
$$;

-- Activation requires: verified email ownership (email_confirmed_at set by
-- the Auth provider), a real completed password signup, and - for any role
-- other than self-registered client - an unexpired single-use invitation
-- token bound to the caller's verified address. The application UUID token
-- is never compared with a Supabase OTP/confirmation hash.
create function civil_private.activate(p_actor uuid,p_token uuid,p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
 v_email text; v_pw text; v_confirmed timestamptz;
 v_me public.civil_profiles%rowtype;
 v_inv civil_private.civil_invitations%rowtype;
 v_role text; v_name text;
begin
 if p_actor is null then raise exception 'not authorized' using errcode='42501'; end if;
 -- Browser-callable definer functions refuse any actor other than the JWT
 -- subject, so the private schema cannot be used to impersonate a caller.
 if p_actor is distinct from (select auth.uid()) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtext('civil.activate:'||p_actor::text));
 select u.email,u.encrypted_password,u.email_confirmed_at into v_email,v_pw,v_confirmed
  from auth.users u where u.id=p_actor;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if v_pw is null or v_pw='' then raise exception 'password not set' using errcode='55000'; end if;
 if v_confirmed is null then raise exception 'email not verified' using errcode='42501'; end if;

 select * into v_me from public.civil_profiles where id=p_actor for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if v_me.password_ready then raise exception 'already activated' using errcode='55000'; end if;

 -- Stale invitations can never elevate. They are expired before matching.
 update civil_private.civil_invitations i set state='expired',updated_at=now()
  where lower(i.email)=lower(v_email) and i.state='pending' and i.expires_at<=now();

 select * into v_inv from civil_private.civil_invitations i
  where lower(i.email)=lower(v_email) and i.state='pending'
  order by i.created_at desc limit 1 for update;

 if found then
  if p_token is null then raise exception 'invitation token required' using errcode='42501'; end if;
  if p_token is distinct from v_inv.token then raise exception 'invalid invitation token' using errcode='42501'; end if;
  if v_inv.expires_at<=now() then raise exception 'invitation expired' using errcode='55000'; end if;
  v_role:=v_inv.role;
  update civil_private.civil_invitations
   set state='accepted',accepted_at=now(),accepted_by=p_actor,updated_at=now()
   where id=v_inv.id and state='pending';
  if not found then raise exception 'invitation already used' using errcode='55000'; end if;
 else
  if p_token is not null then
   -- A token that belongs to this verified address but is no longer pending
   -- (expired or cancelled) is a state failure, not an unknown intent.
   if exists (select 1 from civil_private.civil_invitations i
     where lower(i.email)=lower(v_email) and i.token=p_token) then
    raise exception 'invitation expired or cancelled' using errcode='55000';
   end if;
   raise exception 'unknown invitation' using errcode='22023';
  end if;
  v_role:='client';
 end if;

 v_name:=left(btrim(coalesce(p_name,'')),120);
 update public.civil_profiles
  set role=v_role,
      password_ready=true,
      enabled=(v_role='client'),
      display_name=case when v_name<>'' then v_name else display_name end
  where id=p_actor
  returning role into v_role;
 return v_role;
end
$$;

-- Administrator profile control. The advisory lock serializes every admin
-- lifecycle decision, the target row is locked, self-modification is refused
-- and the last active administrator can never be demoted or disabled.
create function civil_private.admin_profile(p_actor uuid,p_user uuid,p_role text,p_enabled boolean,p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_target public.civil_profiles%rowtype; v_admins integer;
begin
 -- The advisory lock comes first: authorization is re-evaluated inside the
 -- serialized section so a concurrent demotion cannot authorize a stale call.
 perform pg_advisory_xact_lock(hashtext('civil.admin.lifecycle'));
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 if p_user is null then raise exception 'invalid user' using errcode='22023'; end if;
 if p_user=p_actor then raise exception 'cannot modify own account' using errcode='55000'; end if;
 if p_role is not null and p_role not in ('client','expert','admin') then raise exception 'invalid role' using errcode='22023'; end if;
 select * into v_target from public.civil_profiles where id=p_user for update;
 if not found then raise exception 'unknown profile' using errcode='22023'; end if;
 if p_role is not null and p_role is distinct from v_target.role and not v_target.password_ready then
  raise exception 'account not activated' using errcode='55000';
 end if;
 if p_enabled=true and not v_target.password_ready then
  raise exception 'account not activated' using errcode='55000';
 end if;
 if v_target.role='admin' and ((p_role is not null and p_role<>'admin') or p_enabled is false) then
  select count(*) into v_admins from public.civil_profiles
   where role='admin' and enabled and password_ready;
  if v_admins<=1 and v_target.enabled and v_target.password_ready then
   raise exception 'last administrator' using errcode='55000';
  end if;
 end if;
 update public.civil_profiles set
  role=coalesce(p_role,role),
  enabled=coalesce(p_enabled,enabled),
  display_name=case when btrim(coalesce(p_name,''))<>'' then left(btrim(p_name),120) else display_name end
 where id=p_user;
end
$$;

create function civil_private.admin_users(p_actor uuid)
returns table("id" uuid,"email" text,"role" text,"enabled" boolean,"passwordReady" boolean,"displayName" text,"approvalState" text)
language plpgsql stable security definer set search_path = '' as $$
begin
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 return query
  -- Supabase Auth uses varchar(255), whereas this RPC promises text.
  -- PL/pgSQL RETURN QUERY requires the declared result types exactly.
  select p.id,u.email::text,p.role,p.enabled,p.password_ready,p.display_name,
   case when not p.password_ready then 'pending_activation'
        when p.role='expert' and not p.enabled then 'awaiting_approval'
        when not p.enabled then 'disabled'
        else 'active' end
  from public.civil_profiles p left join auth.users u on u.id=p.id
  order by p.display_name,p.id;
end
$$;

-- Administrator skill sets are editable only for activated specialist accounts.
-- Use the same lifecycle lock as admin_profile; replace atomically with a
-- compare-and-swap expected set. Existing case assignments are not rewritten.
create function civil_private.admin_expert_skills(p_actor uuid)
returns table("id" uuid,"skills" text[])
language plpgsql stable security definer set search_path='' as $civil_skills$
begin
 if p_actor is distinct from (select auth.uid()) or not civil_private.is_admin_actor(p_actor) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 return query select p.id,coalesce(array_agg(s.category order by s.category) filter(where s.category is not null),array[]::text[])
 from public.civil_profiles p left join public.civil_expert_skills s on s.expert_id=p.id
 where p.role='expert' and p.password_ready
 group by p.id order by p.id;
end
$civil_skills$;
create function civil_private.set_expert_skills(p_actor uuid,p_expert uuid,p_expected text[],p_skills text[])
returns text[] language plpgsql security definer set search_path='' as $civil_skills$
declare v_target public.civil_profiles%rowtype; v_current text[]; v_next text[];
begin
 perform pg_advisory_xact_lock(hashtext('civil.admin.lifecycle'));
 if p_actor is distinct from (select auth.uid()) or not civil_private.is_admin_actor(p_actor) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 select * into v_target from public.civil_profiles where id=p_expert for update;
 if not found or v_target.role<>'expert' or not v_target.password_ready then
  raise exception 'invalid specialist' using errcode='22023';
 end if;
 if p_expected is null or p_skills is null or cardinality(p_expected)>11 or cardinality(p_skills)>11
  or coalesce(array_ndims(p_expected),1)<>1 or coalesce(array_ndims(p_skills),1)<>1
  or exists(select 1 from unnest(p_expected||p_skills) as x(category) where category is null or category not in ('contract','repair','paint','brick','renovate','door','cabinet','electric','plumbing','tile','ac'))
  or cardinality(p_expected)<>(select count(distinct category) from unnest(p_expected) as x(category))
  or cardinality(p_skills)<>(select count(distinct category) from unnest(p_skills) as x(category)) then
  raise exception 'invalid skill set' using errcode='22023';
 end if;
 select coalesce(array_agg(s.category order by s.category),array[]::text[]) into v_current
 from public.civil_expert_skills s where s.expert_id=p_expert;
 if v_current is distinct from array(select category from unnest(p_expected) as x(category) order by category) then
  raise exception 'stale skills' using errcode='40001';
 end if;
 v_next:=array(select category from unnest(p_skills) as x(category) order by category);
 delete from public.civil_expert_skills where expert_id=p_expert and not(category=any(v_next));
 insert into public.civil_expert_skills(expert_id,category)
 select p_expert,category from unnest(v_next) as x(category) on conflict do nothing;
 return v_next;
end
$civil_skills$;

-- Minimal specialist directory for active users: no email, no disabled or
-- unverified accounts. Needed because case creation accepts a chosen expert.
create function civil_private.expert_directory(p_actor uuid)
returns table("id" uuid,"displayName" text,"skills" text[])
language plpgsql stable security definer set search_path = '' as $$
begin
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not exists (select 1 from public.civil_profiles p
   where p.id=p_actor and p.enabled and p.password_ready) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 return query
  select e.id,e.display_name,array_agg(s.category order by s.category)
  from public.civil_profiles e join public.civil_expert_skills s on s.expert_id=e.id
  where e.role='expert' and e.enabled and e.password_ready
  group by e.id,e.display_name
  order by e.display_name,e.id;
end
$$;

-- ------------------------------------------------------------------
-- 2.7 Invitation lifecycle. Every function receives the verified actor and
-- re-checks administrator authorization inside the definer boundary.
-- ------------------------------------------------------------------
create function civil_private.invite_create(p_actor uuid,p_email text,p_role text,p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_email text:=lower(btrim(coalesce(p_email,''))); v_id uuid;
begin
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 if v_email !~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' or char_length(v_email)>254 then
  raise exception 'invalid email' using errcode='22023';
 end if;
 if p_role not in ('client','expert') then raise exception 'invalid role' using errcode='22023'; end if;
 update civil_private.civil_invitations set state='expired',updated_at=now()
  where state='pending' and expires_at<=now();
 if exists(select 1 from auth.users u where lower(u.email)=v_email) then
  raise exception 'account exists' using errcode='23505';
 end if;
 begin
  insert into civil_private.civil_invitations(email,role,display_name,invited_by)
  values(v_email,p_role,nullif(left(btrim(coalesce(p_name,'')),120),''),p_actor)
  returning id into v_id;
 exception when unique_violation then
  raise exception 'pending invitation exists' using errcode='23505';
 end;
 return v_id;
end
$$;

create function civil_private.invite_list(p_actor uuid)
returns table("id" uuid,"email" text,"role" text,"name" text,"state" text,"createdAt" timestamptz,"expiresAt" timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 return query
  select i.id,i.email,i.role,i.display_name,i.state,i.created_at,i.expires_at
  from civil_private.civil_invitations i
  order by i.created_at desc,i.id;
end
$$;

create function civil_private.invite_cancel(p_actor uuid,p_intent uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if p_actor is distinct from (select auth.uid()) then raise exception 'not authorized' using errcode='42501'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 update civil_private.civil_invitations set state='expired',updated_at=now()
  where id=p_intent and state='pending' and expires_at<=now();
 update civil_private.civil_invitations set state='cancelled',updated_at=now()
  where id=p_intent and state='pending';
 if not found then
  if exists(select 1 from civil_private.civil_invitations i where i.id=p_intent) then
   raise exception 'invitation not pending' using errcode='55000';
  end if;
  raise exception 'unknown invitation' using errcode='22023';
 end if;
end
$$;

-- resolveAuthorizedIntent adapter. Expired intents are expired on read so
-- the delivery core never sends an expired token. This is the only surface
-- that returns the token and it is executable only by civil_delivery.
create function civil_private.invite_resolve(p_actor uuid,p_intent uuid)
returns table("id" uuid,"actorId" uuid,"state" text,"email" text,"token" text,"name" text)
language plpgsql security definer set search_path = '' as $$
begin
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 update civil_private.civil_invitations i set state='expired',updated_at=now()
  where i.id=p_intent and i.state='pending' and i.expires_at<=now();
 return query
  select i.id,p_actor,i.state,i.email,i.token::text,i.display_name
  from civil_private.civil_invitations i where i.id=p_intent;
end
$$;

-- Durable reservation. The intent row lock serializes concurrent requests;
-- the same pending intent yields the same operation id, and the stored
-- payload hash binds that operation to the exact email/role/name/token/
-- expiry. An expired, cancelled or accepted intent is never reserved.
create function civil_private.invite_reserve(p_actor uuid,p_intent uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
 v_inv civil_private.civil_invitations%rowtype;
 v_hash text; v_op text; v_outcome text; v_old_hash text;
begin
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_inv from civil_private.civil_invitations i where i.id=p_intent for update;
 if not found then raise exception 'unknown invitation' using errcode='22023'; end if;
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 if v_inv.state='pending' and v_inv.expires_at<=now() then
  update civil_private.civil_invitations set state='expired',updated_at=now() where id=v_inv.id;
  v_inv.state:='expired';
 end if;
 if v_inv.state<>'pending' then raise exception 'invitation not pending' using errcode='55000'; end if;

 v_hash:=md5(v_inv.id::text||'|'||v_inv.email||'|'||v_inv.role||'|'
  ||coalesce(v_inv.display_name,'')||'|'||v_inv.token::text||'|'||extract(epoch from v_inv.expires_at)::text);

 select a.operation_id,a.outcome,a.payload_hash into v_op,v_outcome,v_old_hash
  from civil_private.civil_invite_attempts a
  where a.intent_id=p_intent order by a.created_at desc limit 1;

 if v_op is not null and v_outcome='pending' then
  if v_old_hash is distinct from v_hash then
   raise exception 'invitation changed after reservation' using errcode='55000';
  end if;
  return v_op;
 end if;
 if v_outcome in ('unknown','accepted') then
  raise exception 'delivery not retryable' using errcode='55000';
 end if;
 insert into civil_private.civil_invite_attempts(intent_id,payload_hash,reserved_by)
 values(p_intent,v_hash,p_actor)
 returning operation_id into v_op;
 return v_op;
end
$$;

-- recordOutcome adapter: pending accepts any classification, an ambiguous
-- ('unknown') delivery may be resolved once, terminal outcomes are immutable.
create function civil_private.invite_record(p_actor uuid,p_operation text,p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_op text:=btrim(coalesce(p_operation,''));
begin
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 if p_outcome not in ('accepted','unknown','rejected') then raise exception 'invalid outcome' using errcode='22023'; end if;
 update civil_private.civil_invite_attempts a
  set outcome=p_outcome,updated_at=now()
  where a.operation_id=v_op
    and (a.outcome='pending' or (a.outcome='unknown' and p_outcome in ('accepted','rejected')));
 if not found then
  if exists(select 1 from civil_private.civil_invite_attempts a where a.operation_id=v_op) then
   raise exception 'outcome already final' using errcode='55000';
  end if;
  raise exception 'unknown operation' using errcode='22023';
 end if;
end
$$;

-- ------------------------------------------------------------------
-- 2.8 Public invoker wrappers. Browser-callable wrappers derive the actor
-- from auth.uid(); delivery wrappers require the civil_delivery role and
-- accept the verified server-side actor explicitly.
-- ------------------------------------------------------------------
-- Strict one-attempt claim for the authenticated delivery endpoint. The
-- legacy reservation RPC remains server-only for existing compatibility tests.
-- Global lifecycle lock serializes quota checks and administrator changes.
create index civil_invite_attempts_rate_idx on civil_private.civil_invite_attempts(created_at);
create index civil_invite_attempts_actor_rate_idx on civil_private.civil_invite_attempts(reserved_by,created_at);
create function civil_private.invite_claim_once(p_actor uuid,p_intent uuid)
returns table("id" uuid,"actorId" uuid,"state" text,"email" text,"token" text,"name" text,"operationId" text)
language plpgsql security definer set search_path='' as $civil_claim$
declare v_inv civil_private.civil_invitations%rowtype; v_op text;
begin
 perform pg_advisory_xact_lock(hashtext('civil.admin.lifecycle'));
 if not civil_private.is_admin_actor(p_actor) then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_inv from civil_private.civil_invitations i where i.id=p_intent for update;
 if not found or v_inv.state<>'pending' or v_inv.expires_at<=now() then
  raise exception 'invitation unavailable' using errcode='55000';
 end if;
 if exists(select 1 from civil_private.civil_invite_attempts a where a.intent_id=p_intent) then
  raise exception 'delivery already attempted' using errcode='55000';
 end if;
 if (select count(*) from civil_private.civil_invite_attempts a where a.reserved_by=p_actor and a.created_at>now()-interval '1 hour')>=10
 or (select count(*) from civil_private.civil_invite_attempts a where a.created_at>now()-interval '1 hour')>=50 then
  raise exception 'delivery quota exceeded' using errcode='54000';
 end if;
 v_op:=civil_private.invite_reserve(p_actor,p_intent);
 return query select v_inv.id,p_actor,v_inv.state,v_inv.email,v_inv.token::text,v_inv.display_name,v_op;
end
$civil_claim$;
create function civil_private.invite_delivery_status(p_actor uuid)
returns table("id" uuid,"outcome" text)
language plpgsql stable security definer set search_path='' as $civil_claim$
begin
 if p_actor is distinct from (select auth.uid()) or not civil_private.is_admin_actor(p_actor) then
  raise exception 'not authorized' using errcode='42501';
 end if;
 return query select i.id,coalesce(a.outcome,'not_sent')
 from civil_private.civil_invitations i
 left join lateral(select x.outcome from civil_private.civil_invite_attempts x where x.intent_id=i.id order by x.created_at desc,x.operation_id desc limit 1) a on true
 order by i.id;
end
$civil_claim$;
create function public.civil_invite_claim_once(p_actor uuid,p_intent uuid)
returns table("id" uuid,"actorId" uuid,"state" text,"email" text,"token" text,"name" text,"operationId" text)
language sql security invoker set search_path='' as $civil_claim$
 select * from civil_private.invite_claim_once(p_actor,p_intent)
$civil_claim$;
create function public.civil_invite_delivery_status()
returns table("id" uuid,"outcome" text)
language sql stable security invoker set search_path='' as $civil_claim$
 select * from civil_private.invite_delivery_status((select auth.uid()))
$civil_claim$;
revoke all on function civil_private.invite_claim_once(uuid,uuid),public.civil_invite_claim_once(uuid,uuid),civil_private.invite_delivery_status(uuid),public.civil_invite_delivery_status() from public,anon,authenticated,civil_delivery;
grant execute on function civil_private.invite_claim_once(uuid,uuid),public.civil_invite_claim_once(uuid,uuid) to civil_delivery;
grant execute on function civil_private.invite_delivery_status(uuid),public.civil_invite_delivery_status() to authenticated;

create function public.civil_activate(p_token uuid default null,p_name text default null)
returns text language sql security invoker set search_path = '' as $$
 select civil_private.activate((select auth.uid()),p_token,p_name)
$$;
create function public.civil_admin_profile(p_user uuid,p_role text default null,p_enabled boolean default null,p_name text default null)
returns void language sql security invoker set search_path = '' as $$
 select civil_private.admin_profile((select auth.uid()),p_user,p_role,p_enabled,p_name)
$$;
create function public.civil_admin_users()
returns table("id" uuid,"email" text,"role" text,"enabled" boolean,"passwordReady" boolean,"displayName" text,"approvalState" text)
language sql stable security invoker set search_path = '' as $$
 select * from civil_private.admin_users((select auth.uid()))
$$;
create function public.civil_admin_expert_skills()
returns table("id" uuid,"skills" text[])
language sql stable security invoker set search_path='' as $civil_skills$
 select * from civil_private.admin_expert_skills((select auth.uid()))
$civil_skills$;
create function public.civil_admin_set_expert_skills(p_expert uuid,p_expected text[],p_skills text[])
returns text[] language sql security invoker set search_path='' as $civil_skills$
 select civil_private.set_expert_skills((select auth.uid()),p_expert,p_expected,p_skills)
$civil_skills$;
revoke all on function civil_private.admin_expert_skills(uuid),civil_private.set_expert_skills(uuid,uuid,text[],text[]),public.civil_admin_expert_skills(),public.civil_admin_set_expert_skills(uuid,text[],text[]) from public,anon,authenticated,civil_delivery;
grant execute on function civil_private.admin_expert_skills(uuid),civil_private.set_expert_skills(uuid,uuid,text[],text[]),public.civil_admin_expert_skills(),public.civil_admin_set_expert_skills(uuid,text[],text[]) to authenticated;
create function public.civil_expert_directory()
returns table("id" uuid,"displayName" text,"skills" text[])
language sql stable security invoker set search_path = '' as $$
 select * from civil_private.expert_directory((select auth.uid()))
$$;
create function public.civil_invite_create(p_email text,p_role text,p_name text default null)
returns uuid language sql security invoker set search_path = '' as $$
 select civil_private.invite_create((select auth.uid()),p_email,p_role,p_name)
$$;
create function public.civil_invite_list()
returns table("id" uuid,"email" text,"role" text,"name" text,"state" text,"createdAt" timestamptz,"expiresAt" timestamptz)
language sql stable security invoker set search_path = '' as $$
 select * from civil_private.invite_list((select auth.uid()))
$$;
create function public.civil_invite_cancel(p_intent uuid)
returns void language sql security invoker set search_path = '' as $$
 select civil_private.invite_cancel((select auth.uid()),p_intent)
$$;

-- Server-only delivery wrappers. EXECUTE is granted to civil_delivery only.
create function public.civil_invite_resolve(p_actor uuid,p_intent uuid)
returns table("id" uuid,"actorId" uuid,"state" text,"email" text,"token" text,"name" text)
language sql security invoker set search_path = '' as $$
 select * from civil_private.invite_resolve(p_actor,p_intent)
$$;
create function public.civil_invite_reserve(p_actor uuid,p_intent uuid)
returns text language sql security invoker set search_path = '' as $$
 select civil_private.invite_reserve(p_actor,p_intent)
$$;
create function public.civil_invite_record(p_actor uuid,p_operation text,p_outcome text)
returns void language sql security invoker set search_path = '' as $$
 select civil_private.invite_record(p_actor,p_operation,p_outcome)
$$;

-- ------------------------------------------------------------------
-- 2.9 Explicit privileges. Every helper used by an RLS policy is granted
-- to authenticated; every server-only function is granted to civil_delivery
-- and to no browser role.
-- ------------------------------------------------------------------
revoke all on function civil_private.is_admin_actor(uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.is_admin() from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.can_post_case(uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.can_direct() from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.direct_post_allowed(uuid,uuid,uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.media_path_owner(text,text) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.civil_guard_case_message() from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.civil_guard_direct_message() from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.civil_handle_new_user() from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.activate(uuid,uuid,text) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.admin_profile(uuid,uuid,text,boolean,text) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.admin_users(uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.expert_directory(uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_create(uuid,text,text,text) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_list(uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_cancel(uuid,uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_resolve(uuid,uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_reserve(uuid,uuid) from public,anon,authenticated,civil_delivery;
revoke all on function civil_private.invite_record(uuid,text,text) from public,anon,authenticated,civil_delivery;

grant execute on function civil_private.is_admin() to authenticated;
grant execute on function civil_private.can_post_case(uuid) to authenticated;
grant execute on function civil_private.can_direct() to authenticated;
grant execute on function civil_private.direct_post_allowed(uuid,uuid,uuid) to authenticated;
grant execute on function civil_private.media_path_owner(text,text) to authenticated;
grant execute on function civil_private.activate(uuid,uuid,text) to authenticated;
grant execute on function civil_private.admin_profile(uuid,uuid,text,boolean,text) to authenticated;
grant execute on function civil_private.admin_users(uuid) to authenticated;
grant execute on function civil_private.expert_directory(uuid) to authenticated;
grant execute on function civil_private.invite_create(uuid,text,text,text) to authenticated;
grant execute on function civil_private.invite_list(uuid) to authenticated;
grant execute on function civil_private.invite_cancel(uuid,uuid) to authenticated;
grant execute on function civil_private.invite_resolve(uuid,uuid) to civil_delivery;
grant execute on function civil_private.invite_reserve(uuid,uuid) to civil_delivery;
grant execute on function civil_private.invite_record(uuid,text,text) to civil_delivery;

revoke all on function public.civil_access(),public.civil_activate(uuid,text),public.civil_admin_profile(uuid,text,boolean,text),public.civil_admin_users(),public.civil_expert_directory(),public.civil_invite_create(text,text,text),public.civil_invite_list(),public.civil_invite_cancel(uuid) from public,anon,authenticated,civil_delivery;
grant execute on function public.civil_access(),public.civil_activate(uuid,text),public.civil_admin_profile(uuid,text,boolean,text),public.civil_admin_users(),public.civil_expert_directory(),public.civil_invite_create(text,text,text),public.civil_invite_list(),public.civil_invite_cancel(uuid) to authenticated;

revoke all on function public.civil_invite_resolve(uuid,uuid),public.civil_invite_reserve(uuid,uuid),public.civil_invite_record(uuid,text,text) from public,anon,authenticated,civil_delivery;
grant execute on function public.civil_invite_resolve(uuid,uuid),public.civil_invite_reserve(uuid,uuid),public.civil_invite_record(uuid,text,text) to civil_delivery;

-- ------------------------------------------------------------------
-- 2.10 Realtime synchronization and private Storage (guarded).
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
  -- Path contract: case/<case-uuid>/<single-segment-file> and
  -- avatar/<profile-uuid>/<single-segment-file>. media_path_owner only
  -- matches a strict pattern, so traversal and extra segments deny.
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='civil_media_select') then
   execute 'create policy civil_media_select on storage.objects for select to authenticated using (bucket_id=''civil-media'' and ((civil_private.media_path_owner(name,''avatar'') is not null and (civil_private.is_admin() or (civil_private.can_direct() and civil_private.media_path_owner(name,''avatar'')=(select auth.uid())))) or (civil_private.media_path_owner(name,''case'') is not null and civil_private.can_read_case(civil_private.media_path_owner(name,''case'')))))';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='civil_media_insert') then
   execute 'create policy civil_media_insert on storage.objects for insert to authenticated with check (bucket_id=''civil-media'' and ((civil_private.can_direct() and civil_private.media_path_owner(name,''avatar'')=(select auth.uid())) or (civil_private.media_path_owner(name,''case'') is not null and civil_private.can_post_case(civil_private.media_path_owner(name,''case'')))))';
  end if;
 end if;
end
$civil_storage$;

commit;
