-- Test-only emulation of Supabase's request identity contract.
-- DO NOT apply to an actual Supabase instance.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(
 id uuid primary key,
 email text unique,
 encrypted_password text not null default '',
 raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
