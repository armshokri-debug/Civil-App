-- Runs in disposable PostgreSQL only. No real Auth or PostgREST involved.
insert into auth.users(id) select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,6)i;
insert into public.civil_profiles(id,role,display_name,enabled,password_ready) values
 ('00000000-0000-4000-8000-000000000001','client','client 1',true,true),
 ('00000000-0000-4000-8000-000000000002','client','client 2',true,true),
 ('00000000-0000-4000-8000-000000000003','expert','expert 1',true,true),
 ('00000000-0000-4000-8000-000000000004','expert','expert 2',true,true),
 ('00000000-0000-4000-8000-000000000005','admin','admin',true,true),
 ('00000000-0000-4000-8000-000000000006','client','pending',true,false)
on conflict (id) do update set role=excluded.role,display_name=excluded.display_name,
 enabled=excluded.enabled,password_ready=excluded.password_ready;
insert into public.civil_expert_skills values ('00000000-0000-4000-8000-000000000003','electric'),('00000000-0000-4000-8000-000000000004','plumbing');
do $$ begin
 if has_table_privilege('anon','public.civil_cases','SELECT') or has_function_privilege('anon','public.civil_case_create(text,text,text,text,text,date,bigint,uuid)','EXECUTE') then raise exception 'anonymous grant'; end if;
 if has_table_privilege('authenticated','public.civil_profiles','UPDATE') or has_table_privilege('authenticated','public.civil_case_events','INSERT') or has_table_privilege('authenticated','public.civil_cases','UPDATE') then raise exception 'direct mutation grant'; end if;
 if (select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'civil_%' and relkind='r' and relrowsecurity)<>7 then raise exception 'missing RLS'; end if;
end $$;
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
-- Part 2 acceptance: identity, invitations, messaging and concurrency.
-- Synthetic identities only; no real Supabase project, JWT or HTTP.
-- =====================================================================
do $g2$ begin
 if has_table_privilege('anon','public.civil_case_messages','SELECT') or has_table_privilege('anon','public.civil_direct_messages','SELECT') then raise exception 'anonymous message grant'; end if;
 if has_table_privilege('authenticated','public.civil_case_messages','UPDATE') or has_table_privilege('authenticated','public.civil_case_messages','DELETE') or has_table_privilege('authenticated','public.civil_direct_messages','UPDATE') or has_table_privilege('authenticated','public.civil_direct_messages','DELETE') then raise exception 'message mutation grant'; end if;
 if has_function_privilege('anon','public.civil_access()','EXECUTE') or has_function_privilege('anon','public.civil_invite_create(text,text,text)','EXECUTE') or has_function_privilege('anon','public.civil_activate(uuid,text)','EXECUTE') then raise exception 'anonymous part2 grant'; end if;
end $g2$;

