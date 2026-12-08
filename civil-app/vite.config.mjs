import {defineConfig,loadEnv} from 'vite';
import {readCloudConfig} from './src/lib/cloud/config.js';
export default defineConfig(({mode})=>{
  if(mode!=='cloud')return {};
  const env=loadEnv(mode,process.cwd(),'VITE_CIVIL_');
  readCloudConfig(env.VITE_CIVIL_API_URL,env.VITE_CIVIL_PUBLIC_KEY);
  return {build:{outDir:'dist-cloud'}};
});
