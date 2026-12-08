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
