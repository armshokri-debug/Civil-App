-- Runs in disposable PostgreSQL only. No real Auth, Storage, Realtime or
-- PostgREST service is involved; the synthetic fixture supplies the identity
-- contract and minimal storage/publication objects. Every authorization claim
-- below is exercised under SET ROLE authenticated (or civil_delivery), never
-- under the postgres superuser, except where the test is deliberately
-- preparing fixture state.
insert into auth.users(id,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000001','c1@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-000000000002','c2@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-000000000003','e1@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-000000000004','e2@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-000000000005','adm@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-000000000006','pend@example.test','',null,'{}'),
 ('00000000-0000-4000-8000-000000000007','newcomer@example.test','scrypt$fixture',null,'{}'),
 ('00000000-0000-4000-8000-000000000009','admin2@example.test','scrypt$fixture',now(),'{}'),
 ('00000000-0000-4000-8000-00000000000c','other@example.test','scrypt$fixture',null,'{}'),
 ('00000000-0000-4000-8000-00000000000d','fallback@example.test','scrypt$fixture',null,'{"display_name":"   "}'),
 ('00000000-0000-4000-8000-00000000000e','metarole@example.test','scrypt$fixture',null,'{"role":"admin","display_name":"متادیتا"}');
insert into public.civil_profiles(id,role,display_name,enabled,password_ready) values
 ('00000000-0000-4000-8000-000000000001','client','client 1',true,true),
 ('00000000-0000-4000-8000-000000000002','client','client 2',true,true),
 ('00000000-0000-4000-8000-000000000003','expert','expert 1',true,true),
 ('00000000-0000-4000-8000-000000000004','expert','expert 2',true,true),
 ('00000000-0000-4000-8000-000000000005','admin','admin',true,true),
 ('00000000-0000-4000-8000-000000000006','client','pending',true,false),
 ('00000000-0000-4000-8000-000000000009','admin','admin 2',true,true)
on conflict (id) do update set role=excluded.role,display_name=excluded.display_name,
 enabled=excluded.enabled,password_ready=excluded.password_ready;
insert into public.civil_expert_skills values ('00000000-0000-4000-8000-000000000003','electric'),('00000000-0000-4000-8000-000000000004','plumbing');

-- Provisioning: server-owned role, non-empty display name, metadata role ignored
do $prov$ begin
 if (select count(*) from public.civil_profiles)<>11 then raise exception 'provisioning count'; end if;
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000007'
   and role='client' and not enabled and not password_ready and display_name='newcomer') then
  raise exception 'provisioning defaults or name fallback';
 end if;
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-00000000000d'
   and display_name='fallback') then raise exception 'whitespace display name fallback'; end if;
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-00000000000e'
   and role='client' and display_name='متادیتا') then raise exception 'metadata role trusted'; end if;
end $prov$;

-- Part 1: explicit grants, no direct mutation, RLS everywhere
do $g1$ begin
 if has_table_privilege('anon','public.civil_cases','SELECT') or has_function_privilege('anon','public.civil_case_create(text,text,text,text,text,date,bigint,uuid)','EXECUTE') then raise exception 'anonymous grant'; end if;
 if has_table_privilege('authenticated','public.civil_profiles','UPDATE') or has_table_privilege('authenticated','public.civil_case_events','INSERT') or has_table_privilege('authenticated','public.civil_cases','UPDATE') then raise exception 'direct mutation grant'; end if;
 if has_schema_privilege('anon','civil_private','USAGE') then raise exception 'anonymous private schema'; end if;
 if has_schema_privilege('authenticated','public','CREATE') then raise exception 'authenticated schema create'; end if;
 if (select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'civil_%' and relkind='r' and relrowsecurity)<>7 then raise exception 'missing RLS'; end if;
end $g1$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('civil.test.case',public.civil_case_create('project','electric','synthetic project','synthetic description','Qeshm')::text,false);
do $$ declare id uuid:=current_setting('civil.test.case')::uuid; begin
 if (select count(*) from public.civil_profiles)<>1 or (select count(*) from public.civil_cases)<>1 or (select count(*) from public.civil_case_events)<>1 then raise exception 'own visibility'; end if;
 begin update public.civil_profiles set role='admin'; raise exception 'role escalation accepted'; exception when insufficient_privilege then null; end;
 begin perform public.civil_case_action(id,0,'assign'); raise exception 'client assignment accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$ declare id uuid:=current_setting('civil.test.case')::uuid; begin
 if exists(select 1 from public.civil_cases) or exists(select 1 from public.civil_case_events) then raise exception 'cross-client leak'; end if;
 begin perform public.civil_case_action(id,0,'cancel'); raise exception 'cross-client write accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',false);
