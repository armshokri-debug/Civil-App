// Run on a trusted host behind the CIVIL HTTPS reverse proxy, never Vite.
// Disabled by default. No secrets in CLI flags, logs, browser builds or repo.
import {createServer} from 'node:http';
import {createInviteAdmission} from './core/invite-admission.js';
import {createClient} from '@supabase/supabase-js';
import {createInviteService,createInviteHttpHandler} from './core/invite-service.js';
const e=process.env;
if(e.CIVIL_INVITE_SEND_ENABLED!=='1')throw Error('CIVIL invitation sending disabled');
for(const name of ['CIVIL_APP_URL','CIVIL_SUPABASE_URL','CIVIL_SUPABASE_PUBLIC_KEY','CIVIL_SUPABASE_SERVICE_KEY','CIVIL_RESEND_KEY','CIVIL_MAIL_FROM'])if(!e[name])throw Error('Missing '+name);
const app=new URL(e.CIVIL_APP_URL),api=new URL(e.CIVIL_SUPABASE_URL);
if(app.protocol!=='https:'||app.username||app.password||app.search||app.hash||api.protocol!=='https:'||api.username||api.password||api.search||api.hash||api.pathname!=='/'||e.CIVIL_SUPABASE_PUBLIC_KEY===e.CIVIL_SUPABASE_SERVICE_KEY)throw Error('Invalid trusted deployment configuration');
const client=key=>createClient(api.origin,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,redirect:'error',signal:init?.signal||AbortSignal.timeout(15000)})}});
const service=createInviteService({authClient:client(e.CIVIL_SUPABASE_PUBLIC_KEY),deliveryClient:client(e.CIVIL_SUPABASE_SERVICE_KEY),appUrl:app.href,mailConfig:{enabled:true,apiKey:e.CIVIL_RESEND_KEY,from:e.CIVIL_MAIL_FROM,fetchImpl:fetch}});
const handler=createInviteHttpHandler({service,origin:app.origin});
const port=Number(e.CIVIL_INVITE_PORT||8787);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid invitation service port');
const admit=createInviteAdmission(handler);
const server=createServer((req,res)=>admit(req,res).catch(()=>{if(!res.headersSent)res.writeHead(500,{'Cache-Control':'no-store'});res.end();}));
server.requestTimeout=30000;server.headersTimeout=10000;
server.listen(port,'127.0.0.1',()=>console.log('CIVIL invitation service listening on loopback'));
