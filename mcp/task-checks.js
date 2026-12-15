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
  check_callback:'Check the latest promised date against the call record.',
  check_quote_outcome:'Ask estimating to confirm the package decision separately from receipt.',
  verify_person:'Verify the buyer against the original task.',
  check_current_calls:'Check current phone calls in the authorised account.',
  check_owner:'Find the current task owner in the task system.',
  check_team_activity:'Check who last handled this buyer and agree the next step with them.',
  colleague_handling:'Confirm the next step with the colleague assigned to the task.',
  check_site_link:'Confirm the site reference on the original task.',
  check_project_assignment:'Reconcile the project assignment with the team.',
  review_project_reply:'Check the project reply with the conversation owner.',
  check_sitefinder_hold:'Open the project and verify the contact restrictions and site status.',
  resolve_award_evidence:'Compare each dated claim with written confirmation for the same scope.',
  check_deal_fields:'Check both maintained deal fields with the owner.',
  check_deal_scope:'Verify the invitation, bidder and package against the tender record.',
  check_package_decision:'Verify the reported package decision with estimating.',
  confirm_callback_window:'Keep the promised window and confirm the precise date internally.',
  wait_for_callback:'Keep the agreed callback date ahead of any default review interval.',
  resolve_conversation_owner:'Confirm the current owner and accepted handover in the source.',
  await_handover:'Check acceptance with the proposed new owner before following up.',
  conversation_with_colleague:'Ask the conversation owner to confirm who will follow up.',
  check_conversation_owner:'Verify who owns this conversation in the team record.',
};

export function taskChecks(tasks) {
  const grouped=new Map();
  for (const {task_index,reasons} of tasks) {
    for (const reason of reasons) {
      if (!grouped.has(reason)) grouped.set(reason,{reason,task_indices:[],
        verification:checks[reason] ?? 'Ask the team to verify this hold in the source record.'});
      grouped.get(reason).task_indices.push(task_index);
    }
  }
  return [...grouped.values()];
}