do $$ begin
 if exists(select 1 from public.civil_cases) then raise exception 'pending visibility'; end if;
 begin perform public.civil_case_create('service','electric','test','synthetic description','Qeshm'); raise exception 'pending creation accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $$ declare id uuid:=current_setting('civil.test.case')::uuid; begin
 begin perform public.civil_case_action(id,0,'assign',p_expert=>'00000000-0000-4000-8000-000000000004'); raise exception 'wrong skill accepted'; exception when invalid_parameter_value then null; end;
 if public.civil_case_action(id,0,'assign',p_expert=>'00000000-0000-4000-8000-000000000003')<>1 then raise exception 'assign revision'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $$ begin
 if exists(select 1 from public.civil_cases) then raise exception 'unassigned specialist leak'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$ declare id uuid:=current_setting('civil.test.case')::uuid; begin
 if (select count(*) from public.civil_cases)<>1 then raise exception 'assigned visibility'; end if;
 perform public.civil_case_action(id,1,'accept');
 begin perform public.civil_case_action(id,1,'quote',p_amount=>100); raise exception 'stale write accepted'; exception when serialization_failure then null; end;
 perform public.civil_case_action(id,2,'quote',p_amount=>100000);
 begin perform public.civil_case_action(id,3,'approve'); raise exception 'expert approval accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.civil_case_action(current_setting('civil.test.case')::uuid,3,'approve');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case')::uuid,4,'start');
select public.civil_case_action(current_setting('civil.test.case')::uuid,5,'report',p_note=>'synthetic progress');
select public.civil_case_action(current_setting('civil.test.case')::uuid,6,'submit',p_note=>'synthetic handover');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.civil_case_action(current_setting('civil.test.case')::uuid,7,'rework',p_note=>'synthetic correction');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case')::uuid,8,'submit',p_note=>'synthetic correction done');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.civil_case_action(current_setting('civil.test.case')::uuid,9,'confirm');
select public.civil_case_action(current_setting('civil.test.case')::uuid,10,'review',p_rating=>5::smallint,p_note=>'synthetic review');
do $$ declare v_id uuid:=current_setting('civil.test.case')::uuid; begin
 if not exists(select 1 from public.civil_cases where civil_cases.id=v_id and status='done' and revision=11 and rating=5 and quote=100000) then raise exception 'final case state'; end if;
 if (select count(*) from public.civil_case_events where case_id=v_id)<>12 then raise exception 'audit event count'; end if;
 begin perform public.civil_case_action(v_id,11,'review',p_rating=>5::smallint); raise exception 'duplicate review accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.civil_profiles set enabled=false where id='00000000-0000-4000-8000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$ begin if exists(select 1 from public.civil_cases) or exists(select 1 from public.civil_case_events) then raise exception 'disabled specialist leak'; end if; end $$;
reset role;
update public.civil_profiles set enabled=true where id='00000000-0000-4000-8000-000000000003';

-- =====================================================================
-- Part 2 acceptance: identity, invitations, messaging, Storage, concurrency.
-- =====================================================================
do $g2$ begin
 if has_table_privilege('anon','public.civil_case_messages','SELECT') or has_table_privilege('anon','public.civil_direct_messages','SELECT') then raise exception 'anonymous message grant'; end if;
 if has_table_privilege('authenticated','public.civil_case_messages','UPDATE') or has_table_privilege('authenticated','public.civil_case_messages','DELETE') or has_table_privilege('authenticated','public.civil_direct_messages','UPDATE') or has_table_privilege('authenticated','public.civil_direct_messages','DELETE') then raise exception 'message mutation grant'; end if;
 if has_function_privilege('anon','public.civil_access()','EXECUTE') or has_function_privilege('anon','public.civil_invite_create(text,text,text)','EXECUTE') or has_function_privilege('anon','public.civil_activate(uuid,text)','EXECUTE') then raise exception 'anonymous part2 grant'; end if;
 if has_function_privilege('authenticated','public.civil_invite_resolve(uuid,uuid)','EXECUTE')
   or has_function_privilege('authenticated','public.civil_invite_reserve(uuid,uuid)','EXECUTE')
   or has_function_privilege('authenticated','public.civil_invite_record(uuid,text,text)','EXECUTE')
   or has_function_privilege('authenticated','civil_private.invite_resolve(uuid,uuid)','EXECUTE')
   or has_function_privilege('authenticated','civil_private.invite_reserve(uuid,uuid)','EXECUTE')
   or has_function_privilege('authenticated','civil_private.invite_record(uuid,text,text)','EXECUTE') then raise exception 'server-only delivery function exposed'; end if;
 if not has_function_privilege('civil_delivery','public.civil_invite_resolve(uuid,uuid)','EXECUTE')
   or not has_function_privilege('civil_delivery','public.civil_invite_reserve(uuid,uuid)','EXECUTE')
   or not has_function_privilege('civil_delivery','public.civil_invite_record(uuid,text,text)','EXECUTE') then raise exception 'delivery grant missing'; end if;
 if has_table_privilege('authenticated','civil_private.civil_invitations','SELECT') or has_table_privilege('authenticated','civil_private.civil_invite_attempts','SELECT') then raise exception 'private invitation table exposed'; end if;
