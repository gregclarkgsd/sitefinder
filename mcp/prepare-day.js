// Private, caller-side join. Never register this as an MCP tool or include it
// in an API response. The caller owns the authenticated CRM and access checks.
import { z } from 'zod/v4';
import { compareStamp, instant, observed } from './evidence-time.js';
import { londonDay, siteDate, workspaceSitePattern } from '../src/projectInbox.js';
import { discoveryPeriods, priorityRules } from '../workspace-discovery.js';
import { openWorkspaceSession } from './workspace-session.js';
import { morningSections, validOrder, sourceCoverage } from '../src/morning.js';
import { correspondence, crmHandles, crmRecords, invitation } from '../src/correspondence.js';
import { callFields, reviewCallCard, submission } from '../src/callCard.js';
import { callTiming, missedCallPolicy, quoteReviewPolicy } from '../src/quoteReview.js';
import { compareTenders, tenderDates } from '../src/tenderReview.js';
import { conversationOwnership } from '../src/conversationOwner.js';
import { buyerProjects, callSummary, callbackActivity } from '../src/callHistory.js';
import { callbackFollowUp, commitmentReview, projectActionChecks } from '../src/commitmentReview.js';
import { callbackCalendar, teamCallDay } from '../src/attemptReview.js';
import { readTaskDates, taskDateReview, taskOverlaps } from '../src/taskDates.js';
import { dealEvidence } from '../src/dealEvidence.js';
import { privateRecordPicker } from './private-records.js';
import { taskChecks, followUpReviews, invitationChecks } from './task-checks.js';
import { campaignInputs, campaignTaskHolds, campaignTaskReviews } from './campaign-tasks.js';
import { isDeepStrictEqual } from 'node:util';

const key = z.string().min(1).max(200).refine(s => s.trim() === s && !/[\x00-\x1f]/.test(s));
const day = z.string().refine(s => siteDate(s) !== null);
const binding = {
  workspace_id:z.guid(), provider_workspace_id:key, operator_id:key,
};
const campaigns=campaignInputs(binding,key);
const manualList=z.strictObject({
  workspace_id:z.guid(),role:z.enum(['viewer','member','admin']),text:z.string().min(1),
});
const states = ['not_configured','unavailable','denied','stale','unknown'];
const config = z.strictObject({
  workspace_id:z.guid(), staging_revision:z.string().regex(/^[a-f0-9]{40}$/).optional(),
  role:z.enum(['viewer','member','admin']), provider_workspace_id:key.optional(), operator_id:key.optional(),
  crm_workspace_id:key.optional(),
  campaign_accounts:campaigns.accounts.optional(),
  order:z.union([z.literal('date'),z.array(z.enum(morningSections)).refine(validOrder)]).optional(),
  when_unconfigured:z.literal('overview').optional(),
  quote_review:quoteReviewPolicy.optional(),
  missed_call_review:missedCallPolicy.optional(),
  call_fields:callFields.optional(),
});
const preferences = z.strictObject({
  expected_workspace_id:z.guid().optional(),
  expected_revision:z.string().regex(/^[a-f0-9]{40}$/).optional(),
  new_since:z.enum(discoveryPeriods).optional(), priorities:priorityRules.optional(),
  team_fit:z.enum(['match','check','outside']).optional(),
  limit:z.number().int().min(1).max(10).optional(),
});
const award = z.strictObject({
  subject:z.enum(['main_contract','our_package']),
  outcome:z.enum(['won','lost','disputed','pending','expected','unknown']), at:instant,
});
const taskGrant = {
  state:z.literal('checked'), ...binding, authorised:z.literal(true),
  task_id:key, person_id:key, site_id:z.string().regex(workspaceSitePattern),
  invitation:invitation.omit({mailbox:true}).nullable(),
  checked_at:instant, valid_until:instant,
};
const inaccessible=z.strictObject({state:z.enum(states)});
const dealField=z.union([award,inaccessible]);
const deal=z.discriminatedUnion('state',[
  inaccessible,
  z.strictObject({
    ...taskGrant, deal_id:key, version:key,
    project_stage:dealField, project_status:dealField,
    latest_statement:award.omit({at:true}).extend({record_id:key}).nullable(),
  }),
]);
const conversationOwner = z.discriminatedUnion('state', [
  z.strictObject({state:z.enum([...states,'disputed'])}),
  z.strictObject({
    ...taskGrant, conversation_id:key, owner_id:key.nullable(), version:key,
    handover:z.strictObject({
      from_id:key, to_id:key, requested_at:instant, base_version:key,
      accepted:z.strictObject({by_id:key, at:instant, version:key}).nullable(),
    }).nullable(),
  }),
]);
const task = z.strictObject({
  ...binding, task_id:key, site_id:z.string().regex(workspaceSitePattern).nullable(),
  // Only supply a person ID after verifying their identity in this account.
  person_id:key.nullable(), owner_id:key.nullable(), due:day.nullable(),
  crm_links:z.strictObject({...taskGrant,crm_workspace_id:key,links:crmHandles}).optional(),
  conversation_owner:conversationOwner.optional(),
  follow_up_checks:z.union([inaccessible,z.strictObject({
    ...taskGrant, complete:z.boolean(), replies:z.enum(['clear','received','unknown']),
    team:z.enum(['clear','active','unknown']),
  })]).optional(),
  callback:z.union([z.strictObject({day}),z.strictObject({window:key})]).nullable(),
  current_calls:z.enum(['checked',...states]),
  holds:z.array(z.enum(['objection','opt_out','reply','bounce','leaver','uncertain_send',
    'pending_approach','disputed_owner','unknown_history','stale_evidence'])),
  crm_award:award.optional(), call_award:award.optional(), deal:deal.optional(),
  invitation:invitation.optional(),
  submission:submission.optional(),
});
// Only accept structured, task-linked evidence from the authorised caller.
// Native event IDs identify a call across retries. Imported rows are a
// separate history, never a substitute for checking the current source.
const activity = z.strictObject({
  ...binding, task_id:key, person_id:key, record_id:key, at:instant,
  outcome:z.enum(['spoke','no_answer','voicemail','callback_agreed',
    'price_acknowledged','opt_out','leaver','objection','unknown']),
});
const callRecord = z.discriminatedUnion('kind', [
  activity.extend({kind:z.literal('phone_call'), event_id:key,
    direction:z.enum(['outgoing','incoming','unknown']).optional()}),
  activity.extend({kind:z.literal('imported_activity')}),
]);
const source = z.discriminatedUnion('state', [
  z.strictObject({state:z.enum(states)}),
  z.strictObject({state:z.literal('checked'),...binding,checked_at:instant,
    valid_until:instant,tasks:z.array(task),call_records:z.array(callRecord).optional(),
    campaign_checks:campaigns.checks.optional()}),
]);

