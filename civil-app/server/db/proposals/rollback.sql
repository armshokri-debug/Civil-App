-- CIVIL-only rollback for proposals/foundation.sql (Part 1 and Part 2).
-- Disposable PostgreSQL/Supabase targets only. Never run against a database
-- holding real case history without an approved retention decision.
begin;
-- Identity triggers and public RPC surface (Part 2)
drop trigger if exists civil_on_auth_user_created on auth.users;
drop function if exists public.civil_access();
drop function if exists public.civil_activate(uuid,text);
drop function if exists public.civil_admin_profile(uuid,text,boolean,text);
drop function if exists public.civil_invite_create(text,text,text);
drop function if exists public.civil_invite_resolve(uuid);
drop function if exists public.civil_invite_reserve(uuid);
drop function if exists public.civil_invite_record(text,text);
drop function if exists public.civil_invite_list();
drop function if exists public.civil_invite_cancel(uuid);
drop table if exists public.civil_direct_messages cascade;
drop table if exists public.civil_case_messages cascade;
drop table if exists civil_private.civil_invite_attempts cascade;
drop table if exists civil_private.civil_invitations cascade;
drop function if exists civil_private.civil_handle_new_user();
drop function if exists civil_private.is_admin();
drop function if exists civil_private.can_post_case(uuid);
drop function if exists civil_private.can_direct();
drop function if exists civil_private.uuid_or_null(text);
-- Guarded Supabase Realtime and Storage objects (Part 2)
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
  delete from storage.buckets where id='civil-media';
 end if;
end
$rb_storage$;
-- Case lifecycle surface (Part 1)
drop function if exists public.civil_case_create(text,text,text,text,text,date,bigint,uuid);
drop function if exists public.civil_case_action(uuid,integer,text,uuid,bigint,text,smallint);
drop function if exists civil_private.can_read_case(uuid);
drop function if exists civil_private.create_case(text,text,text,text,text,date,bigint,uuid);
drop function if exists civil_private.case_action(uuid,integer,text,uuid,bigint,text,smallint);
drop table if exists public.civil_case_events cascade;
drop table if exists public.civil_case_members cascade;
drop table if exists public.civil_cases cascade;
drop table if exists public.civil_expert_skills cascade;
drop table if exists public.civil_profiles cascade;
drop schema if exists civil_private cascade;
-- The disposable auth fixture (test-only; never present on a real project)
drop table if exists auth.users cascade;
drop function if exists auth.uid();
drop schema if exists auth cascade;
drop role if exists authenticated;
drop role if exists anon;
commit;