-- Server-owned provisioning on verified identity creation
insert into auth.users(id,email,encrypted_password,raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000007','newcomer@example.com','','{"display_name":"کاربر تازه"}');
do $prov$ begin
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000007' and role='client' and not enabled and not password_ready)
    or (select count(*) from public.civil_profiles)<>7 then raise exception 'provisioning'; end if;
end $prov$;

-- Access contract for src/lib/auth/session-gate.js: exactly the caller's own row
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',false);
do $acc$ begin
 if (select count(*) from public.civil_access())<>1 or (select "passwordReady" from public.civil_access()) then raise exception 'access contract'; end if;
end $acc$;
-- Activation requires a completed auth signup (real password present)
do $act1$ begin
 begin perform public.civil_activate(); raise exception 'activation without password accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $act1$;
reset role;
update auth.users set encrypted_password='scrypt$fixture' where id='00000000-0000-4000-8000-000000000007';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',false);
do $act2$ declare r text; begin
 r:=public.civil_activate();
 if r<>'client' then raise exception 'activation role'; end if;
end $act2$;
do $act3$ begin
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000007' and role='client' and enabled and password_ready) then raise exception 'activated state'; end if;
 begin perform public.civil_activate(); raise exception 'double activation accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $act3$;
-- Role control is server-side only
do $admneg$ begin
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-000000000003',p_enabled=>false); raise exception 'non-admin profile change accepted';
 exception when insufficient_privilege then null; end;
end $admneg$;

-- Invitations: creation, deduplication, durable reservation, immutable outcomes
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select set_config('civil.test.invite',public.civil_invite_create('expert3@example.com','expert','متخصص سوم')::text,false);
do $inv1$ begin
 begin perform public.civil_invite_create('expert3@example.com','expert'); raise exception 'duplicate invitation accepted';
 exception when unique_violation then null; end;
 begin perform public.civil_invite_create('bad-email','expert'); raise exception 'invalid email accepted';
 exception when invalid_parameter_value then null; end;
 begin perform public.civil_invite_create('expert3b@example.com','admin'); raise exception 'admin invitation accepted';
 exception when invalid_parameter_value then null; end;
end $inv1$;
select set_config('civil.test.token',(select "token" from public.civil_invite_resolve(current_setting('civil.test.invite')::uuid))::text,false);
do $inv2$ declare op text; begin
 op:=public.civil_invite_reserve(current_setting('civil.test.invite')::uuid);
 if op !~ '^[A-Za-z0-9_-]{1,120}$' then raise exception 'operation id contract'; end if;
 perform set_config('civil.test.op',op,false);
 if public.civil_invite_reserve(current_setting('civil.test.invite')::uuid) is distinct from op then raise exception 'reservation durability'; end if;
end $inv2$;
perform public.civil_invite_record(current_setting('civil.test.op'),'unknown');
perform public.civil_invite_record(current_setting('civil.test.op'),'accepted');
do $inv3$ begin
 begin perform public.civil_invite_record(current_setting('civil.test.op'),'rejected'); raise exception 'final outcome overwrite accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin perform public.civil_invite_reserve(current_setting('civil.test.invite')::uuid); raise exception 'resolved delivery re-sent';
 exception when object_not_in_prerequisite_state then null; end;
end $inv3$;
-- Non-admin callers can neither invite nor resolve
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $inv4$ begin
 begin perform public.civil_invite_create('x@example.com','client'); raise exception 'client invitation accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.civil_invite_reserve(current_setting('civil.test.invite')::uuid); raise exception 'client reservation accepted';
 exception when insufficient_privilege then null; end;
 if (select count(*) from public.civil_invite_list())<>0 then raise exception 'client invitation leak'; end if;
end $inv4$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $inv5$ begin
 if (select count(*) from public.civil_invite_list())<>1 then raise exception 'invitation list'; end if;
end $inv5$;
do $inv6$ begin
 begin perform * from public.civil_invite_list() l where l."token" is not null; raise exception 'invitation token exposed';
 exception when undefined_column then null; end;
end $inv6$;
select set_config('civil.test.invite2',public.civil_invite_create('expert4@example.com','expert',null)::text,false);
select set_config('civil.test.op2',public.civil_invite_reserve(current_setting('civil.test.invite2')::uuid),false);
perform public.civil_invite_cancel(current_setting('civil.test.invite2')::uuid);
do $inv7$ begin
 begin perform public.civil_invite_reserve(current_setting('civil.test.invite2')::uuid); raise exception 'cancelled reservation accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $inv7$;
-- Role elevation requires the invitation token; consumption is single-use
reset role;
insert into auth.users(id,email,encrypted_password,raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000008','expert3@example.com','scrypt$fixture','{}');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000008',false);
do $inv8$ begin
 begin perform public.civil_activate(); raise exception 'activation without token accepted';
 exception when insufficient_privilege then null; end;
end $inv8$;
do $inv9$ declare r text; begin
 r:=public.civil_activate(current_setting('civil.test.token')::uuid);
 if r<>'expert' then raise exception 'invited role'; end if;
end $inv9$;
do $inv10$ begin
 if not exists(select 1 from public.civil_profiles where id='00000000-0000-4000-8000-000000000008' and role='expert' and password_ready and not enabled) then raise exception 'invited expert state'; end if;
end $inv10$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
perform public.civil_admin_profile('00000000-0000-4000-8000-000000000008',p_enabled=>true);
do $inv11$ begin
 begin perform public.civil_admin_profile('00000000-0000-4000-8000-000000000005',p_enabled=>false); raise exception 'self lockout accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $inv11$;
do $inv12$ begin
 begin perform public.civil_invite_create('expert3@example.com','expert'); raise exception 'existing account invitation accepted';
 exception when unique_violation then null; end;
end $inv12$;

-- A live case for messaging and concurrency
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

-- Case messages: participant insert, cross-account rejection, scoped reads
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $msg1$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام کارفرما هنگام اجرا');
end $msg1$;
do $msg2$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,'00000000-0000-4000-8000-000000000002','تزریق'); raise exception 'cross-client message accepted';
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
 if (select count(*) from public.civil_case_messages where case_id=v_id)<>1 then raise exception 'admin message read'; end if;