function check(value) {
  if (!value) throw Error('Cannot verify the briefing. Discard it and check the workspace and task source.');
}

function bound(scope, record) {
  return Object.keys(binding).every(k => record[k] === scope[k]);
}

// The board may be independent of any CRM. Every record must carry its
// own grant for this operator, board and exact site, including the award.
function presentTenders(scope, card, boardId, read, present, active) {
  const grant = {
    workspace_id:z.literal(scope.workspace_id), operator_id:z.literal(scope.operator_id),
    role:z.literal(scope.role), board_id:z.literal(boardId), site_id:z.literal(card.site_id),
    authorised:z.literal(true),
  };
  const notice = z.strictObject({...grant,company:key,source:z.enum(['client_notice','report']),day})
    .transform(({company,source,day})=>({company,source,day}));
  const bid = z.strictObject({...grant,bidder_id:key,package_id:key,invitation_id:key,
    ...tenderDates,
    bidder:key,trade:key,reference:key,day,
    submitted_day:day.optional(),receipt_day:day.optional(),replaces:key.optional(),
    status:z.enum(['pricing','submitted','received']),
    outcome:z.enum(['unknown','reported','disputed','confirmed_won','confirmed_lost']),
  });
  try {
    const board = z.strictObject({...grant,checked_at:instant,valid_until:instant,
      award:notice.nullable(),rows:z.array(bid)}).parse(read());
    const capturedDay = londonDay(board.checked_at);
    const fresh = ()=>active() && !observed(board.valid_until);
    if (!observed(board.checked_at) || !fresh() || board.award?.day > capturedDay ||
        board.rows.some(row=>row.day > capturedDay)) return false;
    const scopes = board.rows.map(r=>JSON.stringify([r.bidder_id,r.package_id,r.invitation_id]));
    const rows = board.rows.map(({bidder,trade,reference,day,status,outcome,submitted_day,receipt_day,replaces,
      return_by,buying,trade_start})=>
      ({bidder,trade,reference,day,status,outcome,...(submitted_day && {submitted_day}),
        ...(return_by && {return_by}),...(buying && {buying}),...(trade_start && {trade_start}),
        ...(receipt_day && {receipt_day}),...(replaces && {replaces})}));
    const comparison = compareTenders({
      listedAward:card.project.awarded_to ?? null, award:board.award,
      rows, today:londonDay(Date.now()),
    },scopes);
    return fresh() && present(comparison)===true && fresh();
  } catch {
    // No private source, comparison or presenter errors leave the caller.
    return false;
  }
}

