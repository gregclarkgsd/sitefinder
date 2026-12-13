import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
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

// Check each simple TOML section separately; never borrow a neighbouring flag.
function readGatewayPolicy(source) {
  const sections = source.split(/(?=^[ \t]*\[)/m);
  const flags = new Map();
  for (const section of sections) {
    const header = section.match(/^\s*\[functions\.([\w-]+)\]\s*(?:#.*)?$/m);
    if (!header) continue;
    const name = header[1];
    const settings = [...section.matchAll(/^[ \t]*verify_jwt[ \t]*=[ \t]*(true|false)[ \t]*(?:#.*)?$/gm)];
    assert.equal(settings.length, 1, 'Expected one verify_jwt for ' + name);
    assert.ok(!flags.has(name), 'Duplicate function: ' + name);
    flags.set(name, settings[0][1] === 'true');
  }
  return Object.fromEntries(flags);
}

test('every local Edge Function has an explicit reviewed gateway policy', async () => {
  const dirs = await readdir(new URL('./supabase/functions/', import.meta.url), {withFileTypes:true});
  const names = dirs.filter(d => d.isDirectory() && d.name !== '_shared').map(d => d.name);
  assert.deepEqual(names.sort(), Object.keys(gatewayPolicy).sort());
  assert.deepEqual(readGatewayPolicy(config), gatewayPolicy);
});

test('a missing flag cannot inherit the next function’s JWT setting', () => {
  assert.throws(() => readGatewayPolicy('[functions.one]\n[functions.two]\nverify_jwt = true'),
    /Expected one verify_jwt for one/);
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
