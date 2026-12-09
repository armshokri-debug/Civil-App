'use strict';
// Shared isolated-restore acceptance for CIVIL encrypted bundles: semantic
// schema/authorization inventories, row fingerprints, cross-account denial,
// recovered Storage object verification and source invariance. A drill runs
// only against a disposable, operator-supplied target; no URL, remote host
// or production credential is accepted here. Report only fixed phases and
// inventory categories, never row contents or SQL dump text.
const crypto=require('node:crypto');
const {unpackStorage,assertObjectPath}=require('./backup-storage.cjs');

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Database/Storage consistency: every recovered object must live in the
// case/avatar namespace and reference a case or profile that still exists in
// the restored database — no orphaned objects, no foreign namespaces.
function verifyStorageConsistency({paths,caseIds=[],profileIds=[]}){
  if(!Array.isArray(paths))throw Error('Invalid Storage consistency facts');
  const cases=new Set(caseIds),profiles=new Set(profileIds);
  for(const objectPath of paths){
    const segments=assertObjectPath(objectPath);
    const [kind,owner]=segments;
    if(kind!=='case'&&kind!=='avatar')throw Error('Unexpected Storage object outside the case/avatar namespace');
    if(!UUID.test(owner))throw Error('Storage object owner is not a case or profile identifier');
    const owners=kind==='case'?cases:profiles;
    if(!owners.has(owner))throw Error('Storage object references a missing database owner');
  }
  return {checked:paths.length};
}

// Include every application-owned relation, not a hard-coded list that can
// silently omit newly integrated message/invitation tables. Fixture only.
const tables=(query,db)=>JSON.parse(query(db,`select coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,format('%I.%I',n.nspname,c.relname)) order by n.nspname,c.relname),'[]')::text
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and (n.nspname in ('auth','civil_private','storage') or (n.nspname='public' and (left(c.relname,6)='civil_' or c.relname='fixture_marker')))`));

const fingerprint=(query,db)=>Object.fromEntries(tables(query,db).map(([namespace,name,qualified])=>{
 // Identifiers are quoted by PostgreSQL's format(), not concatenated from
 // user input. Do not print row data or SQL dump content into logs.
 const rows=query(db,`select coalesce(jsonb_agg(v order by v::text collate "C"),'[]')::text from (select to_jsonb(t) v from ${qualified} t) q`);
 return [namespace+'.'+name,crypto.createHash('sha256').update(rows).digest('hex')];
}));

const schema=(query,db)=>JSON.parse(query(db,`with rel as (
 select c.oid,n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl,c.relowner
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and (n.nspname in ('auth','civil_private','storage') or (n.nspname='public' and (left(c.relname,6)='civil_' or c.relname='fixture_marker')))
)
select jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_array(nspname,relname,relkind,relrowsecurity,relforcerowsecurity,relowner,(select coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]') from aclexplode(nullif(coalesce(relacl,acldefault('r',relowner)),'{}'::aclitem[])) a)) order by nspname,relname) from rel),
 'columns',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid),(select coalesce(jsonb_agg(jsonb_build_array(g.grantor,g.grantee,g.privilege_type,g.is_grantable) order by g.grantor,g.grantee,g.privilege_type,g.is_grantable),'[]') from aclexplode(nullif(a.attacl,'{}'::aclitem[])) g)) order by r.nspname,r.relname,a.attnum) from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum),
 'constraints',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) order by r.nspname,r.relname,c.conname) from rel r join pg_constraint c on c.conrelid=r.oid),
 'indexes',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,i.relname,pg_get_indexdef(i.oid)) order by r.nspname,r.relname,i.relname) from rel r join pg_index x on x.indrelid=r.oid join pg_class i on i.oid=x.indexrelid),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p join rel r on p.schemaname=r.nspname and p.tablename=r.relname),
 'triggers',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)) order by r.nspname,r.relname,t.tgname) from rel r join pg_trigger t on t.tgrelid=r.oid and not t.tgisinternal),
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),p.prosecdef,p.proconfig,p.proowner,(select coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]') from aclexplode(nullif(coalesce(p.proacl,acldefault('f',p.proowner)),'{}'::aclitem[])) a),pg_get_functiondef(p.oid)) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind in ('f','p') and (n.nspname='civil_private' or (n.nspname='public' and left(p.proname,6)='civil_') or n.nspname='auth')),
 'publication',(select jsonb_agg(to_jsonb(p) order by pubname,schemaname,tablename) from pg_publication_tables p join rel r on p.schemaname=r.nspname and p.tablename=r.relname)
)::text`));

// Compare semantic ACL entries, including ownership, not incidental ACL array order.
function compareInventory(actual,expected,label){
 const keys=[...new Set([...Object.keys(actual),...Object.keys(expected)])];
 const different=keys.filter(k=>JSON.stringify(actual[k])!==JSON.stringify(expected[k]));
 if(different.length){
  console.error('CIVIL restore '+label+' mismatch in '+different.map(k=>/^[a-zA-Z0-9_.-]+$/.test(k)?k:'invalid-key').join(', '));
  throw Error('inventory_mismatch');
 }
}

const checkAuthorization=(query,target)=>{
 const denied=query(target,`set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false); select count(*) from public.civil_cases where client_id is distinct from auth.uid();`);
 if(denied.split('\n').at(-1)!=='0')throw Error('cross-account policy failed after restore');
 return 'cross-account denial verified';
};

async function verifyStorageComponent(packedFile,destination,{expectedPaths}={}){
 const result=await unpackStorage(packedFile,destination,{expectedPaths});
 return {objects:result.objects,paths:Array.isArray(expectedPaths)?expectedPaths.length:result.objects};
}

module.exports={tables,fingerprint,schema,compareInventory,checkAuthorization,verifyStorageComponent,verifyStorageConsistency};
