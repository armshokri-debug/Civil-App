import {defineConfig,loadEnv} from 'vite';
import {readCloudConfig} from './src/lib/cloud/config.js';
export default defineConfig(({mode})=>{
  const server={host:'0.0.0.0',port:3000,allowedHosts:true};
  if(mode!=='cloud')return {server};
  const env=loadEnv(mode,process.cwd(),'VITE_CIVIL_');
  readCloudConfig(env.VITE_CIVIL_API_URL,env.VITE_CIVIL_PUBLIC_KEY);
  return {server,build:{outDir:'dist-cloud'}};
});