function taskHistory(input) {
  const tasks = new Map(input.tasks.map(row=>[row.task_id,row]));
  const history = new Map(), records = new Map(), events = new Map();
  for (const record of input.call_records ?? []) {
    const row = tasks.get(record.task_id);
    const current = record.kind==='phone_call';
    check(bound(input,record) && row?.person_id===record.person_id &&
      compareStamp(record.at,input.checked_at)<=0 && (!current || row.current_calls==='checked'));
    const key = record.kind + ':' + record.record_id;
    // A different record for the same event is a possible duplicate already
    // in the source. Never count it twice or silently pick one.
    const previous = records.get(key);
    if (previous) {
      check(previous.task_id===row.task_id && previous.event_id===record.event_id &&
        previous.direction===record.direction && previous.outcome===record.outcome && compareStamp(previous.at,record.at)===0);
      continue;
    }
    records.set(key,record);
    if (current) {
      check(!events.has(record.event_id));
      events.set(record.event_id,key);
    }
    if (!history.has(row.task_id)) history.set(row.task_id,{calls:[],imported:[]});
    const group = history.get(row.task_id);
    // The private join needs the exact native record. callSummary strips
    // identifiers before any history leaves this function's caller.
    (current ? group.calls : group.imported).push({at:record.at,outcome:record.outcome,
      ...(current && {record_id:record.record_id,direction:record.direction})});
  }
  return history;
}

function verifyTaskGrant(input,row,record) {
  const {mailbox,...invitationScope}=row.invitation ?? {};
  check(bound(input,record) && record.task_id===row.task_id && record.person_id===row.person_id &&
    record.site_id===row.site_id && isDeepStrictEqual(record.invitation,row.invitation ? invitationScope : null) &&
    compareStamp(record.checked_at,input.checked_at)===0 && compareStamp(record.valid_until,input.valid_until)>=0);
}

function verifyDeals(input,history) {
  const reviews=new Map(), versions=new Map();
  for (const row of input.tasks) {
    const {deal}=row;
    if (!deal) continue;
    // One representation per task. Never silently prefer the legacy field.
    check(!row.crm_award && !row.call_award);
    let call;
    if (deal.state==='checked') {
      verifyTaskGrant(input,row,deal);
      const {deal_id,version,project_stage,project_status,latest_statement}=deal;
      const {board_id,bidder_id,package_id}=deal.invitation ?? {};
      const facts={version,project_stage,project_status,site:workspaceSitePattern.exec(row.site_id)[1],
        board_id,bidder_id,package_id};
      if (versions.has(deal_id)) check(isDeepStrictEqual(facts,versions.get(deal_id)));
      versions.set(deal_id,facts);
      check([project_stage,project_status].every(field=>!field.at || compareStamp(field.at,input.checked_at)<=0));
      if (latest_statement) {
        const records=history.get(row.task_id)?.calls ?? [];
        const record=records.find(item=>item.record_id===latest_statement.record_id);
        const latest=callSummary(row.current_calls,history.get(row.task_id)).latest_conversation;
        check(record && latest && compareStamp(record.at,latest.at)===0 && record.outcome===latest.outcome &&
          records.filter(item=>compareStamp(item.at,latest.at)===0).length===1);
        call={at:record.at,subject:latest_statement.subject,outcome:latest_statement.outcome};
      }
    }
    reviews.set(row.task_id,{...dealEvidence(deal,call),
      call_comparison:call ? 'linked' : deal.state!=='checked' || row.current_calls!=='checked' ||
        !input.call_records ? 'unavailable' : 'no_statement'});
  }
  return reviews;
}

// Only use an ownership read that covers the same snapshot and the full
// briefing lifetime. Conflicting accounts fail before any site IDs leave.
function verifyOwnership(input) {
  const seen = new Map(), disputed = new Set();
  for (const row of input.tasks) {
    const record=row.conversation_owner;
    if (record?.state!=='checked') continue;
    verifyTaskGrant(input,row,record);
    const {conversation_id,owner_id,version,handover}=record;
    check(!handover || (compareStamp(handover.requested_at,input.checked_at)<=0 &&
      (!handover.accepted || compareStamp(handover.accepted.at,input.checked_at)<=0)));
    const claim={owner_id,version,handover};
    if (seen.has(conversation_id) && !isDeepStrictEqual(seen.get(conversation_id),claim)) disputed.add(conversation_id);
    seen.set(conversation_id,claim);
    if (row.holds.includes('disputed_owner')) disputed.add(conversation_id);
  }
  return disputed;
}

