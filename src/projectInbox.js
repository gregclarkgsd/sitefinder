const london = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit',
});
export function londonDay(time) {
  const date = new Date(time);
  if (!time || !Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(london.formatToParts(date).map(p=>[p.type,p.value]));
  return [parts.year,parts.month,parts.day].join('-');
}
export const emptyInbox = {view:'all',period:'',since:'',until:'',includeQueued:true};

// Workspace date columns are calendar dates, not timestamps. A site finish
// is a planning signal, never evidence of a package start or contract award.
export function siteDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return null;
  const date = Date.parse(value);
  return Number.isFinite(date) && new Date(date).toISOString().startsWith(value) ? value : null;
}

export function siteFinishQuarter(project) {
  if (project.SiteClosed !== false || siteCheckNeeded(project)) return null;
  const start = siteDate(project.SiteStartDate);
  const end = siteDate(project.SiteEndDate);
  if (!end || (project.SiteStartDate != null && (!start || start > end))) return null;
  return end.slice(0,4) + '-Q' + Math.ceil(Number(end.slice(5,7)) / 3);
}

export const siteQuarterPattern = /^[1-9]\d{3}-Q[1-4]$/;
export function matchesSiteFinish(project, quarter) {
  if (!quarter) return true;
  if (project.SiteClosed === true) return false;
  return (siteFinishQuarter(project) ?? 'unknown') === quarter;
}

// Internal review dates are not permission to make contact.
export function quoteTiming(project, today = londonDay(Date.now())) {
  const review = project.Contact?.quoteReview;
  if (!review) return null;
  const date = londonDay(review.at);
  if (!date) return 'No date';
  return date < today ? 'Overdue' : date === today ? 'Today' : 'Upcoming';
}

const quoteBuckets = {overdue:'Overdue', today:'Today', upcoming:'Upcoming', undated:'No date'};
export const quoteFilters = ['all', 'due', 'undated_without_action', ...Object.keys(quoteBuckets)];

// Compare only a returned price with the main award. A stale CCS listing
// can require a contractor check even when we priced the eventual winner.
export const quoteAwardLabels = {
  different: 'Different award name',
  same: 'Same award name',
  pending: 'Awaiting award',
  pricing: 'Still pricing',
  unknown: 'Quote details missing',
};
export const quoteAwards = Object.keys(quoteAwardLabels);

export function contractorNameKey(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g,' ').toLowerCase() : '';
}

// The listed contractor's ID and job history must never follow a different
// award name. Research the recorded name without attributing the package.
export function awardResearch(project) {
  const item=project.Package;
  if (item?.stage!=='Live' || !checkedConversationReference(project) ||
      !contractorNameKey(item.stage_source) || !contractorNameKey(item.awarded_to)) return null;
  const company=item.awarded_to.trim();
  if (company.length>240 || /[\u0000-\u001f\u007f]/.test(company)) return null;
  const winner=contractorNameKey(company);
  const relation=value=>!contractorNameKey(value) ? 'unknown' :
    contractorNameKey(value)===winner ? 'same_name' : 'different_name';
  const listed=relation(project.MainContractor);
  const priced=item.quote_status==='Returned' || item.quote_status==='Pricing'
    ? relation(item.priced_for) : 'unknown';
  if (listed==='same_name' && priced!=='different_name') return null;
  return {
    company_check:{company},listed_contractor:listed,pricing_company:priced,
    basis:'Recorded main award name only. Verify the company, package availability and buyer separately.',
    contact_authorised:false,lookup_authorised:false,
  };
}

// A tender can have several genuine bidders. Only compare the evidence
// for this job. A matching name cannot clear a recorded contractor change.
export function tenderBidderCheck(project) {
  const item=project.Package;
  if (item?.stage!=='Tender' || item.awarded_to!=null ||
      !['Pricing','Returned'].includes(item.quote_status) || !contractorNameKey(item.priced_for)) return null;
  const listed=contractorNameKey(project.MainContractor);
  const different=listed && listed!==contractorNameKey(item.priced_for);
  const changed=contractorChangeAt(project);
  if (!different && !changed) return null;
  return {
    ...(changed && {contractor_changed_at:changed}),
    reason:different?'different_names':'listing_changed',
    label:different?'Bidder differs from listing':'Contractor listing changed',
    check:'Confirm the bidder, package and buyer with estimating. Keep each bidder’s price private. No main award is recorded.',
    contact_authorised:false,
  };
}

export function quoteAward(item) {
  if (item?.quote_status === 'Pricing') return 'pricing';
  const recipient = contractorNameKey(item?.priced_for);
  if (!recipient || item?.quote_status !== 'Returned') return 'unknown';
  if (item.stage === 'Tender' && item.awarded_to == null) return 'pending';
  const winner = contractorNameKey(item.awarded_to);
  if (!winner || item.stage !== 'Live') return 'unknown';
  return winner === recipient ? 'same' : 'different';
}

export function matchesQuoteAward(project, filter) {
  return filter === undefined || Boolean(project.Contact?.quoteReview &&
    project.Package !== undefined && quoteAward(project.Package) === filter);
}

export function matchesQuote(project, filter, today) {
  if (filter === undefined) return true;
  const timing = quoteTiming(project, today);
  if (!timing) return false;
  if (filter === 'all') return true;
  if (filter === 'undated_without_action') {
    const day=projectTaskDay(project);
    return timing==='No date' && !actionDueBy(project,today) && (!day || day>today);
  }
  if (filter === 'due') return timing === 'Today' || timing === 'Overdue';
  return timing === quoteBuckets[filter];
}

// Order the complete review list before pagination. A missing team deadline
// must never outrank an overdue quote, even on a newly arrived project.
function quoteOrder(project) {
  const at = Date.parse(project.Contact?.quoteReview?.at);
  return Number.isFinite(at) ? at : Infinity;
}
export function compareQuotes(a, b) {
  return quoteOrder(a) - quoteOrder(b) || newestFirst(a,b);
}

// Team actions and follow-up reviews are internal work, not consent to send.
export function projectActions(project) {
  const record=project.Contact;
  if (!record?.next || record.group==='review' || record.referenceConflict || missingContactHistory(project)) return [];
  return record.additionalAction ? [record.next,record.additionalAction] : [record.next];
}
export function actionDueBy(project, day) {
  const record = project.Contact;
  if (!record || record.group === 'review' || record.referenceConflict || record.label === 'History unavailable') return false;
  const value = record.next?.at;
  const due = siteDate(value) || londonDay(contactTime(value));
  return Boolean(due && due <= day);
}

export function earliestAction(a,b) {
  const left = a.Contact.next.at, right = b.Contact.next.at;
  return Date.parse(left) - Date.parse(right) || tail(left) - tail(right) || newestFirst(a,b);
}

