-- Runs after proposals/rollback.sql against the disposable PostgreSQL fixture.
-- Not part of the three-file CI sequence yet: the workflow step that invokes it
-- is owned by the supervising architect (see server/db/README.md).
do $rb$ begin
 if to_regclass('public.civil_profiles') is not null or to_regclass('public.civil_cases') is not null
   or to_regclass('public.civil_case_events') is not null or to_regclass('public.civil_case_messages') is not null
   or to_regclass('public.civil_direct_messages') is not null then
  raise exception 'rollback left CIVIL tables';
 end if;
 if to_regclass('civil_private.civil_invitations') is not null or to_regclass('civil_private.civil_invite_attempts') is not null then
  raise exception 'rollback left invitation tables';
 end if;
 if exists(select 1 from pg_namespace where nspname='civil_private') then raise exception 'rollback left private schema'; end if;
 if exists(select 1 from pg_roles where rolname='civil_delivery') then raise exception 'rollback left delivery role'; end if;
 if to_regclass('public.fixture_marker') is not null then raise exception 'rollback left fixture marker'; end if;
 if to_regclass('auth.users') is not null or to_regclass('storage.objects') is not null then
  raise exception 'rollback left fixture auth/storage';
 end if;
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then raise exception 'rollback left fixture publication'; end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname like 'civil_%') then raise exception 'rollback left public functions'; end if;
end $rb$;
select 'PASS CIVIL rollback: no CIVIL objects, no fixture auth/storage/publication, delivery role removed';
