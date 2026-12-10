import React from 'react';
import {createClient} from '@supabase/supabase-js';
import {readCloudConfig} from './lib/cloud/config.js';
import {createCloudPortal} from './views/cloud-portal.js';
import {parseAccountLink,cleanAccountUrl} from './lib/auth/account.js';
import './cloud.css';
const config=readCloudConfig(import.meta.env.VITE_CIVIL_API_URL,import.meta.env.VITE_CIVIL_PUBLIC_KEY);
// Keep credentials in session memory. Parse explicit one-time links and remove
// them from the address bar before the SDK or portal initiates network calls.
const link=parseAccountLink(window.location.href);
if(window.location.search||window.location.hash)history.replaceState(null,'',cleanAccountUrl(window.location.href));
const client=createClient(config.url,config.key,{auth:{storageKey:'civil.cloud.session.v1',persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
export const CloudEntry=createCloudPortal(React,client,link,{inviteSendEnabled:import.meta.env.VITE_CIVIL_INVITE_SEND==='1'});