export function projectTaskDay(project) {
  const record=project.Contact;
  return record?.projectTasks==='open' && !record.referenceConflict && !missingContactHistory(project)
    ? siteDate(record.projectTaskDay) : null;
}

// One row per site, not one task per signal. A held quote is still worth
// reviewing internally. Never substitute a team action for a quote date.
export function dailyReview(project, today) {
  if (missingContactHistory(project)) return null;
  const {quoteReview} = project.Contact;
  const reasons = [];
  if (matchesQuote(project, 'due', today))
    reasons.push({label:'Quote review', day:londonDay(quoteReview.at)});
  const task=projectTaskDay(project);
  if (task && task<=today) reasons.push({label:'Project task',day:task});
  for (const action of projectActions(project)) {
    const day=siteDate(action.at) || londonDay(contactTime(action.at));
    if (day && day<=today) reasons.push({label:action.label,day});
  }
  if (!reasons.length) return null;
  reasons.sort((a,b) => a.day.localeCompare(b.day));
  return {day:reasons[0].day, reasons};
}

export function dailyReviewRows(projects, today) {
  return projects.flatMap(project => {
    const review = dailyReview(project, today);
    return review ? [{project, review}] : [];
  }).sort((a,b) => a.review.day.localeCompare(b.review.day) || newestFirst(a.project,b.project));
}

// The agent and the register use the same discovery and contact evidence.
// A held record can have previous contact; it must never become a new lead.
export function discoveryTime(project, now = Date.now()) {
  // Date.parse alone rolls impossible days into the following month.
  const value=project.FirstSeenAt;
  const time = siteDate(value) ? Date.parse(value) : contactTime(value);
  return time <= now ? time : undefined;
}
export function newDiscovery(project, now = Date.now()) {
  return project.DiscoveredAfterBaseline === true && discoveryTime(project,now) !== undefined;
}
// Postgres serialises up to six fractional digits. A second import can
// arrive within the same millisecond. Preserve the tail lost by Date.parse.
const tail = value => Number((String(value).match(/\.(\d+)/)?.[1] || '').padEnd(6,'0').slice(3,6));
export function newestFirst(a,b) {
  const left = discoveryTime(a), right = discoveryTime(b);
  if (left === undefined) return right === undefined ? 0 : 1;
  if (right === undefined) return -1;
  return right-left || tail(b.FirstSeenAt)-tail(a.FirstSeenAt);
}
export function compareStamp(a,b) {
  const delta=Date.parse(a)-Date.parse(b);
  return delta===0 ? tail(a)-tail(b) : delta;
}
// Database receipts identify a precise instant. A calendar day alone is
// allowed only in local comparisons, never as proof of an import or review.
export function validImportTimes({capturedAt,importedAt,reviewedThrough},now=Date.now()) {
  return recordedAt(capturedAt,now) && recordedAt(importedAt,now) &&
    compareStamp(capturedAt,importedAt)<=0 && (reviewedThrough==null ||
      (recordedAt(reviewedThrough,now) && compareStamp(reviewedThrough,importedAt)<=0));
}

// An import upserts every accepted site as active. Earlier publications
// can remain active too, so this is a lower bound, never a filter count.
export function validImportCounts({baseline,accepted,added,changed},size) {
  return typeof baseline==='boolean' && [accepted,added,changed].every(n=>Number.isSafeInteger(n) && n>=0) &&
    accepted>0 && added+changed<=accepted && accepted<=size;
}

// Only for the unfiltered workspace register used by the UI and MCP.
// An exact total alone cannot detect a repeated row replacing another.
export class RegisterIntegrityError extends Error {}

export function verifyWorkspaceRegister(feed) {
  const {projects,total,coverage,lastImport}=feed ?? {};
  if (!Array.isArray(projects) || total!==projects.length || coverage?.projects!==total ||
      (lastImport!=null && (!validImportTimes(lastImport) || !validImportCounts(lastImport,total))))
    throw new RegisterIntegrityError('Cannot verify the workspace import or review. Refresh the register.');
  const numbers=new Set();
  for (const project of projects) {
    const number=typeof project?.Id==='string' && workspaceSitePattern.exec(project.Id)?.[1];
    if (!number || numbers.has(number))
      throw new RegisterIntegrityError('Cannot verify project references. Refresh the register.');
    numbers.add(number);
  }
}
export function validReviewPoint(cutoff,today=londonDay(Date.now())) {
  return (!!siteDate(cutoff) || recordedAt(cutoff,Date.now())) && londonDay(cutoff)<=today;
}
export function discoveredAfter(project, cutoff) {
  return newDiscovery(project) && !!cutoff && compareStamp(project.FirstSeenAt,cutoff)>0;
}
export function changeTime(project, now = Date.now()) {
  const time=contactTime(project.LastChangedAt);
  if (time<=now && discoveryTime(project,now)!==undefined &&
      compareStamp(project.LastChangedAt,project.FirstSeenAt)>=0) return time;
}

const changeLabels={
  returned:'Back on the register',contractor:'Main contractor listing',client:'Client listing',
  name:'Project name',project_type:'Project type',publication:'Publication date',
  location:'Location',details_added:'Site details added',
  details_unavailable:'Site details unavailable',status:'Site status',programme:'Site dates',
  contact:'Site contact details',site_record:'Site information',
};

// Never infer a field change from a newer timestamp or disclose old values.
export function sourceChange(project, evidence=project.LastChangeEvidence) {
  const kinds=evidence?.kinds;
  if (!Array.isArray(kinds) || !kinds.length || kinds.length>Object.keys(changeLabels).length ||
      Object.keys(evidence).length!==2 || !recordedAt(evidence.at,Date.now()) ||
      changeTime(project)===undefined || compareStamp(project.LastChangedAt,evidence.at)!==0 ||
      compareStamp(project.FirstSeenAt,project.LastChangedAt)>=0 ||
      kinds.some(k=>typeof k!=='string' || !Object.hasOwn(changeLabels,k)) ||
      new Set(kinds).size!==kinds.length) return null;
  if ((kinds.includes('details_added') || kinds.includes('details_unavailable')) &&
      (kinds.includes('details_added') && kinds.includes('details_unavailable') ||
        kinds.some(k=>['contact','programme','status','site_record'].includes(k)))) return null;
  return {at:project.LastChangedAt,kinds:[...kinds]};
}