end $g2$;

-- Access contract and activation. u7 starts unverified, so the database
-- refuses activation even with a real password hash.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',false);
do $acc$ begin
 if (select count(*) from public.civil_access())<>1 or (select "passwordReady" from public.civil_access())
   or (select "approvalState" from public.civil_access())<>'pending_activation' then raise exception 'access contract'; end if;
begin perform public.civil_activate(); raise exception 'unverified email activation accepted';
 exception when insufficient_privilege then null; end;
end $acc$;
reset role;
update auth.users set email_confirmed_at=now() where id='00000000-0000-4000-8000-000000000007';
set role authenticated;
do $act2$ declare r text; begin
 r:=public.civil_activate(null,'کاربر تازه');
 if r<>'client' then raise exception 'activation role'; end if;
end $act2$;
do $act3$ begin
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000007'
   and role='client' and enabled and password_ready and display_name='کاربر تازه') then raise exception 'activated state'; end if;
 if (select "approvalState" from public.civil_access())<>'active' then raise exception 'active state contract'; end if;
 begin perform public.civil_activate(); raise exception 'double activation accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $act3$;
do $admneg$ begin
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-000000000003',p_enabled=>false); raise exception 'non-admin profile change accepted';
 exception when insufficient_privilege then null; end;
end $admneg$;

-- Invitations: creation, deduplication, durable reservation, payload binding
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select set_config('civil.test.invite',public.civil_invite_create('expert3@example.test','expert','متخصص سوم')::text,false);
do $inv1$ begin
 begin perform public.civil_invite_create('expert3@example.test','expert'); raise exception 'duplicate invitation accepted';
 exception when unique_violation then null; end;
 begin perform public.civil_invite_create('bad-email','expert'); raise exception 'invalid email accepted';
 exception when invalid_parameter_value then null; end;
 begin perform public.civil_invite_create('expert3b@example.test','admin'); raise exception 'admin invitation accepted';
 exception when invalid_parameter_value then null; end;
 begin perform public.civil_invite_create('c1@example.test','expert'); raise exception 'existing account invitation accepted';
 exception when unique_violation then null; end;
end $inv1$;
do $invlist$ begin
 if (select count(*) from public.civil_invite_list())<>1 then raise exception 'invitation list'; end if;
end $invlist$;
-- Browsers, including an administrator JWT, cannot read tokens or drive delivery
do $invbrowser$ begin
 begin perform public.civil_invite_resolve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid);
  raise exception 'browser token resolution accepted';
 exception when insufficient_privilege then null; end;
end $invbrowser$;
set role authenticated;
-- A browser identity is not a member of the delivery role. (SET ROLE itself is
-- not a meaningful denial probe here because the fixture connects as the
-- postgres superuser; membership and EXECUTE are the real privileges.)
do $invrole$ begin
 if pg_has_role('authenticated','civil_delivery','MEMBER') then raise exception 'authenticated is a delivery member'; end if;
 if pg_has_role('anon','civil_delivery','MEMBER') then raise exception 'anon is a delivery member'; end if;
end $invrole$;
reset role;
-- Server-only delivery boundary
set role civil_delivery;
select set_config('civil.test.token',(select "token" from public.civil_invite_resolve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid)),false);
do $inv2$ declare op text; begin
 op:=public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid);
 if op !~ '^[A-Za-z0-9_-]{1,120}$' then raise exception 'operation id contract'; end if;
 perform set_config('civil.test.op',op,false);
 if public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid) is distinct from op then raise exception 'reservation durability'; end if;
