// Disposable Node 22.15+ process only. Load the two committed ESM graphs
// from Git, sharing installed dependencies and the already-built UI assets.
import {registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {openWorkspaceSession} from '../../../mcp/workspace-session.js';
import {previous} from './rollback-agent.mjs';

const root=new URL('../../../',import.meta.url);
// The loopback launcher replaces process.env while importing each server.
// A restored source directory can have its repository and index outside
// that directory. Keep their location in the verifier, never in the app.
const cwd=fileURLToPath(root);
const gitDir=execFileSync('git',['rev-parse','--absolute-git-dir'],{cwd,encoding:'utf8'}).trimEnd();
const gitEnv={
  PATH:process.env.PATH,GIT_DIR:gitDir,GIT_WORK_TREE:cwd,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',
  GIT_ALLOW_PROTOCOL:'file',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0',
  ...(process.env.GIT_INDEX_FILE && {GIT_INDEX_FILE:process.env.GIT_INDEX_FILE}),
};
const git=(...args)=>execFileSync('git',args,{cwd,env:gitEnv,encoding:'utf8'});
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
  const before=await open(previous);
  await assert.rejects((await open(previous)).read('list_contractors',{portfolio_role:'client'}),/discard/i);
  assert.equal(before.identity.supports_partial_discovery,undefined);
  const older=await (await open(previous)).morningReview(undefined,{limit:1});
  assert.equal(older.review.new_without_contact.register_total,2);
  const start=await before.read('get_bd_brief',args);
  assert.equal(start.source_coverage,undefined);
  const cursor=start.new_business_shortlist.next_cursor;
  assert.ok(cursor);
  switchBack(false);
  await assert.rejects(before.read('get_bd_brief',args),/discard/i);
  const fresh=await open(candidate);
  const directory=await (await open(candidate)).read('list_contractors',{portfolio_role:'client',limit:1});
  assert.equal(directory.total_matches,2);
  assert.equal(fresh.identity.supports_partial_discovery,true);
  const brief=await fresh.read('get_bd_brief',args);
  assert.equal(brief.source_coverage.contact_authorised,false);
  for (const system of ['tasks','mail','crm'])
    assert.equal(brief.source_coverage[system].record_access,'not_checked');
  assert.ok(brief.new_business_shortlist.next_cursor);
  const currentWeek=await fresh.read('get_bd_brief',{new_since:'last_week'});
  assert.equal(currentWeek.new_since,'last_week');
  const paging=await open(candidate);
  await assert.rejects(paging.read('get_bd_brief',{...args,shortlist_cursor:cursor}),/discard/i);
  const daily=await open(candidate);
  await assert.rejects(daily.read('search_projects',start.daily_review.search_projects),/discard/i);
  const combined=await open(candidate);
  const review=await combined.morningReview(['43'],args);
  assert.equal(review.review.new_without_contact.next_offset,1);
  switchBack(true);
  await assert.rejects(combined.nextResearchPage(['43']),/discard/i);
  // Both support task snapshots, but neither can continue a different release.
  const staleDiscovery=await open(previous);
  await assert.rejects(staleDiscovery.read('search_projects',brief.new_projects.search_projects),/discard/i);
  await assert.rejects(staleDiscovery.read('get_bd_brief'),/discard/i);
  const staleDates=await open(previous);
  const custom=await staleDates.read('search_projects',{seen_from:'2026-01-01'});
  assert.match(custom.discovery_digest,/^[a-f0-9]{64}$/);
  assert.equal(custom.task_context_digest,start.task_context_digest);
  // Rollback must reject a new calendar window, never silently widen it.
  await assert.rejects(staleDates.read('get_bd_brief',{new_since:'last_week'}),/discard/i);
  await assert.rejects(staleDates.read('get_bd_brief'),/discard/i);
  const staleHolds=await open(previous);
  await assert.rejects(staleHolds.read('search_projects',{
    contact:'do_not_contact',task_context_digest:brief.task_context_digest,
  }),/discard/i);
  await assert.rejects(fresh.read('get_task_project_context',{site_ids:['42']}),/discard/i);
  await assert.rejects(open(candidate),/discard/i);
  const restored=await open(previous);
  await assert.rejects((await open(previous)).read('search_projects',directory.companies[0].search_projects),/discard/i);
  await assert.rejects((await open(previous)).read('list_contractors',{
    portfolio_role:'client',portfolio_cursor:directory.next_cursor,task_context_digest:directory.task_context_digest,
  }),/discard/i);
  const again=await restored.read('get_bd_brief',args);
  assert.equal(again.source_coverage,undefined);
  console.log('PASS workspace source checks restricted to the candidate',before.identity.workspace_name);
  assert.deepEqual(again.new_business_shortlist,start.new_business_shortlist);
  const staleCursor=await open(previous);
  await assert.rejects(staleCursor.read('get_bd_brief',{
    ...args,shortlist_cursor:brief.new_business_shortlist.next_cursor,
  }),/discard/i);
  switchBack(false);
  await assert.rejects(combined.nextResearchPage(['43']),/discard/i);
  await assert.rejects(fresh.read('get_bd_brief',args),/discard/i);
  console.log('PASS interrupted briefing and rollback',before.identity.workspace_name,previous,candidate);
}