// The latest general change can be unrelated. Older overlays have only the
// current transition, so use that when it specifically records a contractor.
export function contractorChangeAt(project, value=project.LastContractorChangeAt) {
  const latest=sourceChange(project);
  if (latest?.kinds.includes('contractor')) return latest.at;
  if (!recordedAt(value,Date.now()) || changeTime(project)===undefined ||
      compareStamp(value,project.FirstSeenAt)<=0 ||
      compareStamp(value,project.LastChangedAt)>0 ||
      (latest && compareStamp(value,latest.at)===0)) return undefined;
  return value;
}

export function changeReview(project) {
  const evidence=sourceChange(project);
  if (!evidence) return null;
  const {kinds}=evidence;
  const check=kinds.includes('contractor') ? 'Check the listed contractor against the bid and award records. A listing cannot confirm an award.'
    : kinds.includes('client') ? 'Check the client and procurement route before relying on the existing buyer.'
    : kinds.includes('details_unavailable') ? 'Refresh the site details before using previous dates or contact information.'
    : kinds.includes('contact') ? 'Verify the current contact and their role on this job.'
    : kinds.includes('programme') || kinds.includes('status') ? 'Review the programme with estimating. Confirm the package dates separately.'
    : kinds.includes('returned') ? 'Check earlier activity and any contact holds before reopening the job.'
    : kinds.includes('project_type') ? 'Check the project against your team’s target sectors and shortlist criteria.'
    : kinds.includes('publication') ? 'Check the source publication date. First seen is when your team discovered the project.'
    : 'Check the latest listing against your project records.';
  return {...evidence,labels:kinds.map(k=>changeLabels[k]),check,contact_authorised:false};
}

// Report the underlying gap once. A valid update cannot be compared
// without a first sighting, but it does not itself need correction.
export const importLabels={
  first_seen:'Check first seen',
  baseline:'Check initial import status',
  last_change:'Check last update',
  change_order:'Update before first seen',
};
export function importChecks(p,now=Date.now()) {
  const issues=[];
  if (discoveryTime(p,now)===undefined) issues.push('first_seen');
  if (typeof p.DiscoveredAfterBaseline!=='boolean') issues.push('baseline');
  if (!recordedAt(p.LastChangedAt,now)) issues.push('last_change');
  else if (!issues.includes('first_seen') && compareStamp(p.LastChangedAt,p.FirstSeenAt)<0)
    issues.push('change_order');
  return issues;
}
export function needsImportCheck(p,filter) {
  const gaps=importChecks(p);
  if(filter==='discovery') return gaps.includes('first_seen') || gaps.includes('baseline');
  if(filter==='changes') return gaps.some(code=>code!=='baseline');
  return gaps.length>0;
}
// New since review wins even when a second import already changed the job.
export function updatedAfter(project, cutoff) {
  return changeTime(project)!==undefined && compareStamp(project.FirstSeenAt,cutoff)<=0 &&
    compareStamp(project.LastChangedAt,cutoff)>0;
}
// Only the most recent change is recorded. An arrival in this window
// stays in the new list even if a later import changed the same site.
export function updatedDuring(project, start, end) {
  const changed = londonDay(changeTime(project));
  const first = londonDay(discoveryTime(project));
  return !!(first && changed && start && end && first < start && changed >= start && changed <= end);
}
export function latestChangeFirst(a,b) {
  return compareStamp(b.LastChangedAt,a.LastChangedAt) || newestFirst(a,b);
}
export function matchesPackage(p, stage, start) {
  if (!stage && !start) return true;
  if (p.Package === undefined) return false;
  const item = p.Package;
  return (!stage || (stage === 'check' ? item?.check_contractor === true || !!tenderBidderCheck(p) :
      (item?.stage.toLowerCase() ?? 'unknown') === stage)) &&
    (!start || (item?.trade_start_quarter ?? 'unknown') === start);
}
export function projectSearchText(p) {
  return [p.Name, p.Client, p.MainContractor, p.LaId, p.Id, p.SiteContact?.name, p.SiteContact?.role,
    p.Package?.trade, p.Package?.awarded_to, p.Package?.priced_for, p.Package?.buyer]
    .join(' ').toLowerCase();
}
function missingContactHistory(project) {
  return !project.Contact || project.Contact.label === 'History unavailable';
}
export function registerCoverage(projects) {
  let missingDiscovery = 0, missingHistory = 0, missingChanges = 0;
  for (const p of projects) {
    if (discoveryTime(p) === undefined || typeof p.DiscoveredAfterBaseline !== 'boolean') missingDiscovery++;
    if (missingContactHistory(p)) missingHistory++;
    if (changeTime(p) === undefined) missingChanges++;
  }
  return {projects: projects.length, missingDiscovery, missingHistory, missingChanges};
}
// A held project can still have confirmed contact. A queue entry alone
// is pending work, never evidence of a completed call or send.
export function contactLogged(project) {
  const record=project.Contact;
  if (missingContactHistory(project)) return null;
  if (record.group==='contacted' || record.contacted===true) return true;
  if (record.referenceConflict || record.last) return null;
  if (record.group==='queued' || (record.group==='none' && record.label==='No contact logged')) return false;
  return null;
}
export function matchesContact(p, filter) {
  const record = p.Contact;
  if (filter === 'project_tasks') return !!record?.projectTasks && !record.referenceConflict && !missingContactHistory(p);
  if (filter === 'bounce') return record?.bounceReview === true;
  if (filter === 'email_check') return record?.group === 'review' && (mailChecks.has(record.label) || record.bounceReview === true);
  if (filter === 'other_job') return record?.group === 'review' && record.label === 'Check other job';
  if (filter === 'do_not_contact') return record?.group === 'review' && record.label === 'Do not contact';
  if (filter === 'contacted') return contactLogged(p) === true;
  if (filter === 'unknown') return contactLogged(p) === null;
  if (filter === 'no_contact_logged') return record?.group==='none' && !record.queued && contactLogged(p)===false;
  if (filter === 'queued') return record?.group === 'queued' || record?.queued === true;
  if (filter === 'review') return record?.group === 'review' || contactLogged(p) === null;
  if (filter === 'new_uncontacted') return newDiscovery(p) && !assignmentHold(p) && !packageHold(p) && record?.group === 'none' &&
    record.label==='No contact logged' && !record.referenceConflict && !record.queued && !record.contacted &&
    !record.last && !record.next && !record.additionalAction && !record.projectTasks && researchEligible(p);
  return false;
}

export function projectTaskHold(project) {
  const status=project.Contact?.projectTasks;
  if (status==='open') return 'Open project task. Check with the team before contacting the buyer or adding a reminder.';
  if (status) return 'Check whether the project task is complete before contacting the buyer or adding a reminder.';
}