function reviewTask(row, index, card, operator, calendar, history, disputed, review) {
  const reasons = new Set(row.holds);
  const actions=card.matched ? [card.project.sitefinder_review,card.project.additional_action].filter(a=>a!=null) : [];
  if (actions.length) reasons.add('check_project_actions');
  if (card.matched && card.project.project_task_check) reasons.add('check_project_tasks');
  const follow=row.follow_up_checks;
  if (follow) {
    if (follow.replies==='received') reasons.add('reply');
    if (follow.team==='active') reasons.add('check_team_activity');
    if (!follow.complete || follow.replies==='unknown' || follow.team==='unknown') reasons.add('unknown_history');
  }
  for (const {outcome,at} of [...(history?.calls ?? []),...(history?.imported ?? [])]) {
    if (['objection','opt_out','leaver'].includes(outcome)) reasons.add(outcome);
    if (outcome==='callback_agreed') {
      const agreed=teamCallDay(at,calendar.time_zone);
      if (!agreed || !row.callback || row.callback.day < agreed) reasons.add('check_callback');
    }
    if (outcome==='price_acknowledged') reasons.add('check_quote_outcome');
  }
  if (!row.person_id) reasons.add('verify_person');
  if (row.current_calls !== 'checked') reasons.add('check_current_calls');
  if (!row.owner_id) reasons.add('check_owner');
  else if (row.owner_id !== operator) reasons.add('colleague_handling');
  if (!card.matched) reasons.add('check_site_link');
  else {
    const p = card.project;
    if (!['mine','unknown'].includes(p.tracking_assignee))
      reasons.add('check_project_assignment');
    if (p.contact === 'Reply received' || p.last_contact?.label === 'Reply received')
      reasons.add('review_project_reply');
    if (p.bounce_review) reasons.add('review_project_bounce');
    if (p.needs_review || p.queued || p.site_check_needed || p.site_status!=='open' || p.package_hold)
      reasons.add('check_sitefinder_hold');
  }
  const {crm_award:crm,call_award:call} = row;
  if (review?.conflicts.length) reasons.add('resolve_award_evidence');
  if (review?.missing.length) reasons.add('check_deal_fields');
  if (row.deal?.state==='checked' && review.call_comparison==='unavailable') reasons.add('check_current_calls');
  if (review && !row.invitation?.board_id && review.evidence.some(item=>item.subject==='our_package'))
    reasons.add('check_deal_scope');
  if (review?.package_decision_reported) reasons.add('check_package_decision');
  if ([crm,call].some(a=>a?.outcome==='disputed') ||
      (crm && call && crm.subject===call.subject && crm.outcome!==call.outcome))
    reasons.add('resolve_award_evidence');
  // Never coerce "late January" to a specific day, or move a CRM deadline.
  const promise=row.callback && commitmentReview({today:calendar.day,callback:row.callback,taskDay:row.due});
  if (promise?.state==='window') reasons.add('confirm_callback_window');
  if (promise?.state==='future') reasons.add('wait_for_callback');
  if (promise?.state==='past' && !reasons.has('check_callback')) reasons.add('check_callback_outcome');
  const ownership=conversationOwnership(operator,row.owner_id,row.conversation_owner,
    row.holds.includes('disputed_owner') || disputed.has(row.conversation_owner?.conversation_id));
  if (ownership.check) reasons.add(ownership.check);
  const {current,imported,latest_conversation,unanswered_since,check_call_order}=callSummary(row.current_calls,history);
  if (check_call_order) reasons.add('check_call_order');
  return {
    task_index:index, due:row.due, agreed_callback:row.callback, ownership,
    project_assignment:card.matched ? {
      status:card.project.tracking_assignee ?? 'verify',tracking_updated_at:card.project.tracking_updated_at ?? null,
    } : null,
    ...(card.matched && card.project.project_task_check && {project_task_check:card.project.project_task_check}),
    ...(card.matched && card.project.project_task_day && {project_task_day:card.project.project_task_day}),
    ...(actions.length && {project_action_checks:projectActionChecks(actions,calendar.time_zone,row.callback?.day)}),
    ...(promise && {callback_check:promise}),
    ...(history && {call_history:{calls:current,imported}}),
    latest_conversation,unanswered_since,
    current_calls:row.current_calls, reasons:[...reasons],
    ...(crm && {crm_award:crm}), ...(call && {call_award:call}),
    ...(review && {deal_review:review}),
  };
}

// Caller supplies only authorised structured evidence. Keep prices, names,
// phone numbers, call bodies, attachments and links in the originating app.
// Output indices refer to the original ordered task list, never to a bidder.
export async function prepareDay(agent, configuration, taskSource, options={}) {
  return (await preparePrivateDay(agent,configuration,taskSource,options)).day;
}

