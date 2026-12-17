// Caller-side only. Compare the independent identity map with the account
// receipts before sending even a project reference to the workspace.
import { z } from 'zod/v4';
import { campaignRevision, campaignRoute, campaignSnapshot, reviewCampaign } from './campaign-review.js';
import { compareStamp, instant } from './evidence-time.js';

export function campaignInputs(binding,personId) {
  const id=campaignRoute.shape.account_id;
  const key={...binding,role:z.enum(['admin','member','viewer']),account_id:id};
  const person={person_id:personId,recipient_id:id};
  const selection=z.strictObject({
    ...key,routes:z.array(campaignRoute).min(1),
    people:z.array(z.strictObject({...person,campaigns:z.array(campaignRevision)})),
  });
  const receipt=z.strictObject({
    ...key,...person,state:z.literal('checked'),authorised:z.literal(true),
    checked_at:instant,valid_until:instant,
    complete:z.boolean(),suppression:z.enum(['clear','held','unknown']),
    records:z.array(campaignSnapshot),
  });
  const gap=z.strictObject({...key,...person,state:z.enum([
    'denied','revoked','unavailable','stale','unknown','not_configured',
  ])});
  return {accounts:z.array(selection).min(1),checks:z.array(z.discriminatedUnion('state',[receipt,gap]))};
}

function check(value) {
  if (!value) throw Error('Discard this briefing and verify the campaign accounts and buyer mapping.');
}

function checkPerson(input,account,person,evidence,result) {
  const {holds}=result;
  const expected=new Map(person.campaigns.map(item=>[item.campaign_id,item]));
  check(expected.size===person.campaigns.length);
  if (!evidence) {
    holds.add('check_campaign_stops');
    return;
  }
  check(evidence.recipient_id===person.recipient_id);
  if (evidence.state!=='checked') {
    holds.add('campaign_'+evidence.state);
    return;
  }
  check(compareStamp(evidence.checked_at,input.checked_at)===0 &&
    compareStamp(evidence.valid_until,input.valid_until)>=0);
  if (!evidence.complete || evidence.suppression==='unknown') holds.add('check_campaign_stops');
  if (evidence.suppression==='held') holds.add('suppression');

  for (const row of evidence.records) {
    const selected=expected.get(row.campaign_id);
    check(selected);
    expected.delete(row.campaign_id);
    // Never apply the union of an entire audience's holds to one buyer.
    // Each campaign read is a projection for exactly the selected recipient.
    const review=reviewCampaign({
      workspace_id:input.workspace_id,operator_id:input.operator_id,
      provider_workspace_id:account.account_id,...selected,
      stop_scope:{routes:account.routes,recipients:[person.recipient_id]},
    },row);
    const history=row.stop_history;
    const current=history && compareStamp(row.checked_at,input.checked_at)>=0 &&
      [row,history,...history.readbacks].every(item=>compareStamp(item.valid_until,input.valid_until)>=0);
    if (!current || review.stops.state!=='checked' || !row.owner_verified || !row.sender_verified ||
        row.provider_state==='unknown') holds.add('check_campaign_stops');
    if (current && review.stops.state==='checked') {
      for (const {last_sent_at:sent} of history.readbacks) {
        if (sent && (!result.latestSent || compareStamp(sent,result.latestSent)>0)) result.latestSent=sent;
      }
    }
    if (row.provider_state==='running' || !row.manual_only) holds.add('parallel_sequence');
    // Decisions to run campaigns are separate from task and phone permissions.
    for (const reason of review.holds) {
      if (['opt_out','reply','bounce','leaver','objection','suppression','uncertain_send',
        'pending_approach','parallel_sequence','disputed_owner','send_after_stop'].includes(reason))
        holds.add(reason);
      if (reason==='promised_callback') holds.add('check_callback');
    }
  }
  if (expected.size) holds.add('check_campaign_stops');
}

export function campaignTaskReviews(scope,input) {
  const accounts=scope.campaign_accounts;
  const results=new Map();
  if (!accounts) {
    check(input.campaign_checks===undefined);
    return results;
  }
  for (const row of input.tasks) if (row.person_id) results.set(row.person_id,{holds:new Set(),latestSent:null});
  const bound=row=>row.workspace_id===input.workspace_id && row.role===scope.role &&
    row.operator_id===input.operator_id && row.provider_workspace_id===input.provider_workspace_id;
  const key=(account,person)=>JSON.stringify([account,person]);
  const evidence=new Map();
  for (const row of input.campaign_checks ?? []) {
    const id=key(row.account_id,row.person_id);
    check(bound(row) && !evidence.has(id));
    evidence.set(id,row);
  }
  const seen=new Set();
  for (const account of accounts) {
    const id=account.account_id;
    check(bound(account) && !seen.has(id));
    seen.add(id);
    check(account.routes.some(r=>r.system==='campaign' && r.account_id===id) &&
      new Set(account.routes.map(r=>key(r.system,r.account_id))).size===account.routes.length);
    const people=new Map(account.people.map(person=>[person.person_id,person]));
    check(people.size===account.people.length && new Set(account.people.map(p=>p.recipient_id)).size===people.size);
    for (const person of people.keys()) check(results.has(person));
    for (const [person,result] of results) {
      if (!people.has(person)) {
        result.holds.add('check_campaign_stops');
        continue;
      }
      const selected=key(id,person);
      checkPerson(input,account,people.get(person),evidence.get(selected),result);
      evidence.delete(selected);
    }
  }
  check(!evidence.size);
  return results;
}

// The send may concern a different job. Ask the owner to reconcile it,
// never count it as a conversation or claim that it reached the buyer.
export function campaignTaskHolds(review,activity,conversation) {
  if (!review) return [];
  const {latestSent,holds}=review;
  const overlapping=latestSent && activity?.calls.some(call=>
    call.direction==='outgoing' && ['no_answer','voicemail'].includes(call.outcome) &&
    (!conversation || compareStamp(call.at,conversation.at)>0) &&
    compareStamp(call.at,latestSent)<=0);
  return overlapping ? [...holds,'check_intervening_send'] : holds;
}