end $inv2$;
reset role;
-- Payload binding: changing the intent after reservation is refused
update civil_private.civil_invitations set display_name='changed afterwards' where id=current_setting('civil.test.invite')::uuid;
set role civil_delivery;
do $invbind$ begin
 begin perform public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid);
  raise exception 'changed payload accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $invbind$;
reset role;
update civil_private.civil_invitations set display_name='متخصص سوم' where id=current_setting('civil.test.invite')::uuid;
set role civil_delivery;
select public.civil_invite_record('00000000-0000-4000-8000-000000000005',current_setting('civil.test.op'),'unknown');
select public.civil_invite_record('00000000-0000-4000-8000-000000000005',current_setting('civil.test.op'),'accepted');
do $inv3$ begin
 begin perform public.civil_invite_record('00000000-0000-4000-8000-000000000005',current_setting('civil.test.op'),'rejected'); raise exception 'final outcome overwrite accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin perform public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite')::uuid); raise exception 'resolved delivery re-sent';
 exception when object_not_in_prerequisite_state then null; end;
end $inv3$;
reset role;
-- Non-admin callers can neither invite nor list
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $inv4$ begin
 begin perform public.civil_invite_create('x@example.test','client'); raise exception 'client invitation accepted';
 exception when insufficient_privilege then null; end;
 begin perform * from public.civil_invite_list(); raise exception 'client invitation leak';
 exception when insufficient_privilege then null; end;
end $inv4$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $inv5$ begin
 if (select count(*) from public.civil_invite_list())<>1 then raise exception 'invitation list'; end if;
end $inv5$;
-- Cancelled invitation: never reserved, never elevates
select set_config('civil.test.invite2',public.civil_invite_create('client4@example.test','client',null)::text,false);
select public.civil_invite_cancel(current_setting('civil.test.invite2')::uuid);
set role civil_delivery;
do $inv7$ begin
 begin perform public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.invite2')::uuid); raise exception 'cancelled reservation accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $inv7$;
reset role;
-- Role elevation requires the invitation token, a verified email and the exact
-- bound address; consumption is single-use and experts wait for approval.
insert into auth.users(id,email,encrypted_password,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000008','expert3@example.test','scrypt$fixture',null);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000008',false);
do $inv8$ begin
 begin perform public.civil_activate(current_setting('civil.test.token')::uuid); raise exception 'unverified invitation activation accepted';
 exception when insufficient_privilege then null; end;
end $inv8$;
reset role;
update auth.users set email_confirmed_at=now() where id='00000000-0000-4000-8000-000000000008';
set role authenticated;
do $inv8b$ begin
 begin perform public.civil_activate('00000000-0000-4000-8000-00000000dead'::uuid); raise exception 'wrong token accepted';
 exception when insufficient_privilege then null; end;
end $inv8b$;
do $inv9$ declare r text; begin
 r:=public.civil_activate(current_setting('civil.test.token')::uuid);
 if r<>'expert' then raise exception 'invited role'; end if;
end $inv9$;
do $inv10$ begin
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000008'
   and role='expert' and password_ready and not enabled) then raise exception 'invited expert state'; end if;
 if (select "approvalState" from public.civil_access())<>'awaiting_approval' then raise exception 'awaiting approval contract'; end if;
 begin perform public.civil_activate(current_setting('civil.test.token')::uuid); raise exception 'reused invitation accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $inv10$;
reset role;
do $invaccepted$ begin
 if not exists(select 1 from civil_private.civil_invitations where id=current_setting('civil.test.invite')::uuid
   and state='accepted' and accepted_by='00000000-0000-4000-8000-000000000008') then raise exception 'invitation not consumed'; end if;
end $invaccepted$;
-- Token bound to another verified address cannot elevate
update auth.users set email_confirmed_at=now() where id='00000000-0000-4000-8000-00000000000c';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000c',false);
do $invmismatch$ begin
 begin perform public.civil_activate(current_setting('civil.test.token')::uuid); raise exception 'foreign token accepted';
 exception when invalid_parameter_value then null; end;
 if exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-00000000000c' and password_ready) then raise exception 'failed activation changed state'; end if;