end $msg5$;

-- Direct conversations: participant authorship, cross-thread rejection
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $dm1$ begin
 insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
 values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','پیام کارفرما');
end $dm1$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $dm2$ begin
 insert into public.civil_direct_messages(client_id,expert_id,sender_id,body)
 values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','پاسخ متخصص');
end $dm2$;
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
 if (select count(*) from public.civil_direct_messages)<>2 then raise exception 'admin direct read'; end if;
end $dm4$;

-- Concurrent stale-write rejection and recovery on the live case
reset role;
create extension if not exists dblink;
select dblink_connect('c','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
begin;
select set_config('civil.test.prev',current_setting('civil.test.rev'),false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select public.civil_case_action(current_setting('civil.test.case2')::uuid,current_setting('civil.test.prev')::integer,'report',p_note=>'concurrent report');
select dblink_send_query('c',format('do $r$ begin perform set_config(''request.jwt.claim.sub'',''00000000-0000-4000-8000-000000000003'',false); perform public.civil_case_action(%L::uuid,%s::integer,''submit'',p_note=>''concurrent submit''); end $r$;',current_setting('civil.test.case2'),current_setting('civil.test.prev')));
select pg_sleep(2);
commit;
do $cc$ begin
 begin
  perform * from dblink_get_result('c') as t(rev integer);
  perform dblink_disconnect('c');
  raise exception 'concurrent stale write accepted';
 exception when others then
  perform dblink_disconnect('c');
  if sqlstate<>'40001' then raise; end if;
 end;
end $cc$;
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
 if (select count(*) from public.civil_case_messages where case_id=v_id)<>1 then raise exception 'concurrent message count'; end if;
end $rcv$;
-- Messaging closes at handover on both cases
do $msgdone$ declare v_id uuid:=current_setting('civil.test.case2')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام پس از تحویل'); raise exception 'message after handover accepted';
 exception when insufficient_privilege then null; end;
end $msgdone$;
do $msgdone2$ declare v_id uuid:=current_setting('civil.test.case')::uuid; begin
 begin insert into public.civil_case_messages(case_id,sender_id,body) values(v_id,(select auth.uid()),'پیام پس از تحویل'); raise exception 'message after handover accepted';
 exception when insufficient_privilege then null; end;
end $msgdone2$;

-- Reservation durability under concurrent admin sessions
reset role;
select dblink_connect('c2','host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select set_config('civil.test.inv3',public.civil_invite_create('expert5@example.com','expert',null)::text,false);
begin;
select set_config('civil.test.op3',public.civil_invite_reserve(current_setting('civil.test.inv3')::uuid),false);
select dblink_send_query('c2','do $r2$ begin perform set_config(''request.jwt.claim.sub'',''00000000-0000-4000-8000-000000000005'',false); end $r2$;');
do $rw$ begin perform * from dblink_get_result('c2') as t(x text); end $rw$;
select dblink_send_query('c2',format('select public.civil_invite_reserve(%L::uuid);',current_setting('civil.test.inv3')));
select pg_sleep(2);
commit;
do $rr$ declare v text; begin
 select t.op into v from dblink_get_result('c2') as t(op text);
 perform dblink_disconnect('c2');
 if v is distinct from current_setting('civil.test.op3') then raise exception 'reservation durability under concurrency'; end if;
end $rr$;
reset role;
select 'PASS CIVIL disposable PostgreSQL: grants, RLS, lifecycle, stale revision, audit, identity provisioning, activation, invitations, messaging isolation, concurrent stale-write rejection, reservation durability';