export const assignmentLabels = {
  mine:'Assigned to me', other:'Assigned to another account',
  verify:'Check assignment', unknown:'Assignment unknown',
};
/** @returns {keyof typeof assignmentLabels} */
export function assignmentStatus(project) {
  const status = project.Contact?.assignment?.status;
  if (missingContactHistory(project) || project.Contact.referenceConflict || !status) return 'unknown';
  if (!recordedAt(project.Contact.assignment.trackingUpdatedAt,Date.now())) return 'verify';
  return status==='mine' || status==='other' ? status : 'verify';
}
export function assignmentHold(project) {
  const status = assignmentStatus(project);
  if (status==='other') return 'Another account is assigned. Check with the team before approaching this buyer.';
  if (status==='verify') return 'Resolve the recorded assignment before approaching this buyer.';
}

// New discovery and no communication are not sufficient to approach
// the listed contractor. Pricing is internal, not evidence of contact.
export function packageHold(project) {
  const bidder=tenderBidderCheck(project);
  if (bidder) return bidder.label+'. '+bidder.check;
  if (project.Package?.check_contractor) return 'Check the winning contractor and buyer before drafting.';
  if (project.Package?.quote_status || project.Contact?.quoteReview)
    return 'Check the existing quote with estimating before drafting.';
}

// The evidence belongs to this site only, not another job with the same buyer.
const sendCheck = {
  check: 'Check whether the latest email left the mailbox. Do not retry an uncertain send.',
  question: 'Who can confirm the latest send against the original thread?',
};
const replyCheck = {
  check: 'Check the original thread for a possible reply or stop request. Pause follow-up until confirmed.',
  question: 'Who can confirm what the buyer said and whether contact must stop?',
};
const mailChecks = new Map([
  ['Check send', [sendCheck]],
  ['Check reply', [replyCheck]],
  ['Check send & reply', [sendCheck, replyCheck]],
]);

// Internal prompts only. Never carry a bidder, price or contact into the text.
function teamQuestions(project) {
  const item = project.Package;
  if (matchesContact(project, 'do_not_contact'))
    return ['Which records need the contact block reflected in them?'];
  if (matchesContact(project, 'other_job'))
    return ['Who owns the other conversation, and what did they agree?'];
  const mail = mailChecks.get(project.Contact?.label);
  const questionsForMail = (mail ?? []).map(item => item.question);
  if (project.Contact?.bounceReview) questionsForMail.push('Who can check which address failed with the mailbox owner?');
  if (questionsForMail.length) return questionsForMail;
  if (missingContactHistory(project) || !['none','contacted','queued'].includes(project.Contact.group))
    return ['Who can resolve the missing or disputed contact history?'];
  if (matchesContact(project, 'queued'))
    return ['Who owns the pending approach, and has there been a reply or stop request?'];
  if (project.SiteClosed !== false || siteCheckNeeded(project))
    return ['What is the latest evidence that work on this site is still open?'];

  const questions = [];
  if (tenderBidderCheck(project))
    questions.push('Which bidder invited us to price this package, and who handles that invitation?');
  else if (item?.check_contractor || quoteAward(item) === 'different')
    questions.push('Who was appointed, and does our quote belong to a different bidder?');
  else if (item?.stage === 'Tender')
    questions.push('Is the main appointment confirmed or is there another tender round?');
  if (item?.quote_status === 'Returned')
    questions.push('Which scope and revision did the recipient acknowledge, if any?');
  else if (item?.quote_status === 'Pricing' || project.Contact.quoteReview)
    questions.push('Is this still being priced, or do we have evidence it was submitted?');
  else
    questions.push(item?.buyer && item?.buyer_source
      ? 'What confirms the recorded buyer still controls this scope?'
      : 'Who selects suppliers for this scope, and who signs off the order?');
  questions.push(item?.trade_start_quarter
    ? 'When is the buying decision due relative to the expected start on site?'
    : 'Do we know the buying window separately from the site programme?');
  return questions;
}

// Prepare the internal conversation without importing CRM records. No branch
// grants permission to contact or replaces an existing task or commitment.
export function callPreparation(project) {
  const record = project.Contact;
  const item = project.Package;
  const checks = [];
  const held = matchesContact(project, 'review') || missingContactHistory(project);
  if (matchesContact(project, 'do_not_contact'))
    checks.push('Keep the contact block in place. Do not try another channel.');
  else if (record?.referenceConflict)
    checks.push('Check the conflicting project references before linking a task or contacting anyone.');
  else if (matchesContact(project, 'other_job'))
    checks.push('Check the other job with its owner before any further approach.');
  else if (mailChecks.has(record?.label))
    checks.push(...mailChecks.get(record.label).map(item => item.check));
  else if (held && record?.label !== 'Check bounce')
    checks.push('Resolve the project or contact history hold with your team.');
  if (record?.bounceReview)
    checks.push('Check the bounce with the mailbox owner. Pause follow-up and do not try another channel.');
  if (matchesContact(project, 'queued'))
    checks.push('Check the existing queue entry. Do not start a second approach.');
  const ownerCheck = assignmentHold(project);
  if (ownerCheck) checks.push(ownerCheck);
  const taskCheck = projectTaskHold(project);
  if (taskCheck) checks.push(taskCheck);
  if (project.SiteClosed !== false || siteCheckNeeded(project))
    checks.push('Verify the site is still active and the details are current.');
  const bidder=tenderBidderCheck(project);
  if (bidder) checks.push(bidder.label+'. '+bidder.check);
  else if (item?.check_contractor || quoteAward(item) === 'different')
    checks.push('Verify the appointed contractor and buyer. Keep each bidder’s price private.');
  if (item?.quote_status === 'Returned')
    checks.push('Check the submission date, recipient and any acknowledgement with estimating.');
  else if (item?.quote_status === 'Pricing' || record?.quoteReview)
    checks.push('Confirm whether a price was submitted before treating this as a chase.');
  if (!checks.length)
    checks.push('Confirm who buys this scope. A site contact is not necessarily the buyer.');

  return {
    checks,
    team_questions: teamQuestions(project),
    external_history: 'not_checked',
    handover: 'Check the conversation owner, latest call and agreed callback in your team records. Keep promised dates or windows ahead of suggested reviews.',
    ...(item?.stage || record?.quoteReview ? {
      award_check: 'If the latest conversation disputes the recorded award, flag both sources and dates. A main contract award does not decide your package.',
    } : {}),
  };
}

function researchEligible(project) {
  const record = project.Contact;
  return project.SiteClosed === false && !siteCheckNeeded(project) &&
    ['none','queued','contacted'].includes(record?.group) &&
    (!record.quoteReview || record.quoteReview.source === 'package') &&
    record.label !== 'History unavailable';
}

