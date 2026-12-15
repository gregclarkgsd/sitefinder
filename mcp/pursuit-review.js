// Invoked in the trusted caller, never as a server tool. The caller verifies
// operator, account, read rights and the mapping to this exact CCS site first.
import {z} from 'zod/v4';
import {isDeepStrictEqual} from 'node:util';
import {openWorkspaceSession} from './workspace-session.js';
import {instant,observed,compareStamp} from './evidence-time.js';
import {compareMinimum,pursuitReview} from '../src/pursuitReview.js';
import {validFocus} from '../src/teamFocus.js';

const id=z.string().max(200).regex(/^[^\s\x00-\x1f@/?#]+$/);
const site=z.string().regex(/^[1-9]\d{0,63}$/);
const account={
  workspace_id:z.guid(),operator_id:id,role:z.enum(['viewer','member','admin']),
  crm_workspace_id:id.nullable(),register_id:id,offline_demo:z.boolean(),
  staging_revision:z.string().regex(/^[a-f0-9]{40}$/).optional(),
};
const scope={
  ...account,source:z.literal('ccs'),source_id:site,bidder_id:id,package_id:id,invitation_id:id.nullable(),
};
const binding=z.strictObject(scope).refine(r=>!r.offline_demo || !r.staging_revision);
const price=z.strictObject({amount:z.string().max(23),currency:z.string(),basis:id});
const project=z.strictObject({...account,record_id:id,source:id,source_id:id});
const work=z.strictObject({
  ...account,record_id:id,kind:z.enum(['lead','task','deal','tender']),
  related_project:id.nullable(),legacy_project:id.nullable(),
  bidder_id:id,package_id:id,invitation_id:id.nullable(),
});
const readback=z.strictObject({
  ...scope,state:z.literal('checked'),authorised:z.literal(true),complete:z.boolean(),
  focus:z.custom(validFocus).transform(value=>structuredClone(value)),
  checked_at:instant,valid_until:instant,
  stage:z.enum(['listing','reply','invitation','revision']),
  scope:z.enum(['confirmed','conflict','unknown']),owner:z.enum(['clear','hold','unknown']),
  capacity:z.enum(['available','full','unknown']),
  estimate:price.nullable(),minimum:price.nullable(),
  projects:z.array(project),records:z.array(work),
});
const signal=z.strictObject({
  fit:z.enum(['match','outside','check']),site:z.boolean(),package:z.boolean(),history:z.boolean(),
});

function check(ok) {
  if (!ok) throw Error('Cannot verify the opportunity. Check access, workspace and current project evidence.');
}

// A record ID is meaningful only inside the independently checked account.
// Legacy links can contradict a match but can never establish one alone.
function match(input) {
  if (!input.complete) return 'conflict';
  const projects=new Set(input.projects.map(p=>p.record_id));
  const exact=input.projects.filter(p=>p.source===input.source && p.source_id===input.source_id);
  if (projects.size!==input.projects.length || exact.length>1) return 'conflict';
  const seen=new Set(), matches=new Set();
  for (const r of input.records) {
    const key=JSON.stringify([r.kind,r.record_id]);
    if (seen.has(key) || !projects.has(r.related_project) ||
        (r.legacy_project!==null && r.legacy_project!==r.related_project)) return 'conflict';
    seen.add(key);
    if (r.related_project!==exact[0]?.record_id || r.bidder_id!==input.bidder_id ||
        r.package_id!==input.package_id) continue;
    const tender=r.kind==='tender' || r.kind==='deal';
    if (tender && (!r.invitation_id || !input.invitation_id)) return 'conflict';
    if (r.invitation_id!==input.invitation_id) {
      if (r.invitation_id===null || input.invitation_id===null) return 'conflict';
      continue;
    }
    if (matches.size) return 'conflict';
    matches.add(r.kind);
  }
  if (matches.size) return matches.values().next().value;
  return exact.length && input.crm_workspace_id!==null?'project':'none';
}

export async function reviewPursuit(client,expected,evidence) {
  const target=binding.safeParse(expected), snapshot=readback.safeParse(evidence);
  check(target.success && snapshot.success);
  const selected=target.data,input=snapshot.data;
  const bound=(row,keys)=>Object.keys(keys).every(k=>row[k]===selected[k]);
  const current=()=>observed(input.checked_at) && !observed(input.valid_until) &&
    compareStamp(input.checked_at,input.valid_until)<0;
  const crm=selected.crm_workspace_id!==null;
  check(bound(input,scope) && current() && input.projects.every(r=>bound(r,account)) &&
    input.records.every(r=>bound(r,account) && (crm?r.kind!=='tender':['task','tender'].includes(r.kind))) &&
    (['invitation','revision'].includes(input.stage)===(input.invitation_id!==null)));
  // Only the site number and public workspace scope may cross the wire.
  const safe={async callTool(request) {
    const response=await client.callTool(request);
    const data=JSON.parse(response.content[0].text);
    check(data.offline_demo===(selected.offline_demo?true:undefined) &&
      (data.contact_authorised===false || (!selected.offline_demo && data.contact_authorised===undefined)));
    return response;
  }};
  const session=await openWorkspaceSession(safe,selected.workspace_id,selected.staging_revision);
  const focus=session.identity.workspace_focus;
  check(session.identity.role===selected.role && focus?.qualification && isDeepStrictEqual(focus,input.focus) &&
    focus.crm===(crm?'external':'not_configured'));
  if (focus.qualification.value_rule==='none') check(input.minimum===null && input.estimate===null);
  const context=await session.read('get_task_project_context',{site_ids:[selected.source_id]});
  const row=context.results?.[0];
  check(context.results?.length===1 && row?.matched===true && row.site_id===selected.source_id &&
    !!context.task_context_digest && instant.safeParse(context.captured_at).success &&
    compareStamp(context.captured_at,input.checked_at)<=0);
  const checked=signal.safeParse(row.qualification_checks);
  check(checked.success);
  const flags=checked.data;
  check((!flags.site || (row.site_status==='open' && row.site_check_needed===false)) &&
    (!flags.history || (row.needs_review===false && row.queued===false && row.assignment_hold===null && row.project_task_check==null)) &&
    (!flags.package || (row.package_evidence_available===true && row.package_hold===null)));
  const {stage,scope:confirmed,owner,capacity,estimate,minimum}=input;
  const result=pursuitReview(focus,flags,{stage,scope:confirmed,owner,capacity,record:match(input),
    value:estimate?.basis===minimum?.basis?compareMinimum(estimate,minimum):'unknown'});
  await session.confirmRole();
  check(current() && isDeepStrictEqual(selected,expected) && isDeepStrictEqual(input,evidence));
  return {...result,reviewer:focus.qualification.reviewer};
}