end $invmismatch$;
reset role;
-- Expired invitation: cannot elevate, and no longer blocks a fresh invitation
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select set_config('civil.test.invite3',public.civil_invite_create('expert4@example.test','expert',null)::text,false);
reset role;
update civil_private.civil_invitations set expires_at=now()-interval '1 hour' where id=current_setting('civil.test.invite3')::uuid;
select set_config('civil.test.token3',(select token::text from civil_private.civil_invitations where id=current_setting('civil.test.invite3')::uuid),false);
insert into auth.users(id,email,encrypted_password,email_confirmed_at) values
 ('00000000-0000-4000-8000-00000000000a','expert4@example.test','scrypt$fixture',now());
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000a',false);
do $invexp$ begin
 begin perform public.civil_activate(current_setting('civil.test.token3')::uuid);
  raise exception 'expired invitation accepted';
 exception when object_not_in_prerequisite_state then null; end;
 if exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-00000000000a' and password_ready) then raise exception 'expired activation changed state'; end if;
end $invexp$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
-- Expiry sweep frees the unique pending-email slot for a fresh intent.
select set_config('civil.test.sweep',public.civil_invite_create('sweep@example.test','expert',null)::text,false);
reset role;
update civil_private.civil_invitations set expires_at=now()-interval '1 hour' where id=current_setting('civil.test.sweep')::uuid;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $invrenew$ begin
 if public.civil_invite_create('sweep@example.test','expert',null) is null then raise exception 'renewed invitation'; end if;
end $invrenew$;
-- Cancelled invitation for a verified address: no elevation, normal client path works
reset role;
select set_config('civil.test.token2',(select token::text from civil_private.civil_invitations where id=current_setting('civil.test.invite2')::uuid),false);
insert into auth.users(id,email,encrypted_password,email_confirmed_at) values
 ('00000000-0000-4000-8000-00000000000b','client4@example.test','scrypt$fixture',now());
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000b',false);
do $invcancel$ declare r text; begin
 begin perform public.civil_activate(current_setting('civil.test.token2')::uuid);
  raise exception 'cancelled invitation accepted';
 exception when object_not_in_prerequisite_state then null; end;
 r:=public.civil_activate();
 if r<>'client' then raise exception 'cancelled invite client path'; end if;
end $invcancel$;
reset role;
-- Administrator lifecycle: no self lockout, no escalation of unactivated accounts
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $adm1$ begin
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-000000000005',p_enabled=>false); raise exception 'self lockout accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-00000000000c',p_role=>'expert'); raise exception 'unactivated role change accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-00000000000c',p_enabled=>true); raise exception 'unactivated enable accepted';
 exception when object_not_in_prerequisite_state then null; end;
 if (select count(*) from public.civil_admin_users() u where u.role='admin')<>2 then raise exception 'admin user list'; end if;
 if not exists(select 1 from public.civil_admin_users() u where u.id='00000000-0000-4000-8000-000000000001' and u.email='c1@example.test' and pg_typeof(u.email)='text'::regtype) then raise exception 'admin email result type or value mismatch'; end if;
end $adm1$;
-- Expert directory: active clients see active experts only
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $dir1$ begin
 if not exists(select 1 from public.civil_expert_directory() d where d.id='00000000-0000-4000-8000-000000000003' and 'electric'=any(d.skills)) then raise exception 'directory missing expert'; end if;
 if exists(select 1 from public.civil_expert_directory() d where d.id='00000000-0000-4000-8000-000000000008') then raise exception 'directory exposed awaiting expert'; end if;
end $dir1$;
reset role;
update public.civil_profiles set enabled=false where id='00000000-0000-4000-8000-000000000004';
set role authenticated;
do $dir2$ begin
 if exists(select 1 from public.civil_expert_directory() d where d.id='00000000-0000-4000-8000-000000000004') then raise exception 'directory exposed disabled expert'; end if;
end $dir2$;
reset role;
update public.civil_profiles set enabled=true where id='00000000-0000-4000-8000-000000000004';

-- A live case for messaging and concurrency
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('civil.test.case2',public.civil_case_create('service','electric','concurrency case','synthetic description','Qeshm')::text,false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,0,'assign',p_expert=>'00000000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,1,'accept');
select public.civil_case_action(current_setting('civil.test.case2')::uuid,2,'quote',p_amount=>200000);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,3,'approve');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,4,'start');
select set_config('civil.test.rev','5',false);

-- Case messages: participant insert, cross-account rejection, server timestamp
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $msg1$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام کارفرما هنگام اجرا');
 insert into public.civil_case_messages(case_id,sender_id,body,created_at)
  values(v_id,(select auth.uid()),'مهر زمانی ساختگی','2000-01-01T00:00:00Z');
 if (select created_at from public.civil_case_messages where case_id=v_id and body='مهر زمانی ساختگی')
   < now()-interval '1 hour' then raise exception 'fabricated timestamp accepted'; end if;