// Titles guide research only. A general surveyor is not necessarily a QS.
export function buyerRole(title) {
  const role = typeof title === 'string' ? title.replace(/[\s‐‑–-]+/g, ' ') : '';
  if (/\b(?:quantity surveyor|s?Q\.?S)\b/i.test(role)) return 'qs';
  if (/\b(?:commercial (?:manager|director|lead|head)|head of commercial)\b/i.test(role)) return 'commercial';
  if (/\bproject manager\b/i.test(role)) return 'project';
  if (/\b(?:buyer|(?:procurement|purchasing) (?:manager|director|lead|officer|specialist|head)|head of (?:purchasing|procurement))\b/i.test(role)) return 'procurement';
  if (/\b(?:estimator|estimating (?:manager|director|lead)|head of estimating)\b/i.test(role)) return 'estimating';
  return 'other';
}

export const buyerFilters = ['all','needs_check','recorded','recheck','possible','other','missing'];

export function matchesBuyer(project, filter) {
  if (filter === undefined) return true;
  const result = buyerResearch(project);
  return result !== null && (filter === 'all' || filter === result ||
    (filter === 'needs_check' && result !== 'recorded'));
}

export function buyerResearch(project) {
  if (!researchEligible(project)) return null;
  // Even without a named package buyer, a title on the old listing must
  // not suggest a contact at the new winning contractor.
  if (project.Package?.check_contractor || tenderBidderCheck(project)) return 'recheck';
  if (project.Package?.buyer?.trim() && project.Package.buyer_source?.trim())
    return 'recorded';
  if (!project.SiteContact?.name?.trim()) return 'missing';
  return buyerRole(project.SiteContact.role) === 'other' ? 'other' : 'possible';
}

// Project activity is not a conversation with the contractor. Correlate
// sites only within one authorised feed, never by a shared trading name.
export function companySourceId(id) {
  if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return String(id);
  return typeof id === 'string' && /^[1-9]\d*$/.test(id) ? id : undefined;
}

export function contractorId(project) {
  return companySourceId(project.MainContractorId);
}

export const workspaceSitePattern = /^(?:site)?([1-9]\d{0,63})$/;

// One authorised register per check. An unrecognised spelling might
// duplicate another site. Never choose the first row or guess a match.
export function taskProjectIndex(projects) {
  const byId=new Map();
  for (const project of projects) {
    if (missingContactHistory(project))
      throw Error('Contact history unavailable. Keep the CRM tasks unchanged and retry.');
    const id=typeof project.Id==='string' && workspaceSitePattern.exec(project.Id)?.[1];
    if (!id || byId.has(id)) throw Error('Conflicting site identifiers. Check project links.');
    byId.set(id,project);
  }
  return byId;
}

// Never construct a thread URL or use the source's contact fields as
// mailbox identity. This reference is for manual search, not a match.
export function conversationReference(id) {
  const number = typeof id === 'string' && workspaceSitePattern.exec(id);
  return number ? 'CCS ' + number[1] : null;
}

// A history outage also hides conflicting aliases on inactive jobs.
// A well-formed site number alone cannot establish a safe mailbox lookup.
export function checkedConversationReference(project) {
  if (missingContactHistory(project) || project.Contact.referenceConflict ||
      !project.Contact.label || project.Contact.label === 'Check project reference') return null;
  return conversationReference(project.Id);
}

// One index per authorised register. Never join on a client ID or name.
export function contractorProjectIndex(projects) {
  const firms=new Map(), sites=new Map(), sorted=new Set();
  for (const project of projects) {
    if (missingContactHistory(project)) return () => null;
    const site=conversationReference(project.Id);
    if (!site) continue;
    if (sites.has(site)) return () => null;
    const firm=checkedConversationReference(project) && contractorId(project);
    sites.set(site,firm);
    if (!firm) continue;
    if (!firms.has(firm)) firms.set(firm,[]);
    firms.get(firm).push(project);
  }
  return current=>{
    const site=checkedConversationReference(current);
    const firm=contractorId(current);
    if (!site || !firm || sites.get(site)!==firm) return null;
    const rows=firms.get(firm);
    if (!sorted.has(firm)) {
      rows.sort(newestFirst);
      sorted.add(firm);
    }
    return rows.filter(p=>conversationReference(p.Id)!==site);
  };
}

export function contractorProjects(projects,current) {
  return contractorProjectIndex(projects)(current);
}

const priorityFields=['main_contractor_id','client_id','location','project_type','trade','main_contract_stage'];
const normalCriterion=(field,value)=>field==='project_type' ? value : value.trim().toLowerCase();
const criteria=rule=>Object.keys(rule).filter(k=>k!=='points' && rule[k]!==undefined);

