import React from 'react';
import {createClient} from '@supabase/supabase-js';
import {readCloudConfig} from './lib/cloud/config.js';
import {createCloudPortal} from './views/cloud-portal.js';
import './cloud.css';
const config=readCloudConfig(import.meta.env.VITE_CIVIL_API_URL,import.meta.env.VITE_CIVIL_PUBLIC_KEY);
// Keep preview credentials session-memory only and do not consume callback URLs
// until the invitation/recovery UI is implemented and accepted.
const client=createClient(config.url,config.key,{auth:{storageKey:'civil.cloud.session.v1',persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
export const CloudEntry=createCloudPortal(React,client);
