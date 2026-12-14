// Disposable Node 22.15+ process only. Load the two committed ESM graphs
// from Git, sharing installed dependencies and the already-built UI assets.
import {registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {openWorkspaceSession} from '../../../mcp/workspace-session.js';
import {previous} from './rollback-agent.mjs';

const root=new URL('../../../',import.meta.url);
const git=(...args)=>execFileSync('git',args,{cwd:fileURLToPath(root),encoding:'utf8'});
export {previous};
export const candidate=git('rev-parse','HEAD').trim();
git('merge-base','--is-ancestor',previous,candidate);
for(const sha of [previous,candidate])
  git('diff','--exit-code',sha,'--','package.json','package-lock.json');

export async function routes(sha,settings) {
  assert.ok([previous,candidate].includes(sha));
  const tag='?fixture='+sha;
  const hooks=registerHooks({
    resolve(specifier,context,next){
      const result=next(specifier,context);
      if(context.parentURL?.endsWith(tag) && specifier.startsWith('.')){
        assert.ok(result.url.startsWith(root.href));
        return {...result,url:result.url+tag};
      }
      return result;
    },
    load(url,context,next){
      if(!url.endsWith(tag))return next(url,context);
      assert.ok(url.startsWith(root.href));
      const file=url.slice(root.href.length,-tag.length);
      assert.match(file,/^[\w./-]+\.m?js$/);
      return {shortCircuit:true,format:'module',source:git('show',sha+':'+file)};
    },
  });
  try {
    const adapter=await import('./local-api.mjs'+tag);
    return await adapter.loadRoutes(settings);
  } finally { hooks.deregister(); }
}

export async function walk(agent,team,switchBack){
  const open=rev=>openWorkspaceSession(agent,team,rev);
  const args={limit:1,priorities:[{main_contractor_id:'7'}]};
  switchBack(true);
  const before=await open();
  const start=await before.read('get_bd_brief',args);
  const cursor=start.new_business_shortlist.next_cursor;
  assert.ok(cursor);
  switchBack(false);
  await assert.rejects(before.read('get_bd_brief',args),/discard/i);
  const fresh=await open(candidate);
  const brief=await fresh.read('get_bd_brief',args);
  assert.ok(brief.new_business_shortlist.next_cursor);
  const paging=await open(candidate);
  await assert.rejects(paging.read('get_bd_brief',{...args,shortlist_cursor:cursor}),/discard/i);
  const daily=await open(candidate);
  await assert.rejects(daily.read('search_projects',start.daily_review.search_projects),/discard/i);
  switchBack(true);
  // Previous server accepts unknown fields. Do not expose its unversioned
  // reply, even if both servers have identical projects and tenant IDs.
  const staleDiscovery=await open();
  await assert.rejects(staleDiscovery.read('search_projects',{updated_since:'review'}),/discard/i);
  await assert.rejects(staleDiscovery.read('get_bd_brief'),/discard/i);
  const staleDates=await open();
  await assert.rejects(staleDates.read('search_projects',{seen_from:'2026-01-01'}),/discard/i);
  const staleHolds=await open();
  await assert.rejects(staleHolds.read('search_projects',{
    contact:'do_not_contact',task_context_digest:brief.task_context_digest,
  }),/discard/i);
  await assert.rejects(fresh.read('get_task_project_context',{site_ids:['42']}),/discard/i);
  await assert.rejects(open(candidate),/discard/i);
  const restored=await open();
  const again=await restored.read('get_bd_brief',args);
  assert.deepEqual(again.new_business_shortlist,start.new_business_shortlist);
  await assert.rejects(restored.read('get_bd_brief',{
    ...args,shortlist_cursor:brief.new_business_shortlist.next_cursor,
  }),/discard/i);
  switchBack(false);
  await assert.rejects(fresh.read('get_bd_brief',args),/discard/i);
  console.log('PASS interrupted briefing and rollback',before.identity.workspace_name,previous,candidate);
}
