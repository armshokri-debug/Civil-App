-- One-shot, operator-run first administrator bootstrap for a fresh CIVIL
-- target. Preconditions: the dedicated-target preflight passed and the
-- versioned migration is applied; the candidate Auth user exists with a
-- verified provider email and nonempty provider password; no active administrator exists; the bootstrap
-- marker is absent. Run by the DBA identity only; EXECUTE is revoked from
-- PUBLIC, anon, authenticated and the delivery role. The bootstrap is
-- single-use: the marker records the promoted identity and a one-way email
-- digest, and every later call is refused even if no administrator remains.
-- This file is not part of the migration baseline and is never applied by CI
-- to anything but the disposable fixture.
create table if not exists civil_private.civil_bootstrap(
  id integer primary key check (id=1),
  admin_id uuid not null,
  email_digest text not null,
  bootstrapped_at timestamptz not null default now()
);
revoke all on civil_private.civil_bootstrap from public,anon,authenticated,civil_delivery;

create or replace function civil_private.civil_first_admin_bootstrap(p_email text)
returns uuid language plpgsql security definer set search_path='' as $civil_bootstrap$
declare
  v_user_id uuid;
  v_confirmed timestamptz;
  v_password text;
begin
  if p_email is null or length(btrim(p_email))=0 or length(p_email)>254
     or p_email ~ '[\r\n[:cntrl:]]' then
    raise exception 'CIVIL bootstrap email is invalid' using errcode='22023';
  end if;
  -- Serialize with admin lifecycle operations and the one-shot marker.
  perform pg_advisory_xact_lock(hashtext('civil.admin.lifecycle'));
  if exists(select 1 from civil_private.civil_bootstrap) then
    raise exception 'CIVIL first-admin bootstrap already used' using errcode='55001';
  end if;
  if exists(select 1 from public.civil_profiles where role='admin' and enabled) then
    raise exception 'CIVIL already has an active administrator' using errcode='55001';
  end if;
  begin
    select id into strict v_user_id from auth.users where lower(email)=lower(btrim(p_email));
  exception when no_data_found or too_many_rows then
    raise exception 'CIVIL bootstrap email must identify one Auth user' using errcode='22023';
  end;
  -- Share the account activation lock so a concurrent self-activation cannot
  -- overwrite the privileged role or consume the bootstrap marker incorrectly.
  perform pg_advisory_xact_lock(hashtext('civil.activate:'||v_user_id::text));
  select email_confirmed_at,encrypted_password into v_confirmed,v_password
    from auth.users where id=v_user_id and lower(email)=lower(btrim(p_email)) for update;
  if not found then
    raise exception 'CIVIL bootstrap identity changed' using errcode='22023';
  end if;
  if v_confirmed is null then
    raise exception 'CIVIL bootstrap email is not verified' using errcode='22023';
  end if;
  if v_password is null or v_password='' then
    raise exception 'CIVIL bootstrap requires a completed password account' using errcode='22023';
  end if;
  if not exists(select 1 from public.civil_profiles where id=v_user_id) then
    raise exception 'CIVIL bootstrap profile is missing' using errcode='22023';
  end if;
  update public.civil_profiles set role='admin',enabled=true,password_ready=true where id=v_user_id;
  insert into civil_private.civil_bootstrap(id,admin_id,email_digest)
    values (1,v_user_id,md5(lower(btrim(p_email))));
  return v_user_id;
end
$civil_bootstrap$;
revoke execute on function civil_private.civil_first_admin_bootstrap(text) from public,anon,authenticated,civil_delivery;
