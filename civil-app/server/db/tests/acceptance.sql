-- Runs in disposable PostgreSQL only. No real Auth or PostgREST involved.
insert into auth.users(id) select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,6)i;
insert into public.civil_profiles(id,role,display_name,enabled,password_ready) values
 ('00000000-0000-4000-8000-000000000001','client','client 1',true,true),
 ('00000000-0000-4000-8000-000000000002','client','client 2',true,true),
 ('00000000-0000-4000-8000-000000000003','expert','expert 1',true,true),
 ('00000000-0000-4000-8000-000000000004','expert','expert 2',true,true),
 ('00000000-0000-4000-8000-000000000005','admin','admin',true,true),
 ('00000000-0000-4000-8000-000000000006','client','pending',true,false);
insert into public.civil_expert_skills values ('00000000-0000-4000-8000-000000000003','electric'),('00000000-0000-4000-8000-000000000004','plumbing');
do $$ begin
 if has_table_privilege('anon','public.civil_cases','SELECT') or has_function_privilege('anon','public.civil_case_create(text,text,text,text,text,date,bigint,uuid)','EXECUTE') then raise exception 'anonymous grant'; end if;
 if has_table_privilege('authenticated','public.civil_profiles','UPDATE') or has_table_privilege('authenticated','public.civil_case_events','INSERT') or has_table_privilege('authenticated','public.civil_cases','UPDATE') then raise exception 'direct mutation grant'; end if;
 if (select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'civil_%' and relkind='r' and relrowsecurity)<>5 then raise exception 'missing RLS'; end if;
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
select 'PASS CIVIL disposable PostgreSQL schema, grants, RLS, lifecycle, stale revision, audit';
