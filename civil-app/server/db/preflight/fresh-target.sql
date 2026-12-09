-- Read-only fresh-target guard. Never establishes target ownership.
-- Run only after independent CIVIL project/host identity approval.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regclass('storage.buckets') IS NULL
     OR to_regclass('storage.objects') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) AS required(role_name)
                WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=required.role_name))
  THEN RAISE EXCEPTION 'CIVIL_PREFLIGHT_PROVIDER_MISSING'; END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='civil_private')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname='civil_delivery')
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND left(c.relname,6)='civil_')
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='public' AND left(p.proname,6)='civil_')
  THEN RAISE EXCEPTION 'CIVIL_PREFLIGHT_ALREADY_PROVISIONED'; END IF;

  IF EXISTS (SELECT 1 FROM auth.users)
  THEN RAISE EXCEPTION 'CIVIL_PREFLIGHT_EXISTING_AUTH_USERS'; END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets) OR EXISTS (SELECT 1 FROM storage.objects)
  THEN RAISE EXCEPTION 'CIVIL_PREFLIGHT_EXISTING_STORAGE'; END IF;

  -- Refuse application-owned public relations; extension-owned relations
  -- do not by themselves establish that this database contains app data.
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d
      WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.objsubid=0
      AND d.refclassid='pg_extension'::regclass AND d.deptype='e')
  ) THEN RAISE EXCEPTION 'CIVIL_PREFLIGHT_EXISTING_PUBLIC_RELATIONS'; END IF;
END
$guard$;
SELECT 'PASS CIVIL fresh database guard; independent target identity still required';
COMMIT;
