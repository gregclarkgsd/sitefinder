// Imported only by local-expiry's network-disabled, disposable Node runner.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

export const previous='b8466ebf087b2bf1f63ee11f5f654fcce98da906';

export function installRevisions(root,node,files){
  assert.match(node,/^sfexpiry[0-9a-f]{16}-node$/);
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'pipe',maxBuffer:4000000});
  const candidate=git('rev-parse','HEAD').toString().trim();
  assert.notEqual(candidate,previous);
  git('merge-base','--is-ancestor',previous,candidate);
  // Both use the same locally installed modules. Refuse a lockfile change.
  for(const file of ['package.json','package-lock.json']){
    git('diff','--exit-code',previous,'--',file);
    git('diff','--exit-code',previous,candidate,'--',file);
  }
  const paths=files.filter(file=>!['node_modules','scripts/security/hosted'].includes(file));
  paths.push('scripts/security/hosted/local-api.mjs','scripts/security/hosted/prepare.mjs');
  for(const [slot,commit] of Object.entries({previous,candidate})){
    // Stream just the application and its loopback adapter. No user-specified
    // revision, checkout, secrets, host extraction or persisted archive.
    // The current test client is mounted separately. Its session helper
    // did not yet exist in the pinned server revision.
    const sources=slot==='previous' ? paths.filter(p=>p!=='mcp/workspace-session.js') : paths;
    const input=git('archive','--format=tar','--prefix='+slot+'/',commit,'--',...sources);
    execFileSync('docker',['cp','-',node+':/fixture/'],{input,stdio:'pipe'});
    console.log('Installed server source',slot,commit);
  }
}

export function rehearseRollback(sql,visit){
  // Only compare application state. Auth sign-ins legitimately change metadata.
  const fingerprint=()=>sql(`
    select count(*) from auth.sessions;
    select count(*) from public.research_workers where expires_at>now();
    select count(*) from public.ccs_projects;
    select count(*) from public.outreach_leads;
    `+['tenants','tenant_members','ccs_projects','project_package_evidence',
      'outreach_leads','outreach_communications','outreach_suppressions','lead_tracking'].map(table=>
      `select encode(sha256(convert_to(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'UTF8')),'hex')
       from public.${table} r;`).join('\n'));
  const baseline=fingerprint();
  assert.match(baseline,/^0\n0\n8\n4\n/);
  const noteState=()=>sql(`
    select count(*) from public.workspace_refresh;
    select count(distinct tenant_id) from public.workspace_refresh;
    select count(*) from public.project_notes;
    select encode(sha256(convert_to(jsonb_agg(to_jsonb(n) order by tenant_id)::text,'UTF8')),'hex')
      from public.project_notes n;`);
  let expectedNotes=noteState();
  assert.match(expectedNotes,/^0\n0\n2\n[a-f0-9]{64}$/);
  for(const slot of ['previous','candidate','restored']){
    console.log('Starting',slot);
    console.log(visit(slot));
    assert.equal(fingerprint(),baseline);
    if(slot==='candidate'){
      expectedNotes=noteState();
      assert.match(expectedNotes,/^2\n2\n2\n[a-f0-9]{64}$/);
    }else assert.equal(noteState(),expectedNotes);
    console.log('PASS',slot,'expected notes and refresh count, unchanged register, no sessions or active workers');
  }
}