// A points list has one explicit weight per rule. Never score the same
// combination twice, even when its fields arrive in a different order.
export function validPriorityScoring(rules) {
  if (!Array.isArray(rules) || rules.some(rule=>!rule || typeof rule!=='object' || Array.isArray(rule))) return false;
  if (!rules.some(rule=>Object.hasOwn(rule,'points'))) return true;
  const seen=new Set();
  return rules.length<=50 && rules.every(rule=>{
    const keys=criteria(rule).sort();
    if (!Number.isInteger(rule.points) || rule.points<1 || rule.points>1000 || !keys.length ||
        keys.some(k=>!priorityFields.includes(k) || typeof rule[k]!=='string' || !rule[k].trim())) return false;
    const signature=JSON.stringify(keys.map(k=>[k,normalCriterion(k,rule[k])]));
    if (seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
}

// Copy only explicit criteria. Never serialise the team, project rows or credentials.
export function shortlistArguments(team, period, rules) {
  if (!team || !rules.length) return null;
  const priorities=rules.map(rule=>Object.fromEntries(
    [...priorityFields,'points'].filter(key=>Object.hasOwn(rule,key)).map(key=>[key,rule[key]])));
  if (!validPriorityScoring(priorities)) return null;
  return {
    expected_workspace_id: team.id,
    ...(team.stagingRevision ? {expected_revision:team.stagingRevision} : {}),
    new_since: period, priorities,
  };
}

function compilePriorities(priorities) {
  const scored=priorities[0]?.points!==undefined;
  const tests=priorities.map((rule,index)=>({
    rule:index+1, points:rule.points, fields:criteria(rule).map(key=>[key,rule[key]]),
  }));
  return facts=>{
    const contributions=[];
    let score=0;
    for (const {rule,points,fields} of tests) {
      if (!fields.length || !fields.every(([key,value])=>typeof facts[key]==='string' &&
          typeof value==='string' && value.trim() &&
          normalCriterion(key,facts[key])===normalCriterion(key,value))) continue;
      const matched_on=Object.fromEntries(fields.map(([key])=>[key,facts[key]]));
      if (!scored) return {rule,matched_on};
      score+=points;
      contributions.push({rule,points,matched_on});
    }
    if (!contributions.length) return null;
    const {rule,matched_on}=contributions[0];
    return {rule,matched_on,score,contributions};
  };
}

// The SDK can independently reconstruct a scored result from the evidence.
export function priorityMatch(facts,priorities) {
  return validPriorityScoring(priorities) ? compilePriorities(priorities)(facts) : null;
}

// Apply scoring only after discovery and contact eligibility. Scores
// express research preferences, never a probability or authority to call.
export function rankOpportunities(projects, priorities, period, cutoff, today) {
  const coverage = registerCoverage(projects);
  if (!validPriorityScoring(priorities) || coverage.missingDiscovery || coverage.missingHistory ||
      (period === 'review' && !validReviewPoint(cutoff,today))) return null;
  if (priorities.some(rule => rule.trade || rule.main_contract_stage) &&
      projects.some(p => p.Package === undefined)) return null;
  const [start,end] = inboxRange({period},today);
  const matches = [];
  const scored=priorities[0]?.points!==undefined;
  const requested=scored ? [...new Set(priorities.flatMap(criteria))] : [];
  const evaluate=compilePriorities(priorities);
  for (const project of projects) {
    if (!matchesContact(project,'new_uncontacted')) continue;
    const day = londonDay(project.FirstSeenAt);
    if (period === 'review' ? !discoveredAfter(project,cutoff) : !start || day < start || day > end) continue;
    if (!priorities.length) {
      matches.push({project,rule:0,matched_on:{}});
      continue;
    }
    const facts = {
      main_contractor_id: contractorId(project),
      client_id: companySourceId(project.ClientId),
      location: project.LaId,
      project_type: project.ProjectType,
      main_contract_stage: project.Package?.stage?.toLowerCase(),
      trade: project.Package?.trade,
    };
    const match=evaluate(facts);
    if (!match) continue;
    matches.push({project,...match,...(scored && {
      ranking_facts:Object.fromEntries(requested.map(key=>[key,facts[key] ?? null])),
    })});
  }
  return matches.sort((a,b) => (scored ? b.score-a.score : a.rule-b.rule) || newestFirst(a.project,b.project));
}

// A detail read may have overtaken the list even within a single import.
// Unchecked sites intentionally omit dates; they have their own draft hold.
export function projectChanges(listed, detail) {
  if (!detail) return {};
  return {
    contractor: listed.MainContractor !== detail.MainContractor ||
      contractorId(listed) !== contractorId(detail),
    client: listed.Client !== detail.Client ||
      companySourceId(listed.ClientId) !== companySourceId(detail.ClientId),
    site: listed.Name !== detail.Name || listed.LaId !== detail.LaId ||
      (detail.SiteDetailsAvailable === true && (
        listed.SiteStartDate !== detail.SiteStartDate || listed.SiteEndDate !== detail.SiteEndDate)),
    package: JSON.stringify(listed.Package) !== JSON.stringify(detail.Package),
    history: listed.FirstSeenAt !== detail.FirstSeenAt ||
      listed.LastChangedAt !== detail.LastChangedAt ||
      JSON.stringify(sourceChange(listed)) !== JSON.stringify(sourceChange(detail)) ||
      contractorChangeAt(listed) !== contractorChangeAt(detail) ||
      listed.DiscoveredAfterBaseline !== detail.DiscoveredAfterBaseline ||
      JSON.stringify(listed.Contact) !== JSON.stringify(detail.Contact),
  };
}

export function companyGroupKey(project, role) {
  if (role !== 'Client' && role !== 'Main contractor') return;
  const client = role === 'Client';
  const id = companySourceId(client ? project.ClientId : project.MainContractorId);
  const name = client ? project.Client : project.MainContractor;
  if (typeof name !== 'string' || !name.trim()) return;
  return JSON.stringify([role, id ? 'id' : 'name', id ?? name.trim().toLowerCase()]);
}

// Caller supplies one authorised workspace, newest jobs first. Never pool
// client and contractor roles or assume two equal names share an ID.
export function companyGroups(projects, roles = ['Main contractor','Client']) {
  const groups = new Map();
  const byName = new Map(), unnamed = new Map();
  for (const project of projects) for (const role of roles) {
    const client = role === 'Client';
    const sourceId = companySourceId(client ? project.ClientId : project.MainContractorId);
    const key = companyGroupKey(project, role);
    if (!key) {
      if (sourceId) {
        const id=JSON.stringify([role,sourceId]);
        unnamed.set(id,(unnamed.get(id) ?? 0)+1);
      }
      continue;
    }
    const name = (client ? project.Client : project.MainContractor).trim();
    if (!groups.has(key)) {
      groups.set(key, {key, name, role, sourceId, projects:[], labels:new Map()});
    }
    const group=groups.get(key);
    group.projects.push(project);
    // Research uses exact trimmed names ignoring case. Do not merge
    // different source IDs or treat a role change as a name conflict.
    const label=JSON.stringify([role,name.toLowerCase()]);
    if (!group.labels.has(label)) {
      group.labels.set(label,name);
      byName.set(label,(byName.get(label) ?? 0)+1);
    }
  }
  return Array.from(groups.values(),({labels,...group})=>{
    const listedNames=Array.from(labels.values());
    const sharedNames=Array.from(labels).filter(([label])=>byName.get(label)>1).map(([,name])=>name);
    const unnamedProjects=unnamed.get(JSON.stringify([group.role,group.sourceId])) ?? 0;
    const checkIdentity=listedNames.length>1 || sharedNames.length>0 || unnamedProjects>0;
    return {...group,listedNames,sharedNames,unnamedProjects,checkIdentity};
  });
}

export function companyBuyerChecks(projects) {
  return projects.filter(p => matchesBuyer(p,'needs_check')).length;
}

export function companyContactCount(projects) {
  if (projects.some(missingContactHistory)) return;
  return projects.filter(p => matchesContact(p, 'contacted')).length;
}

// These counts describe projects on the listing, not which company
// received a quote or who at the company has spoken to the team.
export function portfolioActivity(projects) {
  const packages = projects.every(p => p.Package !== undefined);
  const contacted = companyContactCount(projects);
  return {
    jobs_with_contact: contacted ?? null,
    jobs_with_returned_price: packages ? projects.filter(p => p.Package?.quote_status === 'Returned').length : null,
    jobs_still_pricing: packages ? projects.filter(p => p.Package?.quote_status === 'Pricing').length : null,
    jobs_needing_review: contacted === undefined ? null : projects.filter(p => matchesContact(p,'review')).length,
  };
}

export function contractorHistory(projects) {
  const byFirm = new Map();
  for (const p of projects) {
    // A partial register cannot support a count or a latest contact claim.
    if (missingContactHistory(p)) return new Map();
    const id = contractorId(p);
    if (!id || !matchesContact(p, 'contacted')) continue;
    const group = byFirm.get(id) || {count:0, first:null, second:null};
    group.count++;
    const time = Date.parse(p.Contact.last?.at);
    if (time <= Date.now()) {
      const entry = {time, project:p};
      if (!group.first || group.first.time < time) {
        group.second = group.first;
        group.first = entry;
      } else if (!group.second || group.second.time < time) group.second = entry;
    }
    byFirm.set(id,group);
  }
  const results = new Map();
  for (const p of projects) {
    const group = byFirm.get(contractorId(p));
    if (!group) continue;
    const count = group.count - Number(matchesContact(p,'contacted'));
    if (!count) continue;
    const latest = group.first?.project.Id === p.Id ? group.second : group.first;
    results.set(p.Id, {count, latest:latest?.project});
  }
  return results;
}

// Separate a missing or unverified site record from an inspected record
// with no published name. Closed sites aren't prospecting tasks.
export function missingSiteContact(project) {
  return project.SiteClosed !== true && !project.SiteContact?.name;
}
export function siteCheckNeeded(project) {
  if (project.SiteClosed!==false) return project.SiteClosed!==true;
  const stamp=project.SiteDetailsCheckedAt;
  return siteDate(stamp) ? Date.parse(stamp)>Date.now() : !recordedAt(stamp,Date.now());
}
export function inboxRange({period,since,until}, today) {
  const ago = n => new Date(Date.parse(today)-n*86400000).toISOString().slice(0,10);
  if (period==='custom') return [since,until];
  if (period==='review') return ['',''];
  if (period==='yesterday') return [ago(1),ago(1)];
  if (period==='last_week') {
    // today is already a UK calendar date. Use date-only arithmetic across clock changes.
    const sinceMonday = (new Date(today).getUTCDay()+6)%7;
    return [ago(sinceMonday+7),ago(sinceMonday+1)];
  }
  if (period) return [ago(Number(period)-1),today];
  return ['',''];
}

// Use the same evidence for the project label and the dated activity list.
// A scheduled time or an undated provider state cannot confirm a conversation.
function contactTime(value) {
  // PostgREST timestamptz or ISO UTC, not a year or a rolled-over date.
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
      !siteDate(value.slice(0,10))) return NaN;
  return Date.parse(value);
}

export function recordedAt(value, now) {
  return contactTime(value) <= now;
}

const present = id => typeof id === 'string' && Boolean(id.trim());

// A stored lead is evidence of the first send, not delivery or the time
// of a later chase. Each new send overwrites the ID but not sent_at.
export function pairedSend(lead, now) {
  return present(lead.gmail_message_id) && recordedAt(lead.sent_at, now);
}

// A confirmed earlier send does not resolve a later delivery attempt.
function unresolvedDispatch(lead) {
  return lead.dispatchReview === true || lead.send_claimed_at != null || lead.send_error != null
    || ['sending','reconciliation_required','failed'].includes(lead.status);
}

// A reference or classification can arrive before the lead is reconciled.
// It cannot prove when a reply occurred, or be ignored as an old send.
function unresolvedReply(lead) {
  return lead.status !== 'replied' && (lead.replyEvidence === true ||
    lead.reply_message_id != null || lead.reply_outcome != null);
}

export function followUpForReview(lead, now) {
  const due = contactTime(lead.next_follow_up_at);
  return !unresolvedDispatch(lead) && !unresolvedReply(lead)
    && ['sent','followup_due'].includes(lead.status) && pairedSend(lead, now)
    && lead.follow_up_enabled === true && [0,1].includes(lead.follow_up_step)
    && present(lead.gmail_thread_id) && Number.isFinite(due) && compareStamp(lead.next_follow_up_at,lead.sent_at)>0
    && (lead.status !== 'followup_due' || due <= now)
    && lead.last_reply_at == null && lead.last_bounce_at == null && lead.last_unsubscribe_at == null;
}

export function needsHistoryReview(lead, now) {
  if (unresolvedDispatch(lead) || unresolvedReply(lead)) return true;
  if (['sent','followup_due'].includes(lead.status)) {
    return !pairedSend(lead, now) || lead.last_reply_at != null || lead.last_bounce_at != null ||
      lead.last_unsubscribe_at != null ||
      ((lead.status === 'followup_due' || lead.next_follow_up_at != null) && !followUpForReview(lead, now));
  }
  if (lead.status === 'replied') return !pairedSend(lead, now) || !recordedAt(lead.last_reply_at, now)
    || compareStamp(lead.last_reply_at,lead.sent_at)<0;
  return lead.sent_at != null || lead.gmail_message_id != null || lead.gmail_thread_id != null ||
    lead.last_reply_at != null || lead.next_follow_up_at != null;
}

export function blockedRecipients(leads, suppressions) {
  const blocked = new Set(suppressions.map(s=>email(s.email)).filter(Boolean));
  for (const lead of leads) {
    const recipient = email(lead.recipient_email);
    if (recipient && (lead.last_unsubscribe_at != null || lead.status==='suppressed')) blocked.add(recipient);
  }
  return blocked;
}

const email = v=>String(v||'').trim().toLowerCase();
const pendingLead = status => ['approved','queued','reviewing'].includes(status);
const pendingEmail = c => c.channel === 'email' && c.direction === 'outbound' && ['draft','approved','queued'].includes(c.status);
const communicationParty = c => c.direction === 'inbound' ? c.sender_email : c.recipient_email;
const emailSent = c => c.channel === 'email' && c.direction === 'outbound' && ['sent','delivered'].includes(c.status);
const emailReceived = c => c.channel === 'email' && c.direction === 'inbound' && ['received','replied'].includes(c.status);

// Tenant-scoped input includes inactive jobs. Keep just one source job per
// address, or null for multiple jobs. Never copy another job's activity.
function otherJobReview(leads, communications, now, tracking, history) {
  const sources = new Map();
  const hold = (address, id) => {
    const key = email(address);
    if (key) sources.set(key, sources.has(key) && sources.get(key) !== id ? null : id);
  };
  // A colleague's recorded assignment can warrant a check across jobs,
  // even if the other site is inactive. Never infer that a call occurred.
  const assignedElsewhere = id => tracking[id]?.assignment && tracking[id].assignment.status !== 'mine';
  for (const id of Object.keys(tracking)) {
    if (assignedElsewhere(id)) hold(history[id]?.marker_email, id);
  }
  const recent = at => !recordedAt(at, now) || Date.parse(at) >= now - 86_400_000;
  const byLead = new Map();
  for (const lead of leads) {
    if (present(lead.id)) byLead.set(lead.id, lead);
    if (assignedElsewhere(lead.project_id) || pendingLead(lead.status) || ['bounced','followup_due'].includes(lead.status)
        || lead.last_bounce_at != null || lead.next_follow_up_at != null
        || needsHistoryReview(lead, now) || (lead.sent_at != null && recent(lead.sent_at))
        || (lead.last_reply_at != null && recent(lead.last_reply_at))) {
      hold(lead.recipient_email, lead.project_id);
    }
  }
  for (const c of communications) {
    if (c.channel !== 'email' && c.channel !== 'phone') continue;
    // A call log can reference a lead without recording whom the caller
    // reached. Use the link only to pause a chase. Never guess from a site
    // marker, a company or the existence of another lead on that project.
    const logged = c.channel === 'phone' ? c.status === 'logged' : emailSent(c) || emailReceived(c);
    if (assignedElsewhere(c.project_id) || recent(c.occurred_at) || !logged) {
      hold(communicationParty(c), c.project_id);
      // Events may omit the address. Only follow a link within the same project.
      const linked = byLead.get(c.outreach_lead_id);
      if (linked && present(c.project_id) && linked.project_id === c.project_id)
        hold(linked.recipient_email, c.project_id);
    }
  }
  return (address, id) => {
    const key = email(address);
    return sources.has(key) && sources.get(key) !== id;
  };
}

// Project evidence, never company-wide. This is a work list, not consent to send.
export function contactIndex({projects,history,tracking,leads,communications,suppressions,ready}, now = Date.now()) {
  const blocked = blockedRecipients(leads,suppressions);
  const checkOther = otherJobReview(leads,communications,now,tracking,history);
  const records = new Map(projects.map(({Id,SiteClosed})=>[Id,{
    blocked:blocked.has(email(history[Id]?.marker_email)),
    related:checkOther(history[Id]?.marker_email,Id),
    manual:tracking[Id]?.stage==='contacted',
    checkSite:history[Id]?.checkSite,
    closed:SiteClosed===true || history[Id]?.site_closed===true,
    disposition:history[Id]?.outreach_disposition,
    review:!!tracking[Id] && (!['new','reviewing','contacted'].includes(tracking[Id].stage) ||
      (tracking[Id].next_action_at != null && !siteDate(tracking[Id].next_action_at) &&
        !Number.isFinite(contactTime(tracking[Id].next_action_at)))),
  }]));
  for (const lead of leads) {
    const r=records.get(lead.project_id);
    if (!r) continue;
    r.blocked ||= lead.status==='suppressed'||Boolean(lead.last_unsubscribe_at)||blocked.has(email(lead.recipient_email));
    r.related ||= checkOther(lead.recipient_email,lead.project_id);
    r.bounce ||= lead.status === 'bounced' || lead.last_bounce_at != null;
    r.checkSend ||= unresolvedDispatch(lead);
    r.checkReply ||= unresolvedReply(lead);
    r.review ||= !['sent','replied','followup_due','approved','queued','reviewing'].includes(lead.status);
    const sent = pairedSend(lead, now);
    const reply = recordedAt(lead.last_reply_at, now);
    const queued = pendingLead(lead.status);
    r.reply ||= reply;
    r.sent ||= sent;
    r.queued ||= queued;
    r.review ||= needsHistoryReview(lead, now);
  }
  for (const c of communications) {
    const r=records.get(c.project_id);
    if (!r) continue;
    r.bounce ||= c.status === 'bounced';
    if (c.channel==='note') continue;
    const party = communicationParty(c);
    r.blocked ||= blocked.has(email(party));
    if (c.channel==='email' || c.channel==='phone') r.related ||= checkOther(party,c.project_id);
    if (pendingEmail(c)) r.queued=true;
    else if (!recordedAt(c.occurred_at, now)) r.review=true;
    else if (c.channel==='phone'&&c.status==='logged') r.call=true;
    else if (emailSent(c)) r.sent=true;
    else if (emailReceived(c)) r.reply=true;
    else r.review=true;
  }
  return new Map([...records].map(([id,r])=>{
    const evidence=r.reply?'Reply received':r.sent?'Email sent':r.call?'Call logged':r.manual?'Marked contacted':'';
    if (!ready) return [id,{group:'review',label:'History unavailable'}];
    // Pending work overlaps activity and holds; it must never replace the hold.
    const pending = r.queued ? {queued:true} : {};
    const review = label => [id,{group:'review',label,contacted:Boolean(evidence),...pending,
      ...(r.bounce && {bounceReview:true})}];
    if (r.blocked) return review('Do not contact');
    if (r.closed || (r.disposition && r.disposition!=='open')) {
      const label=r.closed?'Site closed':r.disposition==='deal_created'?'Deal created':
        r.disposition==='dead'?'Opportunity closed':'Manual review';
      return review(label);
    }
    if (r.checkSite) return review('Check site details');
    if (r.checkSend) return review(r.checkReply ? 'Check send & reply' : 'Check send');
    if (r.checkReply) return review('Check reply');
    if (r.bounce) return review('Check bounce');
    if (r.review) return review(evidence?evidence+' · Review':'Check history');
    if (r.related) return review('Check other job');
    if (evidence) return [id,{group:'contacted',label:evidence,...pending}];
    if (r.queued) return [id,{group:'queued',label:'In queue'}];
    return [id,{group:'none',label:'No contact logged'}];
  }));
}

export function projectInbox(projects,history,contacts,filters,now=Date.now()) {
  const [from,to]=inboxRange(filters,londonDay(now));
  const counts={all:0,new:0,contacted:0,queued:0,review:0};
  const rows=projects.filter(({Id})=>{
    const meta=history[Id];
    const time=Date.parse(meta?.first_seen_at);
    const day=time<=now?londonDay(time):'';
    if (filters.period==='review'&&(!day||!(time>filters.reviewedAt))) return false;
    if ((from||to)&&(!day||day<from||(to&&day>to))) return false;
    const status=contacts.get(Id);
    const contact=status?.group;
    const fresh=day&&meta.discovered_after_baseline===true&&
      (contact==='none'||(filters.includeQueued&&contact==='queued'));
    counts.all++;
    if (fresh) counts.new++;
    if (status?.contacted) counts.contacted++;
    if (status?.queued && contact!=='queued') counts.queued++;
    if (contact in counts) counts[contact]++;
    return filters.view==='all'||filters.view===contact||(filters.view==='new'&&fresh)||
      (filters.view==='contacted'&&status?.contacted)||(filters.view==='queued'&&status?.queued);
  });
  return {rows,counts};
}
