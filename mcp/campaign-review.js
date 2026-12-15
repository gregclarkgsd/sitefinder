// Caller-side evidence only. No provider client, storage, MCP tool or action.
import { z } from 'zod/v4';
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
const snapshot = z.strictObject({
  ...target, state:z.literal('checked'), checked_at:instant, valid_until:instant,
  provider_state:z.enum(['absent','draft','paused','running','unknown']),
  manual_only:z.boolean(), owner_verified:z.boolean(), sender_verified:z.boolean(),
  history_complete:z.boolean(), stops_verified:z.boolean(),
  holds:z.array(z.enum(['objection','opt_out','reply','bounce','leaver','uncertain_send',
    'parallel_sequence','disputed_owner','pending_approach','unknown_history','stale_evidence',
    'suppression','promised_callback','duplicate_recipient'])),
  decisions:z.array(decision).max(stages.length),
});

function check(ok) {
  if (!ok) throw Error('Cannot verify campaign evidence. Discard this review and check the selected workspace and campaign.');
}

// Keep each decision independent. Record holds alongside it, including when
// all five reviews exist but the current provider state prevents further work.
export function reviewCampaign(expected, evidence) {
  const absent = unavailable.safeParse(evidence);
  if (absent.success) return {
    source:absent.data.state, provider_state:null, decisions:null,
    holds:[absent.data.state], contact_authorised:false,
  };
  const selection = z.strictObject(target).safeParse(expected);
  const data = snapshot.safeParse(evidence);
  check(selection.success && data.success);
  const scope = selection.data, input = data.data;
  check(Object.keys(target).every(k => scope[k] === input[k]));
  check((scope.campaign_id === null) === (input.provider_state === 'absent'));
  const now = Date.now(), captured = input.checked_at;
  check(observed(captured,now) && compareStamp(captured,input.valid_until)<0);
  const expired = observed(input.valid_until,now);
  const holds = new Set(input.holds);
  if (expired) holds.add('stale');
  if (!['paused','draft'].includes(input.provider_state)) holds.add('check_campaign_state');
  if (!input.manual_only) holds.add('check_auto_launch');
  if (!input.owner_verified) holds.add('check_owner');
  if (!input.sender_verified) holds.add('check_sender');
  if (!input.history_complete) holds.add('unknown_history');
  if (!input.stops_verified) holds.add('check_stops');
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
  const decisions = {};
  for (const stage of stages) {
    decisions[stage] = records.get(stage) ?? 'missing';
    if (decisions[stage] !== 'recorded') holds.add(stage + '_' + decisions[stage]);
  }
  return {
    source:expired ? 'stale' : 'checked', provider_state:input.provider_state,
    decisions, holds:[...holds], contact_authorised:false,
  };
}
