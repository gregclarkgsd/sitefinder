import {followUpAdvice} from '../src/attemptReview.js';

// Internal verification only. Preserve the order in which the source tasks
// first raised each concern. Never include people, deal IDs or task titles.
const checks={
  objection:'Check that every active sequence has stopped for this objection.',
  opt_out:'Keep the opt-out in place and verify suppression across channels.',
  reply:'Ask the conversation owner to review the reply before another approach.',
  bounce:'Keep delivery on hold and verify the address in the source record.',
  leaver:'Verify current employment before relying on this contact.',
  uncertain_send:'Check the sending account for a delivery record before any retry.',
  pending_approach:'Find the queued approach and its owner before opening another one.',
  disputed_owner:'Reconcile the competing ownership claims in the shared record.',
  unknown_history:'Check the shared conversation history with the account owner.',
  stale_evidence:'Refresh the authorised evidence before relying on it.',
  check_quote_outcome:'Ask estimating to confirm the package decision separately from receipt.',
  verify_person:'Verify the buyer against the original task.',
  check_current_calls:'Check current phone calls in the authorised account.',
  campaign_denied:'Campaign history access was denied. Ask the authorised owner to check restrictions.',
  campaign_revoked:'Campaign access was withdrawn. Discard earlier checks and ask the owner to verify restrictions.',
  campaign_unavailable:'Campaign history is unavailable. Check it again before planning a follow-up.',
  campaign_stale:'Refresh the campaign history and confirm any stops across accounts.',
  campaign_not_configured:'An expected campaign account is not configured. Check the team settings and prior history.',
  campaign_unknown:'Confirm whether this account has campaigns involving the buyer.',
  check_call_order:'Two phone records share a timestamp. Verify the records and their order with the owner before relying on the call count.',
  check_owner:'Find the current task owner in the task system.',
  check_team_activity:'Check who last handled this buyer and agree the next step with them.',
  colleague_handling:'Confirm the next step with the colleague assigned to the task.',
  check_site_link:'Confirm the site reference on the original task.',
  check_project_assignment:'Reconcile the project assignment with the team.',
  review_project_reply:'Check the project reply with the conversation owner.',
  review_project_bounce:'Check the project bounce with the mailbox owner. Pause follow-up and do not try another channel.',
  check_sitefinder_hold:'Open the project and verify the contact restrictions and site status.',
  resolve_award_evidence:'Compare each dated claim with written confirmation for the same scope.',
  check_deal_fields:'Check both maintained deal fields with the owner.',
  check_deal_scope:'Verify the invitation, bidder and package against the tender record.',
  check_package_decision:'Verify the reported package decision with estimating.',
  confirm_callback_window:'Keep the promised window and confirm the precise date internally.',
  wait_for_callback:'Keep the agreed callback date ahead of any default review interval.',
  check_callback_outcome:'Check whether the agreed callback happened, its outcome and the current owner before planning another task.',
  review_existing_call:'A phone record falls on or after the promised day. Confirm what happened with the conversation owner before another approach.',
  resolve_conversation_owner:'Confirm the current owner and accepted handover in the source.',
  await_handover:'Check acceptance with the proposed new owner before following up.',
  conversation_with_colleague:'Ask the conversation owner to confirm who will follow up.',
  check_conversation_owner:'Verify who owns this conversation in the team record.',
  ...followUpAdvice,
};

function invitationKey(row,card) {
  const scope=row.invitation;
  if (!card.matched || !scope?.board_id) return null;
  return JSON.stringify([card.site_id,scope.board_id,scope.bidder_id,scope.package_id,scope.invitation_id]);
}

// One validated account snapshot. Share only a reason with the separate
// buyer groups. An unresolved identity can never establish a second buyer.
export function invitationChecks(rows,cards) {
  const seen=new Map(), checks=new Map();
  for (const [index,row] of rows.entries()) {
    const key=invitationKey(row,cards[index]);
    if (!key) continue;
    if (!seen.has(key)) seen.set(key,row.person_id);
    else if (!row.person_id || !seen.get(key)) checks.set(key,'verify_invitation_contacts');
    else if (seen.get(key)!==row.person_id && !checks.has(key)) checks.set(key,'coordinate_buyers');
  }
  return checks;
}

// Each buyer sees only their own task positions, including for a shared bid.
export function followUpReviews(tasks,rows,cards,invitationChecks) {
  const sites=new Map();
  for (const task of tasks) {
    const index=task.task_index;
    const {matched,site_id}=cards[index];
    if (!matched) continue;
    if (!sites.has(site_id)) sites.set(site_id,{work:new Map(),unlinked:[],count:0});
    const site=sites.get(site_id);
    site.count++;
    const key=invitationKey(rows[index],cards[index]);
    if (!key) {
      site.unlinked.push(task);
      continue;
    }
    if (!site.work.has(key)) site.work.set(key,[]);
    site.work.get(key).push(task);
  }
  const result=[];
  const covered=new Set();
  function review(group,reason) {
    for (const entry of group) entry.reasons.push(reason);
    result.push({reason,task_indices:group.map(t=>t.task_index),verification:checks[reason]});
  }
  for (const {work,unlinked,count} of sites.values()) {
    if (count>1 && unlinked.length) review(unlinked,'verify_follow_up_scope');
    for (const [key,group] of work) {
      if (invitationChecks.has(key)) review(group,invitationChecks.get(key));
      if (group.length<2) continue;
      const promises=new Set(group.filter(t=>t.agreed_callback).map(t=>JSON.stringify(t.agreed_callback)));
      if (promises.size) for (const entry of group) covered.add(entry);
      const disputed=promises.size>1 || (promises.size>0 && group.some(t=>t.reasons.includes('check_callback')));
      review(group,disputed?'reconcile_callbacks':'compare_follow_ups');
    }
  }
  // These entries already belong to one verified person. A promise can
  // pause a second approach without establishing that the bids are linked.
  const hasCommitment=entry=>entry.agreed_callback || entry.reasons.includes('check_callback');
  if (tasks.some(hasCommitment)) {
    const others=tasks.filter(entry=>!hasCommitment(entry) && !covered.has(entry));
    if (others.length) review(others,'coordinate_buyer_callback');
  }
  return result.sort((a,b)=>a.task_indices[0]-b.task_indices[0]);
}

export function taskChecks(tasks,followUps=[]) {
  const grouped=new Map();
  const scoped=new Set(followUps.map(check=>check.reason));
  for (const {task_index,reasons} of tasks) {
    for (const reason of reasons) {
      if (scoped.has(reason)) continue;
      if (!grouped.has(reason)) grouped.set(reason,{reason,task_indices:[],
        verification:checks[reason] ?? 'Ask the team to verify this hold in the source record.'});
      grouped.get(reason).task_indices.push(task_index);
    }
  }
  return [...grouped.values(),...followUps];
}
