// Run the compiled, signed-in workspace UI on this computer only.
// No privileged key, worker, fixture rotation, or hosted deployment.
import {createInterface} from 'node:readline';
import {access} from 'node:fs/promises';
import {stageURL} from './prepare.mjs';
const url=stageURL('ezkqrrufvstfvbtrdjao');
const port=5201;
await access(new URL('../../../mini-crm/dist/index.html',import.meta.url));
const input=createInterface({input:process.stdin});
const {value:key}=await input[Symbol.asyncIterator]().next();
input.close();
process.stdin.pause();
if(!/^sb_publishable_[\w-]+$/.test(key))throw Error('Expected staging publishable key via stdin');
process.env={
  PORT:String(port),SITEFINDER_ACCESS_MODE:'workspace',SITEFINDER_WORKSPACE_UI:'enabled',
  SITEFINDER_LOOPBACK:'enabled',SITEFINDER_URL:'http://127.0.0.1:'+port,
  VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:key
};
await import('../../../server.js');
