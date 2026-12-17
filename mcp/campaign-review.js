// Caller-side evidence only. No provider client, storage, MCP tool or action.
import { z } from 'zod/v4';
import { validChannels } from '../src/teamFocus.js';
import { compareStamp, instant, observed } from './evidence-time.js';

const stages = ['proposal','creation','audience','enrolment','launch'];
const id = z.string().max(200).regex(/^[^\s\x00-\x1f]+$/);
const proposal = {
  workspace_id:z.guid(), provider_workspace_id:id, proposal_id:id, proposal_revision:id,
};
const audience = {campaign_id:id, audience_revision:id};
const target = {
  ...proposal, operator_id:id, campaign_id:id.nullable(), audience_revision:id.nullable(),
};
const receipt = {
  ...proposal, decision_id:id, reviewer_id:id, reviewer_verified:z.boolean(),
  verdict:z.enum(['approved','held','revoked']), decided_at:instant, valid_until:instant,
};
const decision = z.union([
  z.strictObject({...receipt,stage:z.literal('proposal')}),
  z.strictObject({...receipt,campaign_id:id.nullable(),stage:z.literal('creation')}),
  z.strictObject({...receipt,...audience,stage:z.enum(['audience','enrolment','launch'])}),
]);
const unavailable = z.strictObject({
  state:z.enum(['not_configured','unavailable','denied','missing','revoked','stale','unknown']),
});
// The authorised caller independently identifies all recipients and systems
// capable of starting a follow-up. IDs are private, never part of the receipt.
const route = {system:z.enum(['campaign','crm','mail','other']),account_id:id};
export const campaignRoute = z.strictObject(route);
export const campaignRevision = z.strictObject({
  ...audience, proposal_id:proposal.proposal_id, proposal_revision:proposal.proposal_revision,
});
const stopScope = z.strictObject({
  recipients:z.array(id).min(1),
  routes:z.array(campaignRoute).min(1),
});
const member = {...target,recipient_id:id};
const reasons=['opt_out','objection','suppression','bounce','leaver','reply','uncertain_send','promised_callback'];
const event = z.strictObject({
  ...member, event_id:id, occurred_at:instant,
  reason:z.enum(reasons),
});
const readback = z.strictObject({
  ...member, ...route, checked_at:instant, valid_until:instant,
  state:z.enum(['blocked','clear','unknown']), pending_steps:z.number().int().nonnegative().nullable(),
  last_sent_at:instant.nullable(), history_complete:z.boolean(),
});
const history = z.strictObject({
  ...target, checked_at:instant, valid_until:instant,
  events:z.array(event), readbacks:z.array(readback),
});
export const campaignSnapshot = z.strictObject({
  ...target, state:z.literal('checked'), checked_at:instant, valid_until:instant,
  provider_state:z.enum(['absent','draft','paused','running','unknown']),
  manual_only:z.boolean(), owner_verified:z.boolean(), sender_verified:z.boolean(),
  history_complete:z.boolean(), stops_verified:z.boolean(),
  stop_history:history.optional(),
  holds:z.array(z.enum(['objection','opt_out','reply','bounce','leaver','uncertain_send',
    'parallel_sequence','disputed_owner','pending_approach','unknown_history','stale_evidence',
    'suppression','promised_callback','duplicate_recipient'])),
  decisions:z.array(decision).max(stages.length),
});

function check(ok) {
  if (!ok) throw Error('Cannot verify campaign evidence. Discard this review and check the selected workspace and campaign.');
}

