-- Isolated acceptance for the one-shot first-administrator bootstrap on the
-- disposable fixture. Runs as the DBA identity only, after the proposal and
-- acceptance and before the rollback teardown. Verifies: promotion of a
-- verified-email user, single-use refusal, unverified and unknown email
-- refusal, missing-administrator precondition, marker binding, and that the
-- browser identities can never execute the bootstrap.
-- Setup: the acceptance leaves active administrators; the precondition is
-- "no active administrator", so the fixture disables them first (fixture
-- state only, never a real target).
update public.civil_profiles set enabled=false where role='admin';

-- 1. Before any successful bootstrap (marker absent), unverified and unknown
-- emails are refused with the data exception; the delivery precondition is
-- "no active administrator", satisfied by the setup above. Acceptance
-- confirms every fixture identity, so the check un-verifies one first
-- (fixture state only; the rollback teardown drops it with the schema).
update auth.users set email_confirmed_at=null where email='expert3@example.test';
do $b3$ begin
  begin perform civil_private.civil_first_admin_bootstrap('expert3@example.test');
    raise exception 'unverified email accepted';
  exception when others then if sqlstate<>'22023' then raise exception 'unexpected sqlstate %',sqlstate; end if; end;
  begin perform civil_private.civil_first_admin_bootstrap('nobody@example.test');
    raise exception 'unknown email accepted';
  exception when others then if sqlstate<>'22023' then raise exception 'unexpected sqlstate %',sqlstate; end if; end;
end $b3$;

-- 2. A verified email without a password is not eligible. A freshly
-- provisioned profile must become usable in the same one-shot transaction.
update auth.users set encrypted_password='' where email='c2@example.test';
do $no_password$ begin
  begin perform civil_private.civil_first_admin_bootstrap('c2@example.test');
    raise exception 'passwordless bootstrap accepted';
  exception when others then if sqlstate<>'22023' then raise; end if; end;
  if exists(select 1 from civil_private.civil_bootstrap) then raise exception 'failed bootstrap consumed marker'; end if;
end $no_password$;
update public.civil_profiles set enabled=false,password_ready=false where id='00000000-0000-4000-8000-000000000001';
-- 3. Success: verified password user promoted, marker bound to identity.
do $b1$ declare v_id uuid; begin
  v_id:=civil_private.civil_first_admin_bootstrap('c1@example.test');
  if v_id is distinct from '00000000-0000-4000-8000-000000000001' then raise exception 'bootstrap promoted the wrong identity'; end if;
  if not exists(select 1 from public.civil_profiles where id=v_id and role='admin' and enabled and password_ready) then raise exception 'bootstrap did not activate the administrator'; end if;
  if not exists(select 1 from civil_private.civil_bootstrap where id=1 and admin_id=v_id and email_digest=md5('c1@example.test')) then raise exception 'bootstrap marker not bound'; end if;
end $b1$;

-- 3. Single use: a second call is refused even with no active administrator.
do $b2$ begin
  begin perform civil_private.civil_first_admin_bootstrap('c2@example.test');
    raise exception 'second bootstrap accepted';
  exception when unique_violation then raise exception 'unexpected violation';
  when others then
    if sqlstate<>'55001' then raise exception 'unexpected sqlstate %',sqlstate; end if;
  end;
end $b2$;

-- 4. Browser identities can never execute the bootstrap; the delivery role
-- has no privilege on the marker table either.
set role authenticated;
do $b4$ begin
  begin perform civil_private.civil_first_admin_bootstrap('c2@example.test');
    raise exception 'authenticated executed the bootstrap';
  exception when insufficient_privilege then null;
  end;
  begin perform 1 from civil_private.civil_bootstrap;
    raise exception 'authenticated read the bootstrap marker';
  exception when insufficient_privilege then null;
  end;
end $b4$;
reset role;

-- 5. The precondition still holds for real targets: with the marker present
-- the bootstrap stays refused even if the administrator is later disabled.
update public.civil_profiles set enabled=false where role='admin';
do $b5$ begin
  begin perform civil_private.civil_first_admin_bootstrap('c2@example.test');
    raise exception 'post-marker bootstrap accepted';
  exception when others then if sqlstate<>'55001' then raise exception 'unexpected sqlstate %',sqlstate; end if; end;
end $b5$;