end $msg1$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $msg1b$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پاسخ متخصص در پرونده');
end $msg1b$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $msg2$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,'00000000-0000-4000-8000-000000000002','تزریق'); raise exception 'cross-client message accepted';
 exception when insufficient_privilege then null; end;
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,'00000000-0000-4000-8000-000000000003','جعل فرستنده'); raise exception 'forged sender accepted';
 exception when insufficient_privilege then null; end;
end $msg2$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $msg3$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'غریبه'); raise exception 'unassigned specialist message accepted';
 exception when insufficient_privilege then null; end;
 if exists(select 1 from public.civil_case_messages) then raise exception 'unassigned specialist message leak'; end if;
end $msg3$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $msg4$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 if exists(select 1 from public.civil_case_messages where case_id=v_id) then raise exception 'case message leak'; end if;
end $msg4$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $msg5$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 if (select count(*) from public.civil_case_messages where case_id=v_id)<>3 then raise exception 'admin message read'; end if;
end $msg5$;

-- Direct conversations: client starts, expert replies, admin read-only
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $dm1$ begin
 insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','پیام کارفرما');
 insert into public.civil_direct_messages(client_id,expert_id,sender_id,body,created_at)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','زمان ساختگی','2000-01-01T00:00:00Z');
 if (select created_at from public.civil_direct_messages where body='زمان ساختگی')<now()-interval '1 hour' then raise exception 'direct fabricated timestamp'; end if;
end $dm1$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $dm2$ begin
 insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','پاسخ متخصص');
 begin insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','گفتگوی ناخواسته');
  raise exception 'expert-initiated conversation accepted';
 exception when insufficient_privilege then null; end;
end $dm2$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $dm2b$ begin
 begin insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000004','پاسخ بی‌گفتگو');
  raise exception 'reply without client message accepted';
 exception when insufficient_privilege then null; end;
end $dm2b$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $dm3$ begin
 begin insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','تزریق');
  raise exception 'cross-thread insert accepted';
 exception when insufficient_privilege then null; end;
 if exists(select 1 from public.civil_direct_messages) then raise exception 'direct message leak'; end if;
end $dm3$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $dm4$ begin
 if (select count(*) from public.civil_direct_messages)<>3 then raise exception 'admin direct read'; end if;
 begin insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000005','مدیر');
  raise exception 'admin direct post accepted';
 exception when insufficient_privilege then null; end;
end $dm4$;
reset role;
update public.civil_profiles set enabled=false where id='00000000-0000-4000-8000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $dm5$ begin
 begin insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','متخصص غیرفعال');
  raise exception 'disabled expert reply accepted';
 exception when insufficient_privilege then null; end;
 if exists(select 1 from public.civil_direct_messages) then raise exception 'disabled expert read'; end if;
end $dm5$;
reset role;
update public.civil_profiles set enabled=true where id='00000000-0000-4000-8000-000000000003';

-- Real concurrent sessions as authenticated (not superuser): one stale write
-- is rejected with 40001 while the other commits.
reset role;
create extension if not exists dblink;
select dblink_connect('c','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
select dblink_exec('c','set role authenticated');
select dblink_exec('c',format('set request.jwt.claim.sub = %L','00000000-0000-4000-8000-000000000003'));
begin;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,current_setting('civil.test.rev')::integer,'report',p_note=>'concurrent report');
do $snd$ declare s integer; begin
 s:=dblink_send_query('c',format('select public.civil_case_action(%L::uuid,%s::integer,''submit'',p_note=>''concurrent submit'')',current_setting('civil.test.case2'),current_setting('civil.test.rev')));
 if s<>1 then raise exception 'concurrent send not started'; end if;
end $snd$;
select pg_sleep(1);
commit;
reset role;
do $cc$ begin
 begin
  perform * from dblink_get_result('c') as t(rev integer);
  raise exception 'concurrent stale write accepted';
 exception when others then
  if sqlstate<>'40001' then raise; end if;
 end;