// Hand only the shared day to the briefing UI. selectRecord and
// reviewTaskList stay in the private caller, outside the MCP tool list.
export async function preparePrivateDay(agent, configuration, taskSource, options={}) {
  const parsed = config.safeParse(configuration);
  const supplied = source.safeParse(taskSource);
  const settings = preferences.safeParse(options);
  check(parsed.success && supplied.success && settings.success);
  const scope = parsed.data, input = supplied.data;
  check(!scope.quote_review || scope.quote_review.workspace_id===scope.workspace_id);
  check(!scope.missed_call_review || scope.missed_call_review.workspace_id===scope.workspace_id);
  const checked = input.state === 'checked';
  const rows = checked ? input.tasks : [];
  if (checked) {
    check(bound(scope,input) && rows.every(row=>bound(scope,row)));
    check(new Set(rows.map(row=>row.task_id)).size === rows.length);
    for (const row of rows) {
      if (row.crm_links) {
        check(row.invitation && row.crm_links.crm_workspace_id===scope.crm_workspace_id);
        verifyTaskGrant(input,row,row.crm_links);
      }
      if (row.follow_up_checks?.state==='checked') verifyTaskGrant(input,row,row.follow_up_checks);
    }
    const captured = input.checked_at;
    check(compareStamp(captured,input.valid_until)<0 && observed(captured) && rows.every(row=>
      [row.crm_award,row.call_award].every(a=>!a || compareStamp(a.at,captured)<=0)));
  }
  const reviews=checked ? campaignTaskReviews(scope,input) : null;
  const history = checked ? taskHistory(input) : null;
  const deals = checked ? verifyDeals(input,history) : null;
  const disputed = checked ? verifyOwnership(input) : null;
  let validUntil=checked ? input.valid_until : null;
  const expired = () => checked && observed(validUntil);
  const state = expired() ? 'stale' : input.state;
  const refs = state==='checked' ? rows.map(row=>row.site_id) : undefined;
  const prefs = settings.data;
  check((!prefs.expected_workspace_id || prefs.expected_workspace_id === scope.workspace_id) &&
    (!prefs.expected_revision || prefs.expected_revision === scope.staging_revision));
  // A single SDK read can span multiple batches. Recheck the supplied
  // lifetime on both sides of the transport, including subsequent pages.
  const guarded = {async callTool(request) {
    check(!refs || !expired());
    const response = await agent.callTool(request);
    check(!refs || !expired());
    return response;
  }};
  const session = await openWorkspaceSession(guarded,scope.workspace_id,scope.staging_revision);
  check(session.identity.role === scope.role);
  const profile=session.identity.workspace_morning;
  const channels=session.identity.workspace_focus?.channels;
  const started=Date.now();
  const teamDay=callbackCalendar(session.identity.workspace_focus?.time_zone,started);
  const registerDay=callbackCalendar(undefined,started);
  const calendar=refs && teamDay;
  if (refs) {
    check(calendar);
    // The task deadline and the buyer's promise both use the team's day.
    if (rows.length && compareStamp(calendar.refresh_at,validUntil)<0)
      validUntil=calendar.refresh_at;
  }
  const restrictions=()=>channels ? {channel_review:{...channels,contact_authorised:false}} : {};
  const order=scope.order ?? profile?.order;
  const unconfigured=scope.when_unconfigured==='overview' && order===undefined && profile===undefined;
  const overview=unconfigured || order==='date';
  check(overview || validOrder(order));
  // Reject contradictory provider evidence before passing any task site IDs.
  check(!(checked && profile?.task_source==='not_configured'));
  async function verified(read) {
    const result = await read();
    await session.confirmRole();
    check(!refs || !expired());
    return result;
  }
  const morning = await verified(()=>session.morningReview(refs,prefs));
  const {review, tasks, task_coverage} = morning;
  // Keep manual selections separate from the authenticated task source.
  // Preserve the original indices privately even if a caller later changes
  // a displayed card. A shared reference does not establish a shared buyer.
  const positions=new Map();
  tasks?.cards.forEach((card,i)=>{
    if (!card.matched) return;
    if (!positions.has(card.site_id)) positions.set(card.site_id,[]);
    positions.get(card.site_id).push(i);
  });
  async function reviewTaskList(selection) {
    const parsed=manualList.safeParse(selection);
    check(parsed.success && parsed.data.workspace_id===scope.workspace_id && parsed.data.role===scope.role);
    const list=readTaskDates(parsed.data.text);
    check(list.invalid===null && teamDay && registerDay);
    const end=[teamDay.refresh_at,registerDay.refresh_at,...(refs?[validUntil]:[])]
      .sort(compareStamp)[0];
    const active=()=>check(!observed(end));
    active();
    const ids=list.rows.map(row=>row.reference?.slice(4) ?? null);
    const overlaps=taskOverlaps(list.rows);
    await session.confirmRole();
    active();
    const linked=await verified(()=>session.taskCards(ids));
    active();
    const results=list.rows.map(({due,callback,reference},i)=>{
      const card=linked.cards[i], project=card.project;
      const id=ids[i];
      return {
        row:i+1,due,promised:callback?.day ?? null,...taskDateReview(teamDay.day,due,callback),
        reference:reference ?? null,repeated:!!overlaps[i],overlap:overlaps[i],
        link:!id?'not_supplied':card.matched?'matched':'unresolved',
        existing_task_indices:refs && card.matched ? [...(positions.get(id) ?? [])] : null,
        project:card.matched ? {
          name:project.project,contact:project.contact,needs_review:project.needs_review,
          queued:project.queued,assignment:project.tracking_assignee ?? 'unknown',
          project_task_check:project.project_task_check ?? null,
          checks:card.checks.checks,
        } : null,
      };
    });
    active();
    return {rows:results,day:teamDay.day,time_zone:teamDay.time_zone,valid_until:end,
      coverage:'manual_selection_only',task_coverage,contact_authorised:false};
  }
  const cards = [];
  const matched = new Set();
  if (refs) {
    check(tasks.cards.length===rows.length);
    const people = new Map();
    for (const [i,row] of rows.entries()) {
      if (tasks.cards[i].matched) matched.add(i);
      // Two missing identities never imply the same person. Keep all task
      // positions, including multiple scopes for the same site and buyer.
      let group = row.person_id && people.get(row.person_id);
      if (!group) {
        group = {tasks:[],holds:[]};
        if (row.person_id) people.set(row.person_id, group);
        cards.push(group);
      }
      const activity=history.get(row.task_id) ?? (input.call_records ? {calls:[],imported:[]} : null);
      const entry = reviewTask(row,i,tasks.cards[i],scope.operator_id,calendar,
        activity,disputed,deals.get(row.task_id));
      for (const reason of campaignTaskHolds(reviews.get(row.person_id),activity,entry.latest_conversation))
        if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
      group.tasks.push(entry);
    }
  }
  const privateTasks=new Map();
  const sharedBids=refs ? invitationChecks(rows,tasks.cards) : new Map();
  for (const group of cards) {
    const followUps=followUpReviews(group.tasks,rows,tasks.cards,sharedBids);
    for (const entry of group.tasks) {
      if (entry.callback_check && entry.reasons.includes('check_callback')) {
        entry.callback_check={state:'conflict',task_vs_callback:null,review_vs_callback:null,
          advice:'A later call records a callback agreement. Confirm the promised date with its owner.',
          contact_authorised:false};
      } else if (entry.callback_check && entry.reasons.includes('reconcile_callbacks')) {
        entry.callback_check={state:'conflict',task_vs_callback:null,review_vs_callback:null,
          advice:'Keep the original records. Confirm the promises with the owner before planning a follow-up.',
          contact_authorised:false};
      }
      if (entry.callback_check?.state==='conflict' && entry.project_action_checks)
        for (const action of entry.project_action_checks) action.position=null;
      if (['today','past'].includes(entry.callback_check?.state)) {
        const row=rows[entry.task_index];
        const calls=row.person_id && input.call_records && row.current_calls==='checked'
          ? history.get(row.task_id)?.calls ?? [] : null;
        const activity=callbackActivity(calls,row.callback.day,calendar.time_zone);
        if (!['unavailable','none_recorded'].includes(activity)) entry.reasons.push('review_existing_call');
        const owner=entry.ownership;
        entry.callback_check.follow_up=callbackFollowUp(
          owner.handover==='pending'?'pending':owner.conversation,activity);
      }
    }
    group.to_check=taskChecks(group.tasks,followUps);
    group.holds=[...new Set(group.to_check.map(item=>item.reason))];
    const checkCallback=new Set(group.tasks.filter(t=>t.reasons.includes('check_callback') ||
      t.reasons.includes('coordinate_buyer_callback')).map(t=>t.task_index));
    for (const {reason,task_indices} of followUps) {
      if (reason!=='compare_follow_ups' && reason!=='reconcile_callbacks') continue;
      const promised=task_indices.some(i=>rows[i].callback);
      for (const i of task_indices) {
        if (reason==='reconcile_callbacks' || (promised && !rows[i].callback)) checkCallback.add(i);
      }
    }
    const privateChecks=structuredClone(group.to_check);
    const indices=group.tasks.map(entry=>entry.task_index);
    // Bind the restriction to this buyer before exposing the editable brief.
    // A leaver report also makes the recorded employer and title unreliable.
    const numberHold=['leaver','opt_out','objection','suppression'].find(reason=>group.holds.includes(reason))
      ?? (indices.some(i=>tasks.cards[i].project?.contact==='Do not contact') ? 'do_not_contact' : undefined);
    // Copy the minimum project data before returning the mutable morning
    // review. Recheck the same digest and role when the user opens a card.
    const linked=group.tasks.map(({task_index:index,reasons})=>{
      const {matched,project}=tasks.cards[index];
      const site=matched ? {site_id:project.site_id,project:project.project,
        site_status:project.site_status,site_check_needed:project.site_check_needed,
        review_required:reasons.length>0} : null;
      return {row:rows[index],site,index};
    });
    for (const entry of group.tasks) {
      privateTasks.set(entry.task_index,{
        entry:{...structuredClone({...entry,holds:group.holds}),to_check:privateChecks},indices,linked,
        checkCallback:checkCallback.has(entry.task_index),numberHold,
      });
    }
  }
  async function selectedTask(index) {
    check(Number.isInteger(index) && matched.has(index) && !expired());
    const row = rows[index];
    const fresh = await verified(()=>session.taskCards([row.site_id]));
    const [card] = fresh.cards;
    check(card.matched);
    const target = {workspace_id:scope.workspace_id, role:scope.role,
      operator_id:scope.operator_id, provider_workspace_id:scope.provider_workspace_id,
      site_id:card.site_id, task_id:row.task_id};
    return {row,card,target};
  }
  function resolveLinks({row,target},crm,read,present) {
    const focus=session.identity.workspace_focus;
    if (crm) {
      if (focus?.crm!=='external' || !row.crm_links) {
        const state=focus?.crm==='not_configured'?'not_configured':'unknown';
        return {states:{project:state,company:state,person:state}};
      }
      const {links,invitation,crm_workspace_id,checked_at}=row.crm_links;
      return crmRecords({...target,...invitation,person_id:row.person_id,crm_workspace_id,
        links,checked_at,valid_until:input.valid_until},channel=>expired()?null:read(channel),present);
    }
    if (!row.invitation) return {states:null};
    // The task account is not evidence of the selected CRM. Keep the
    // original declaration private, independent of the returned summary.
    const {crm:crmSource,mail}=sourceCoverage(focus,profile,state);
    const blocked={
      deal:crmSource.practice==='external' && !scope.crm_workspace_id ? 'unknown' : crmSource.practice,
      email:mail.practice,
    };
    const task_window={checked_at:input.checked_at,valid_until:input.valid_until};
    const result=correspondence({...row.invitation,...target,crm_workspace_id:scope.crm_workspace_id,task_window},
      channel=>expired() || (channel!=='folder' && blocked[channel]!=='external') ? null : read(channel),present);
    return {
      open:result.open,
      get states(){
        const states=result.states;
        for (const [channel,practice] of Object.entries(blocked))
          if (practice==='not_configured' || practice==='unknown') states[channel]=practice;
        return states;
      },
    };
  }
  async function recordStates(index,read,crm) {
    const selection=await selectedTask(index);
    const {states}=resolveLinks(selection,crm,read);
    check(!expired());
    return {reference:selection.card.manual_reference,states,contact_authorised:false};
  }
  // Section order is a contractor preference. These are references into the
  // original review so one quote or project is never a second assigned task.
  const counts=review.morning_counts;
  check(counts && counts.team_actions+counts.due_quotes===review.daily_review.total &&
    counts.due_quotes===review.quotes_due.total && counts.undated_quotes===review.morning_undated?.total);
  const dailySection=(section,total)=>({
    total, examples:review.daily_review.examples.filter(row=>row.morning_section===section),
    continuation:'Route each nextDailyPage by morning_section. The first page may contain only one section.',
  });
  // Grouping by buyer can interleave the original task positions. Keep
  // one separate date index in source order, including unmatched tasks.
  const date_review=refs ? rows.map(({due,callback},task_index)=>{
    const {reasons,callback_check}=privateTasks.get(task_index).entry;
    const disputed=reasons.includes('check_callback') || reasons.includes('reconcile_callbacks');
    return {task_index,...taskDateReview(calendar.day,due,callback,disputed),
      ...(callback_check?.follow_up && {follow_up:{...callback_check.follow_up}})};
  }) : null;
  const personalTasks={source:state,cards:refs ? cards : null,date_review,
    ...(calendar && {callback_calendar:{...calendar},valid_until:validUntil})};
  const content = {
    tasks:{...personalTasks,sitefinder:dailySection('tasks',counts.team_actions)},
    tenders:{due:dailySection('tenders',counts.due_quotes),undated:review.morning_undated,award_checks:review.quote_award_checks},
    discovery:{new_work:review.new_without_contact,ranked:review.new_business_shortlist,
      companies:review.morning_companies,catch_up:review.catch_up ?? null,
      ...(review.discovery_unavailable && {discovery_unavailable:review.discovery_unavailable}),
      ...(review.import_checks && {import_checks:review.import_checks}),
      ...(review.bounce_check && {bounce_check:review.bounce_check}),
      buyer_checks:review.buyer_checks,changed:review.new_since==='review' ? review.updated_since_review : review.updated_in_period},
  };
  // Do not treat cards or due reviews as instructions to approach someone.
  const day={
    morning, sections:overview ? [{
      name:'overview',daily:review.daily_review,undated:review.morning_undated,
      tasks:personalTasks,award_checks:review.quote_award_checks,discovery:content.discovery,
    }] : order.map(name=>({name,...content[name]})),
    source_coverage:sourceCoverage(session.identity.workspace_focus,profile,state),
    ...restrictions(),
    order_source:unconfigured ? 'unconfigured' : scope.order ? 'caller' : 'workspace',
    checked_at:checked ? input.checked_at : null, contact_authorised:false,
    // Private caller checks the corresponding source. Neither the source
    // identifiers nor a navigation capability go to SiteFinder or the model.
    correspondenceFor:(index,read)=>recordStates(index,read,false),
    crmRecordsFor:(index,read)=>recordStates(index,read,true),
    async reviewTenders(siteId, boardId, read, present) {
      const unavailable = {state:'unavailable',contact_authorised:false};
      if (!scope.operator_id || typeof siteId!=='string' || workspaceSitePattern.exec(siteId)?.[1]!==siteId ||
          !boardId || !invitation.shape.board_id.safeParse(boardId).success ||
          typeof read!=='function' || typeof present!=='function') return unavailable;
      // Only the canonical site number is sent. Role and briefing snapshot
      // checks must succeed before asking the private board for any rows.
      const {cards:[card]} = await verified(()=>session.taskCards([siteId]));
      if (!card.matched || card.site_id!==siteId) return unavailable;
      const active = ()=>!refs || !expired();
      const shown = presentTenders(scope,card,boardId,read,present,active);
      check(active());
      return shown ? {state:'review',contact_authorised:false} : unavailable;
    },
    async reviewCall(index, read, present) {
      const {row,card,target}=await selectedTask(index);
      if (!row.invitation || !row.person_id) return {state:'unavailable',contact_authorised:false};
      const {bidder_id,package_id,invitation_id,board_id}=row.invitation;
      const {entry,indices,linked,checkCallback,numberHold}=privateTasks.get(index);
      const {site_id,project,location,contractor,stage,awarded_to}=card.project;
      // A site's listed contractor and its portfolio need not be the bidder.
      // Omit site-level pricing and company histories from a private bid card.
      const listing={site_id,project,location,contractor,stage,awarded_to,bidder_match:'unverified'};
      const result=reviewCallCard({...target,bidder_id,package_id,invitation_id,board_id,task_checked_at:input.checked_at,
        person_id:row.person_id,submission:row.submission ?? null,call_fields:scope.call_fields,number_hold:numberHold},
        (...args)=>expired() ? null : read(...args),
        details=>{
          // Later board evidence belongs to this private selection only.
          // Keep the original day and any agreed callback intact.
          const task=structuredClone(entry);
          const revision=details.revision_check;
          if (revision?.hold) {
            task.holds.push(revision.hold);
            task.reasons.push(revision.hold);
            task.to_check.push({reason:revision.hold,task_indices:[index],verification:revision.advice});
          }
          return present({...details,
            valid_until:compareStamp(details.valid_until,validUntil)<0 ? details.valid_until : validUntil,
            ...restrictions(),
            buyer_projects:details.buyer ? buyerProjects({...row,site_id},linked) : null,
            timing:checkCallback ? {basis:'check_callback',day:null,contact_authorised:false} : callTiming({
              checkCallOrder:entry.reasons.includes('check_call_order'),
              submissionExpected:!!row.submission,
              workspace:scope.workspace_id,policy:scope.quote_review,submittedAt:details.submission_dates?.submitted_at,
              callback:entry.agreed_callback,due:entry.due,
              held:!details.buyer || task.holds.length>0 || indices.length>1 ||
                [entry.crm_award,entry.call_award].some(a=>a?.subject==='our_package' && ['won','lost'].includes(a.outcome)),
            },{
              policy:scope.missed_call_review, checks:row.follow_up_checks,
              calls:input.call_records ? history.get(row.task_id)?.calls ?? [] : null,
              mail:session.identity.workspace_focus?.mail,
              channels,
              zone:session.identity.workspace_focus?.time_zone,
            }),
            task:{...task,callback_calendar:{...calendar},related_task_indices:indices.filter(i=>i!==index)},listing,
            site_checks:card.checks});
        },()=>!expired());
      check(!expired());
      return result;
    },
    nextDailyPage:limit=>verified(()=>session.nextDailyPage(refs,limit)),
    nextUndatedPage:limit=>verified(()=>session.nextUndatedPage(refs,limit)),
    nextResearchPage:limit=>verified(()=>session.nextResearchPage(refs,limit)),
    nextRankedPage:cursor=>verified(async()=>{
      check(cursor != null);
      const next = await session.morningReview(refs,{...prefs,shortlist_cursor:cursor});
      return next.review.new_business_shortlist;
    }),
  };
  check(!refs || !expired());
  return {day,reviewTaskList,selectRecord:privateRecordPicker(selectedTask,resolveLinks,expired)};
}
