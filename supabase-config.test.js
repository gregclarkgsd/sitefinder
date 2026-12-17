import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {candidateInventory, compareEdgeInventory, readGatewayPolicy} from './scripts/security/edge-inventory.mjs';
import test from 'node:test';

const config = await readFile(new URL('./supabase/config.toml', import.meta.url), 'utf8');
const researchApprovalMigration = await readFile(
  new URL(
    './supabase/migrations/20260729203556_enforce_research_candidate_approval.sql',
    import.meta.url,
  ),
  'utf8',
);
const licensedEmailStatusMigration = await readFile(
  new URL(
    './supabase/migrations/20260730103000_add_licensed_research_email_status.sql',
    import.meta.url,
  ),
  'utf8',
);

const gatewayPolicy = {
  'sync-approved-leads-to-attio': true,
  'send-approved-outreach': true,
  'connect-gmail-watch': true,
  'renew-gmail-watches': false,
  'sync-ccs-projects': false,
  'sync-ccs-projects-to-attio': false,
  'gmail-mailboxes': false,
  'gmail-outreach-webhook': false,
  'process-outreach-followups': false,
};

test('every local Edge Function has an explicit reviewed gateway policy', () => {
  assert.deepEqual(candidateInventory(fileURLToPath(new URL('./supabase/', import.meta.url))),gatewayPolicy);
});

test('a missing flag cannot inherit the next function’s JWT setting', () => {
  assert.throws(() => readGatewayPolicy(config.replace('verify_jwt = false','')),
    /Expected one verify_jwt for sync-ccs-projects/);
});

test('the reviewed JWT flags cannot mask disabled, redirected or additional handlers',()=>{
  const changed=[
    config+'\n[functions."other-route"]\nverify_jwt = false',
    config+'\n[functions]\nextra = { verify_jwt = false }',
    config+'\nentrypoint = "./functions/other/index.ts"',
    config+'\nenabled = false',
    config+'\nimport_map = "./alternate.json"',
    config.replace('[db]','functions.other.verify_jwt = false\n[db]'),
  ];
  const accepted=changed.filter(source=>{
    try { assert.deepEqual(readGatewayPolicy(source),gatewayPolicy); return true } catch { return false }
  });
  assert.equal(accepted.length,0);
});

test('an unconfigured, redirected or missing function stops the local inventory',t=>{
  const root=mkdtempSync(join(tmpdir(),'sf-edge-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  writeFileSync(join(root,'config.toml'),config);
  const dir=join(root,'functions');
  mkdirSync(join(dir,'_shared'),{recursive:true});
  for(const slug of Object.keys(gatewayPolicy)){
    mkdirSync(join(dir,slug));
    writeFileSync(join(dir,slug,'index.ts'),'// fixture');
  }
  assert.deepEqual(candidateInventory(root),gatewayPolicy);
  const extra=join(dir,'process-scheduled-initial-outreach');
  mkdirSync(extra);
  assert.throws(()=>candidateInventory(root),/inventory/);
  rmSync(extra,{recursive:true});
  const sender=join(dir,'send-approved-outreach','index.ts');
  rmSync(sender);
  assert.throws(()=>candidateInventory(root),/entry point/);
  symlinkSync(join(dir,'renew-gmail-watches','index.ts'),sender);
  assert.throws(()=>candidateInventory(root),/entry point/);
});

test('both metadata reads must match all ten historical functions including the excluded scheduled sender',()=>{
  const rows=Object.entries({
    'connect-gmail-watch':4,'gmail-mailboxes':4,'gmail-outreach-webhook':5,
    'process-outreach-followups':3,'process-scheduled-initial-outreach':2,
    'renew-gmail-watches':1,'send-approved-outreach':17,'sync-approved-leads-to-attio':5,
    'sync-ccs-projects':10,'sync-ccs-projects-to-attio':24,
  }).map(([slug,version])=>({slug,version,status:'ACTIVE',verify_jwt:gatewayPolicy[slug]??false}));
  const baseline=compareEdgeInventory(rows,rows.toReversed());
  assert.equal(baseline.matches_history,true);
  assert.equal(baseline.release_authorised,false);
  assert.equal(baseline.omitted_from_candidate,'process-scheduled-initial-outreach');
  const changes=[[],[...rows,{...rows[0],slug:'private-marker'}]];
  for (const [i,row] of rows.entries()) {
    changes.push(rows.toSpliced(i,1),[...rows,row]);
    for(const edit of [{version:row.version+1},{status:'private-marker'},{verify_jwt:!row.verify_jwt},
      {version:String(row.version)},{verify_jwt:String(row.verify_jwt)}])changes.push(rows.with(i,{...row,...edit}));
  }
  for(const changed of changes){
    for(const pair of [[changed,rows],[rows,changed],[changed,changed]]){
      const report=compareEdgeInventory(...pair);
      assert.equal(report.matches_history,false);
      assert.equal(report.release_authorised,false);
      assert.doesNotMatch(JSON.stringify(report),/private-marker/);
    }
  }
  assert.throws(()=>compareEdgeInventory(rows,undefined),/unavailable/);
  assert.throws(()=>compareEdgeInventory(rows,[{...rows[0],source:'private-marker'}]),/only function metadata/);
});

test('pins local Postgres to the production major version', () => {
  assert.match(config, /\[db\]\s+major_version\s*=\s*17/u);
});

test('database approval requires a public exact-email comparison and evidence floor', () => {
  assert.match(
    researchApprovalMigration,
    /research_candidates_approval_eligibility_check/u,
  );
  assert.match(
    researchApprovalMigration,
    /crm_comparison in \('pipedrive_only', 'missing_from_both'\)/u,
  );
  assert.match(
    researchApprovalMigration,
    /email_status = 'public_email_found'/u,
  );
  assert.match(researchApprovalMigration, /confidence >= 0\.65/u);
  assert.match(
    researchApprovalMigration,
    /create trigger recheck_research_candidate_approval/u,
  );
});

test('database accepts a licensed email status without making it approvable', () => {
  assert.match(
    licensedEmailStatusMigration,
    /'licensed_business_email_found'/u,
  );
  assert.doesNotMatch(
    researchApprovalMigration,
    /email_status = 'licensed_business_email_found'/u,
  );
});