function reviewStops(scope,input,holds,now) {
  const expected=scope.stop_scope, records=input.stop_history;
  if (!records) {
    holds.add('check_stops');
    return {state:'unverified',issues:['missing_history']};
  }
  check(expected && scope.campaign_id && scope.audience_revision);
  const bound=row=>Object.keys(target).every(k=>row[k]===scope[k]);
  const routeKey=row=>JSON.stringify([row.system,row.account_id]);
  const routes=new Set(expected.routes.map(routeKey));
  const people=new Map(expected.recipients.map(person=>[person,{routes:new Set(),since:null,blocked:false}]));
  check(routes.size===expected.routes.length && people.size===expected.recipients.length &&
    expected.routes.some(r=>r.system==='campaign' && r.account_id===scope.provider_workspace_id));
  const captured=input.checked_at;
  const fresh=row=>{
    check(bound(row) && compareStamp(row.checked_at,row.valid_until)<0 && observed(row.checked_at,now));
    // A read before the campaign snapshot cannot account for its latest events.
    return compareStamp(row.checked_at,captured)>=0 && !observed(row.valid_until,now);
  };
  const issues=new Set();
  if (!fresh(records) || observed(input.valid_until,now) || holds.has('stale_evidence')) issues.add('stale');
  if (!input.stops_verified || !input.history_complete || holds.has('unknown_history'))
    issues.add('history_unverified');
  if (holds.has('duplicate_recipient')) issues.add('check_identity');
  if (holds.has('parallel_sequence') || holds.has('pending_approach')) issues.add('follow_up_pending');
  const ids=new Map();
  for (const item of records.events) {
    const person=people.get(item.recipient_id);
    check(person && bound(item) && compareStamp(item.occurred_at,records.checked_at)<=0);
    const prior=ids.get(item.event_id);
    if (prior) {
      check(prior.recipient_id===item.recipient_id && prior.reason===item.reason &&
        compareStamp(prior.occurred_at,item.occurred_at)===0);
      continue;
    }
    ids.set(item.event_id,item);
    holds.add(item.reason);
    if (!person.since || compareStamp(item.occurred_at,person.since)<0) person.since=item.occurred_at;
  }
  const reported=new Set(records.events.map(item=>item.reason));
  if (input.holds.some(reason=>reasons.includes(reason) && !reported.has(reason))) issues.add('missing_event');
  for (const row of records.readbacks) {
    const person=people.get(row.recipient_id);
    const key=routeKey(row);
    check(person && routes.has(key) && !person.routes.has(key));
    person.routes.add(key);
    check(!row.last_sent_at || compareStamp(row.last_sent_at,row.checked_at)<=0);
    if (!fresh(row) || compareStamp(row.checked_at,records.checked_at)<0) issues.add('stale');
    if (!row.history_complete || row.state==='unknown' || row.pending_steps===null)
      issues.add('history_unverified');
    if (row.pending_steps>0) {
      holds.add('pending_approach');
      issues.add('follow_up_pending');
    }
    if (row.state==='blocked') {
      holds.add('suppression');
      person.blocked=true;
      if (!person.since) issues.add('missing_event');
    }
    if (person.since) {
      if (row.state!=='blocked') issues.add('stop_not_confirmed');
      if (row.last_sent_at && compareStamp(row.last_sent_at,person.since)>=0) {
        holds.add('send_after_stop');
        issues.add('send_after_stop');
      }
    }
  }
  for (const person of people.values()) if (person.routes.size!==routes.size) issues.add('missing_readback');
  if (issues.size) holds.add('check_stops');
  return {state:issues.size?'unverified':'checked',issues:[...issues],recipients:people.size,
    stop_events:ids.size,affected:[...people.values()].filter(person=>person.since || person.blocked).length,
    expected_readbacks:people.size*routes.size,observed_readbacks:records.readbacks.length};
}

// Keep each decision independent. Record holds alongside it, including when
// all five reviews exist but the current provider state prevents further work.
/** @param {{workspace_id:string,channels:Record<string,string>}} [team] */
export function reviewCampaign(expected, evidence, team) {
  // Rules come from the selected workspace, never a campaign or its sender.
  const channel={};
  const extra=[];
  if (team!==undefined) {
    check(team && team.workspace_id===expected?.workspace_id &&
      z.guid().safeParse(team.workspace_id).success && validChannels(team.channels));
    channel.campaign_review=team.channels.campaign;
    extra.push('campaign_'+channel.campaign_review);
  }
  const absent = unavailable.safeParse(evidence);
  if (absent.success) return {
    source:absent.data.state, provider_state:null, decisions:null,
    ...channel, holds:[absent.data.state,...extra], contact_authorised:false,
  };
  const selection = z.strictObject({...target,stop_scope:stopScope.optional()}).safeParse(expected);
  const data = campaignSnapshot.safeParse(evidence);
  check(selection.success && data.success);
  const scope = selection.data, input = data.data;
  check(Object.keys(target).every(k => scope[k] === input[k]));
  check((scope.campaign_id === null) === (input.provider_state === 'absent'));
  const now = Date.now(), captured = input.checked_at;
  check(observed(captured,now) && compareStamp(captured,input.valid_until)<0);
  const expired = observed(input.valid_until,now);
  const holds = new Set([...input.holds,...extra]);
  if (expired) holds.add('stale');
  if (!['paused','draft'].includes(input.provider_state)) holds.add('check_campaign_state');
  if (!input.manual_only) holds.add('check_auto_launch');
  if (!input.owner_verified) holds.add('check_owner');
  if (!input.sender_verified) holds.add('check_sender');
  if (!input.history_complete) holds.add('unknown_history');
  const stops=reviewStops(scope,input,holds,now);
  if (!scope.audience_revision) holds.add('missing_audience');
  const records = new Map();
  const ids = new Set();
  for (const row of input.decisions) {
    check(!records.has(row.stage) && !ids.has(row.decision_id));
    ids.add(row.decision_id);
    check(row.workspace_id === scope.workspace_id && row.provider_workspace_id === scope.provider_workspace_id &&
      row.proposal_id === scope.proposal_id && (!('campaign_id' in row) || row.campaign_id === scope.campaign_id));
    const at = row.decided_at;
    check(compareStamp(at,captured)<=0 && compareStamp(at,row.valid_until)<0);
    const stale = expired || observed(row.valid_until,now) ||
      row.proposal_revision !== scope.proposal_revision ||
      ('audience_revision' in row && row.audience_revision !== scope.audience_revision);
    records.set(row.stage, row.verdict === 'revoked' ? 'revoked'
      : row.verdict === 'held' || !row.reviewer_verified ? 'held'
      : stale ? 'stale' : 'recorded');
  }
  /** @type {Record<string, string>} */
  const decisions = {};
  for (const stage of stages) {
    decisions[stage] = records.get(stage) ?? 'missing';
    if (decisions[stage] !== 'recorded') holds.add(stage + '_' + decisions[stage]);
  }
  return {
    source:expired ? 'stale' : 'checked', provider_state:input.provider_state,
    ...channel, decisions, stops, holds:[...holds], contact_authorised:false,
  };
}
