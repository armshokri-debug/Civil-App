-- CIVIL-only rollback for proposals/foundation.sql (Part 1 and Part 2).
-- Disposable PostgreSQL/Supabase targets only. Never run against a database
-- holding real case history without an approved retention decision.
--
-- Safety: auth, storage and the Realtime publication are fixture-owned only
-- inside the disposable test database. On any real project the fixture marker
-- is absent, so auth.users, the storage schema, the storage bucket contents and
-- the publication are never dropped here. Dropping the bucket fails loudly if
-- objects still exist; empty it deliberately before rolling back media.
begin;
-- Identity trigger and message guards
do $rb_triggers$ begin
 if to_regclass('auth.users') is not null then
  execute 'drop trigger if exists civil_on_auth_user_created on auth.users';
 end if;
 if to_regclass('public.civil_case_messages') is not null then
  execute 'drop trigger if exists civil_case_message_guard on public.civil_case_messages';
 end if;
 if to_regclass('public.civil_direct_messages') is not null then
  execute 'drop trigger if exists civil_direct_message_guard on public.civil_direct_messages';
 end if;
end
$rb_triggers$;

-- Guarded Supabase Realtime and Storage objects
do $rb_realtime$ begin
 if exists (select 1 from pg_publication where pubname='supabase_realtime') then
  begin execute 'alter publication supabase_realtime drop table public.civil_direct_messages'; exception when undefined_object then null; end;
  begin execute 'alter publication supabase_realtime drop table public.civil_case_messages'; exception when undefined_object then null; end;
  begin execute 'alter publication supabase_realtime drop table public.civil_cases'; exception when undefined_object then null; end;
 end if;
end
$rb_realtime$;
do $rb_storage$ begin
 if to_regclass('storage.objects') is not null then
  drop policy if exists civil_media_select on storage.objects;
  drop policy if exists civil_media_insert on storage.objects;
  if to_regclass('public.fixture_marker') is not null then
   execute 'delete from storage.objects where bucket_id=''civil-media''';
   delete from storage.buckets where id='civil-media';
  elsif exists(select 1 from storage.buckets where id='civil-media') then
   raise exception 'Remove CIVIL bucket through Storage API before rollback' using errcode='55000';
  end if;
 end if;
end
$rb_storage$;

-- Public RPC surface
drop function if exists public.civil_invite_claim_once(uuid,uuid);
drop function if exists public.civil_invite_delivery_status();
drop function if exists public.civil_invite_record(uuid,text,text);
drop function if exists public.civil_invite_reserve(uuid,uuid);
drop function if exists public.civil_invite_resolve(uuid,uuid);
drop function if exists public.civil_invite_cancel(uuid);
drop function if exists public.civil_invite_list();
drop function if exists public.civil_invite_create(text,text,text);
drop function if exists public.civil_admin_set_expert_skills(uuid,text[],text[]);
drop function if exists public.civil_admin_expert_skills();
drop function if exists public.civil_expert_directory();
drop function if exists public.civil_admin_users();
drop function if exists public.civil_admin_profile(uuid,text,boolean,text);
drop function if exists public.civil_activate(uuid,text);
drop function if exists public.civil_access();

-- Message policies depend on the helpers below; drop relations first.
drop table if exists public.civil_direct_messages;
drop table if exists public.civil_case_messages;

-- Private functions
drop function if exists civil_private.invite_claim_once(uuid,uuid);
drop function if exists civil_private.invite_delivery_status(uuid);
drop function if exists civil_private.invite_record(uuid,text,text);
drop function if exists civil_private.invite_reserve(uuid,uuid);
drop function if exists civil_private.invite_resolve(uuid,uuid);
drop function if exists civil_private.invite_cancel(uuid,uuid);
drop function if exists civil_private.invite_list(uuid);
drop function if exists civil_private.invite_create(uuid,text,text,text);
drop function if exists civil_private.set_expert_skills(uuid,uuid,text[],text[]);
drop function if exists civil_private.admin_expert_skills(uuid);
drop function if exists civil_private.expert_directory(uuid);
drop function if exists civil_private.admin_users(uuid);
drop function if exists civil_private.admin_profile(uuid,uuid,text,boolean,text);
drop function if exists civil_private.activate(uuid,uuid,text);
drop function if exists civil_private.civil_handle_new_user();
drop function if exists civil_private.civil_guard_direct_message();
drop function if exists civil_private.civil_guard_case_message();
drop function if exists civil_private.media_path_owner(text,text);
drop function if exists civil_private.direct_post_allowed(uuid,uuid,uuid);
drop function if exists civil_private.can_direct();
drop function if exists civil_private.can_post_case(uuid);
drop function if exists civil_private.is_admin();
drop function if exists civil_private.is_admin_actor(uuid);
drop table if exists civil_private.civil_invite_attempts cascade;
drop table if exists civil_private.civil_invitations cascade;

-- Case lifecycle surface (Part 1). Tables are dropped before the helper
-- functions their RLS policies depend on.
drop function if exists public.civil_case_create(text,text,text,text,text,date,bigint,uuid);
drop function if exists public.civil_case_action(uuid,integer,text,uuid,bigint,text,smallint);
drop table if exists public.civil_case_events cascade;
drop table if exists public.civil_case_members cascade;
drop table if exists public.civil_cases cascade;
drop table if exists public.civil_expert_skills cascade;
drop table if exists public.civil_profiles cascade;
drop function if exists civil_private.can_read_case(uuid);
drop function if exists civil_private.create_case(text,text,text,text,text,date,bigint,uuid);
drop function if exists civil_private.case_action(uuid,integer,text,uuid,bigint,text,smallint);
drop schema if exists civil_private cascade;

-- Disposable fixture teardown. Guarded by the fixture marker so a real
-- project keeps auth, storage and the Realtime publication untouched.
do $rb_fixture$ begin
 if to_regclass('public.fixture_marker') is not null then
  execute 'drop publication if exists supabase_realtime';
  execute 'drop table if exists storage.objects cascade';
  execute 'drop table if exists storage.buckets cascade';
  execute 'drop schema if exists storage cascade';
  execute 'drop table if exists auth.users cascade';
  execute 'drop function if exists auth.uid()';
  execute 'drop schema if exists auth cascade';
  execute 'drop role if exists authenticated';
  execute 'drop role if exists anon';
  execute 'drop table if exists public.fixture_marker';
 end if;
end
$rb_fixture$;

-- Delivery role. Privileges on dropped objects disappeared with them.
do $rb_role$ begin
 if exists (select 1 from pg_roles where rolname='civil_delivery') then
  if exists (select 1 from pg_roles where rolname='service_role') then
   execute 'revoke civil_delivery from service_role';
  end if;
  execute 'drop role civil_delivery';
 end if;
end
$rb_role$;
commit;
