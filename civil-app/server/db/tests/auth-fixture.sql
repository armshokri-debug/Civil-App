-- Test-only emulation of Supabase's request identity contract.
-- DO NOT apply to an actual Supabase instance.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(
 id uuid primary key,
 -- Match the provider's real Auth email column type to catch RPC row-type drift.
 email varchar(255) unique,
 encrypted_password text not null default '',
 email_confirmed_at timestamptz,
 raw_user_meta_data jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
-- Minimal Storage and Realtime surfaces so the guarded Part 2 sections can be
-- exercised by policy expression. This is not the Storage or Realtime service;
-- runtime behaviour still needs a real Supabase stack.
create schema storage;
create table storage.buckets(
 id text primary key,
 name text not null,
 "public" boolean not null default false,
 file_size_limit bigint,
 allowed_mime_types text[]
);
create table storage.objects(
 id uuid primary key default gen_random_uuid(),
 bucket_id text not null references storage.buckets(id),
 name text not null,
 owner uuid,
 created_at timestamptz not null default now()
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;
grant select on storage.buckets to authenticated;
grant select,insert on storage.objects to authenticated;
create publication supabase_realtime;
-- Fixture marker consumed by proposals/rollback.sql, which must never drop a
-- real auth/storage schema. Absent on any real project.
create table public.fixture_marker(id integer primary key);
insert into public.fixture_marker values(1);
