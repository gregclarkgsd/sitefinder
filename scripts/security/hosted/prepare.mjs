// Offline renderer only. No CLI link, database URL or default target.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const read = file => readFileSync(new URL(file,import.meta.url),'utf8').trim();
export function stageURL(ref) {
  if (ref!=='ezkqrrufvstfvbtrdjao') throw new Error('Expected staging project ref');
  return 'https://'+ref+'.supabase.co';
}

function section(file,start) {
  const source=read(file);
  const index=source.indexOf(start);
  if (index<0 || source.lastIndexOf(start)!==index) throw new Error('Review source: '+file);
  return source.slice(index);
}

export function schema() {
  const sql=read('schema.sql')
    .replace('-- MEMBERSHIP_BASELINE',()=>read('../../../supabase/migrations/20261212192838_add_tenants_and_memberships.sql'))
    .replace('-- ACCOUNT_CHECKS',()=>section('../staging/identity.sql','create function sitefinder_authz.active_account'))
    .replace('-- NOTE_POLICY',()=>section('../staging/workspace.sql','grant insert(tenant_id,project_id,project_name,note,updated_by)'));
  if (/\b(?:cron|net|http|vault)\.|https?:|create extension|alter role|create role|drop schema|truncate |insert into auth\./i.test(sql)) {
    throw new Error('Unexpected side effects in staging schema');
  }
  return sql;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  console.log(schema());
}