end $cc$;
select dblink_disconnect('c');
select set_config('civil.test.rev','6',false);
-- Recovery: the next well-formed attempt succeeds and the audit trail stays complete
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('civil.test.rev',public.civil_case_action(current_setting('civil.test.case2')::uuid,current_setting('civil.test.rev')::integer,'submit',p_note=>'recovered handover')::text,false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('civil.test.rev',public.civil_case_action(current_setting('civil.test.case2')::uuid,current_setting('civil.test.rev')::integer,'confirm')::text,false);
do $rcv$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 if not exists(select 1 from public.civil_cases where id=v_id and status='done' and revision=8) then raise exception 'concurrent recovery state'; end if;
 if (select count(*) from public.civil_case_events where case_id=v_id)<>9 then raise exception 'concurrent event count'; end if;
 if (select count(*) from public.civil_case_messages where case_id=v_id)<>3 then raise exception 'concurrent message count'; end if;
end $rcv$;
do $msgdone$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام پس از تحویل'); raise exception 'message after handover accepted';
 exception when insufficient_privilege then null; end;
end $msgdone$;
do $msgdone2$ declare v_id uuid:=current_setting('civil.test.case')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام پس از تحویل'); raise exception 'message after handover accepted';
 exception when insufficient_privilege then null; end;
end $msgdone2$;

-- Message/close ordering: a message committed under the case share lock is
-- preserved, and a concurrent confirm waits instead of overtaking it.
reset role;
update public.civil_profiles set enabled=true where id='00000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('civil.test.case3',public.civil_case_create('service','electric','ordering case','synthetic description','Qeshm')::text,false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select public.civil_case_action(current_setting('civil.test.case3')::uuid,0,'assign',p_expert=>'00000000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case3')::uuid,1,'accept');
select public.civil_case_action(current_setting('civil.test.case3')::uuid,2,'quote',p_amount=>100);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.civil_case_action(current_setting('civil.test.case3')::uuid,3,'approve');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case3')::uuid,4,'start');
select public.civil_case_action(current_setting('civil.test.case3')::uuid,5,'submit',p_note=>'ready');
reset role;
select dblink_connect('o','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
select dblink_exec('o','set role authenticated');
select dblink_exec('o',format('set request.jwt.claim.sub = %L','00000000-0000-4000-8000-000000000001'));
begin;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.civil_case_messages(case_id,sender_id,body)
 values(current_setting('civil.test.case3')::uuid,(select auth.uid()),'پیام پیش از تحویل');
do $snd2$ declare s integer; begin
 s:=dblink_send_query('o',format('select public.civil_case_action(%L::uuid,6,''confirm'')',current_setting('civil.test.case3')));
 if s<>1 then raise exception 'ordering send not started'; end if;
end $snd2$;
select pg_sleep(1);
commit;
reset role;
do $ord$ declare v integer; begin
 select t.rev into v from dblink_get_result('o') as t(rev integer);
 if v<>7 then raise exception 'ordering confirm revision'; end if;
 perform dblink_disconnect('o');
 if not exists(select 1 from public.civil_cases where id=current_setting('civil.test.case3')::uuid and status='done' and revision=7) then raise exception 'ordering final state'; end if;
 if not exists(select 1 from public.civil_case_messages where case_id=current_setting('civil.test.case3')::uuid and body='پیام پیش از تحویل') then raise exception 'ordering message lost'; end if;
end $ord$;

-- Concurrent reservation durability, server-only role on both sessions
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select set_config('civil.test.inv5',public.civil_invite_create('expert5@example.test','expert',null)::text,false);
reset role;
select dblink_connect('d','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
select dblink_exec('d','set role civil_delivery');
set role civil_delivery;
begin;
select set_config('civil.test.op4',public.civil_invite_reserve('00000000-0000-4000-8000-000000000005',current_setting('civil.test.inv5')::uuid),false);
do $snd3$ declare s integer; begin
 s:=dblink_send_query('d',format('select public.civil_invite_reserve(%L::uuid,%L::uuid)','00000000-0000-4000-8000-000000000005',current_setting('civil.test.inv5')));
 if s<>1 then raise exception 'reservation send not started'; end if;
end $snd3$;
select pg_sleep(1);
commit;
do $rr$ declare v text; begin
 select t.op into v from dblink_get_result('d') as t(op text);
 perform dblink_disconnect('d');
 if v is distinct from current_setting('civil.test.op4') then raise exception 'reservation durability under concurrency'; end if;
end $rr$;
reset role;

-- Concurrent administrator demotions: the advisory lock keeps one active admin
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
reset role;
select dblink_connect('e','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
select dblink_exec('e','set role authenticated');
select dblink_exec('e',format('set request.jwt.claim.sub = %L','00000000-0000-4000-8000-000000000009'));
begin;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select public.civil_admin_profile('00000000-0000-4000-8000-000000000009',p_role=>'client');
do $snd4$ declare s integer; begin
 s:=dblink_send_query('e',format('do $r$ begin perform public.civil_admin_profile(%L,''client''); end $r$;','00000000-0000-4000-8000-000000000005'));
 if s<>1 then raise exception 'admin send not started'; end if;
end $snd4$;
select pg_sleep(1);
commit;
reset role;
do $admconc$ begin
 begin
  perform * from dblink_get_result('e') as t(x integer);
  raise exception 'concurrent admin demotion accepted';
 exception when others then
  if sqlstate not in ('42501','55000') then raise; end if;
 end;
end $admconc$;
select dblink_disconnect('e');
reset role;
do $admfinal$ begin
 if (select count(*) from public.civil_profiles where role='admin' and enabled and password_ready)<>1 then raise exception 'admin race left wrong admin count'; end if;
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000005' and role='admin' and enabled) then raise exception 'admin race lost the wrong admin'; end if;
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000009' and role='client') then raise exception 'admin race did not demote'; end if;
end $admfinal$;

-- Storage policy logic on the synthetic fixture: strict paths, owner/participant
-- scoping and no anonymous access. This is policy evaluation, not the Storage API.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('civil.test.case4',public.civil_case_create('service','electric','storage case','synthetic description','Qeshm')::text,false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select public.civil_case_action(current_setting('civil.test.case4')::uuid,0,'assign',p_expert=>'00000000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $st1$ declare v_case uuid:=current_setting('civil.test.case4')::uuid; begin
 insert into storage.objects(bucket_id,name,owner) values('civil-media','avatar/00000000-0000-4000-8000-000000000001/me.png','00000000-0000-4000-8000-000000000001');
 insert into storage.objects(bucket_id,name,owner) values('civil-media','case/'||v_case||'/photo.png','00000000-0000-4000-8000-000000000001');
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','avatar/00000000-0000-4000-8000-000000000002/x.png','00000000-0000-4000-8000-000000000001');
  raise exception 'foreign avatar accepted';
 exception when insufficient_privilege then null; end;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','avatar/00000000-0000-4000-8000-000000000001/../case/'||v_case||'/x.png','00000000-0000-4000-8000-000000000001');
  raise exception 'traversal path accepted';
 exception when insufficient_privilege then null; end;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','case/'||v_case||'/../escape.png','00000000-0000-4000-8000-000000000001');
  raise exception 'case traversal accepted';
 exception when insufficient_privilege then null; end;
end $st1$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $st2$ declare v_case uuid:=current_setting('civil.test.case4')::uuid; begin
 if exists(select 1 from storage.objects) then raise exception 'storage leak to other client'; end if;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','case/'||v_case||'/foreign.png','00000000-0000-4000-8000-000000000002');
  raise exception 'foreign case upload accepted';
 exception when insufficient_privilege then null; end;
end $st2$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $st3$ begin
 if (select count(*) from storage.objects)<>1 then raise exception 'participant storage read'; end if;
end $st3$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $st4$ begin
 if (select count(*) from storage.objects)<>2 then raise exception 'admin storage read'; end if;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','unscoped.png',(select auth.uid()));
  raise exception 'administrator malformed path accepted';
 exception when insufficient_privilege then null; end;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','case/'||current_setting('civil.test.case3')||'/closed.png',(select auth.uid()));
  raise exception 'administrator closed-case upload accepted';
 exception when insufficient_privilege then null; end;
end $st4$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000c',false);
do $st5$ begin
 if exists(select 1 from storage.objects) then raise exception 'pending storage read'; end if;
 begin insert into storage.objects(bucket_id,name,owner) values('civil-media','avatar/00000000-0000-4000-8000-00000000000c/x.png','00000000-0000-4000-8000-00000000000c');
  raise exception 'pending avatar upload accepted';
 exception when insufficient_privilege then null; end;
end $st5$;
reset role;
set role anon;
do $st6$ begin
 begin perform 1 from storage.objects limit 1; raise exception 'anonymous storage read';
 exception when insufficient_privilege then null; end;
end $st6$;
reset role;

-- Guarded Realtime publication and fixture marker
do $rt$ begin
 if (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename in ('civil_cases','civil_case_messages','civil_direct_messages'))<>3 then
  raise exception 'realtime publication membership';
 end if;
 if to_regclass('public.fixture_marker') is null then raise exception 'fixture marker missing'; end if;
end $rt$;

reset role;
select 'PASS CIVIL disposable PostgreSQL: grants, RLS, lifecycle, stale revision, audit, identity provisioning, verified-email activation, server-only invitation delivery, payload binding, invitation expiry/cancellation, direct-message roles, message guards, ordering, storage policy logic, authenticated concurrency';
