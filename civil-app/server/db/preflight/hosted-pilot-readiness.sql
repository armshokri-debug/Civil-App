-- Read-only release preflight. Execute only after independently verifying
-- the dedicated target. No Auth user, case, object or role is created.
-- This checks database facts, NOT network/Auth provider settings or backups.
begin transaction read only;
set local statement_timeout='15s';
set local search_path=pg_catalog;
do $guard$
declare
  v_tables text[]:=array['civil_profiles','civil_expert_skills','civil_cases','civil_case_members','civil_case_events','civil_case_messages','civil_direct_messages'];
  v_name text;
  v_rel oid;
begin
  foreach v_name in array v_tables loop
    select c.oid into v_rel from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname=v_name and c.relkind='r' and c.relrowsecurity;
    if not found or has_table_privilege('anon',v_rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege('authenticated',v_rel,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or not has_table_privilege('authenticated',v_rel,'SELECT')
    then raise exception 'CIVIL_PILOT_TABLE_BOUNDARY: %',v_name; end if;
  end loop;
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,6)='civil_' and (p.prosecdef or has_function_privilege('anon',p.oid,'EXECUTE')))
  then raise exception 'CIVIL_PILOT_RPC_BOUNDARY'; end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='civil_private' and c.relkind='r' and c.relname in ('civil_invitations','civil_invite_attempts') and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))<>2
  then raise exception 'CIVIL_PILOT_PRIVATE_BOUNDARY'; end if;
  if not pg_has_role('service_role','civil_delivery','MEMBER') or pg_has_role('authenticated','civil_delivery','MEMBER') or pg_has_role('anon','civil_delivery','MEMBER')
  then raise exception 'CIVIL_PILOT_DELIVERY_BOUNDARY'; end if;
  if not exists(select 1 from storage.buckets where id='civil-media' and not public and file_size_limit=5242880 and allowed_mime_types @> array['image/jpeg','image/png','image/webp'] and cardinality(allowed_mime_types)=3)
    or (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('civil_media_select','civil_media_insert'))<>2
  then raise exception 'CIVIL_PILOT_STORAGE_BOUNDARY'; end if;
  if (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename in ('civil_cases','civil_case_messages','civil_direct_messages'))<>3
  then raise exception 'CIVIL_PILOT_REALTIME_BOUNDARY'; end if;
  if exists(select 1 from auth.users) or exists(select 1 from public.civil_profiles)
    or exists(select 1 from public.civil_cases) or exists(select 1 from storage.objects)
    or exists(select 1 from civil_private.civil_invitations)
    or exists(select 1 from civil_private.civil_invite_attempts)
    or to_regclass('civil_private.civil_bootstrap') is not null
  then raise exception 'CIVIL_PILOT_NOT_EMPTY'; end if;
end
$guard$;
select 'PASS CIVIL hosted-pilot database preflight; external provider, account, recovery and release gates remain';
commit;
