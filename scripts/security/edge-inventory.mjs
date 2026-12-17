// Offline only. 13 December metadata from PHASE-0-RELEASE.md. A match
// establishes neither source identity nor permission to deploy a function.
import {readdirSync, lstatSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const retired = 'process-scheduled-initial-outreach';
const historical = new Map([
  ['connect-gmail-watch', [4,true]],
  ['gmail-mailboxes', [4,false]],
  ['gmail-outreach-webhook', [5,false]],
  ['process-outreach-followups', [3,false]],
  [retired, [2,false]],
  ['renew-gmail-watches', [1,false]],
  ['send-approved-outreach', [17,true]],
  ['sync-approved-leads-to-attio', [5,true]],
  ['sync-ccs-projects', [10,false]],
  ['sync-ccs-projects-to-attio', [24,false]],
]);

// Only recognise this checkout's small, reviewed TOML subset. A new
// setting, quoted table or alternate entry point needs explicit review.
export function readGatewayPolicy(source) {
  const flags = new Map();
  const lines=source.split(/\r?\n/).map(line=>line.replace(/#.*/, '').trim()).filter(Boolean);
  const prefix=['project_id = "sitefinder"','[db]','major_version = 17','[db.migrations]',
    'enabled = true','[db.seed]','enabled = false'];
  if (prefix.some((line,i)=>lines[i]!==line)) throw Error('Review changed project or database settings');
  for(let i=prefix.length;i<lines.length;i+=2) {
    const slug=/^\[functions\.([a-z0-9-]+)\]$/.exec(lines[i])?.[1];
    if(!slug || flags.has(slug)) throw Error('Unexpected or duplicate function configuration');
    const setting=/^verify_jwt\s*=\s*(true|false)$/.exec(lines[i+1]);
    if(!setting) throw Error('Expected one verify_jwt for '+slug);
    flags.set(slug,setting[1]==='true');
  }
  return Object.fromEntries(flags);
}

export function candidateInventory(root) {
  const config=join(root,'config.toml');
  const dir=join(root,'functions');
  if (!lstatSync(config).isFile() || !lstatSync(dir).isDirectory()) throw Error('Unexpected Edge layout');
  const policy=readGatewayPolicy(readFileSync(config,'utf8'));
  const entries=readdirSync(dir,{withFileTypes:true});
  const count=historical.size-1;
  if(Object.keys(policy).length!==count || entries.length!==count+1 ||
     !entries.some(e=>e.name==='_shared' && e.isDirectory())) throw Error('Review Edge inventory');
  for (const entry of entries) {
    const name=entry.name;
    if(name==='_shared') continue;
    if(!entry.isDirectory() || name===retired || !historical.has(name) ||
        policy[name]!==historical.get(name)[1]) throw Error('Review Edge route or gateway setting');
    const files=readdirSync(join(dir,name),{withFileTypes:true});
    if(files.length!==1 || files[0].name!=='index.ts' || !files[0].isFile())
      throw Error('Review Edge entry point');
  }
  return policy;
}

// Project a separately authorised metadata read onto these four fields
// before comparing. Never log unknown route names or unreviewed values.
function inspect(rows) {
  if(!Array.isArray(rows)) throw Error('Function inventory unavailable');
  const issues=[], seen=new Set();
  for(const row of rows) {
    if(!row || typeof row!=='object' || Object.keys(row).length!==4 ||
       !['slug','status','verify_jwt','version'].every(key=>Object.hasOwn(row,key)))
      throw Error('Expected only function metadata');
    const {slug,status,verify_jwt,version}=row;
    if(!historical.has(slug)){issues.push('unexpected function');continue}
    if(seen.has(slug)){issues.push(slug+' duplicate');continue}
    seen.add(slug);
    const [expectedVersion,expectedJwt]=historical.get(slug);
    if(version!==expectedVersion) issues.push(slug+' version changed');
    if(verify_jwt!==expectedJwt) issues.push(slug+' JWT setting changed');
    if(status!=='ACTIVE') issues.push(slug+' status changed');
  }
  for(const name of historical.keys()) if(!seen.has(name)) issues.push(name+' missing');
  return issues;
}

export function compareEdgeInventory(before,after) {
  const first=inspect(before),last=inspect(after);
  return {matches_history:!first.length && !last.length, before:first, after:last,
    omitted_from_candidate:retired, release_authorised:false};
}
