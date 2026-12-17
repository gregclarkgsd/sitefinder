import {
  changeReview, checkedConversationReference, contractorId, dailyReview, dailyReviewRows, latestChangeFirst, matchesQuote,
  compareQuotes, portfolioActivity, registerCoverage, discoveredAfter, inboxRange,
  londonDay, newDiscovery, validReviewPoint, siteDate, updatedAfter, updatedDuring,
} from './projectInbox.js';
import { correspondencePractice } from './teamFocus.js';

// This names the team's intended task source. It says nothing about today's
// access, the current operator or the contents of any external task list.
export const morningSections = ['tasks', 'tenders', 'discovery'];

// Return to the whole register even when personal research rules use a
// shorter window. Keep unavailable dates distinct from an empty result.
export function registerCatchUp(projects,today,cutoff,coverage=registerCoverage(projects)) {
  if (coverage.missingDiscovery || !siteDate(today)) return null;
  if (cutoff!=null && !validReviewPoint(cutoff,today)) return null;
  const period=cutoff ? 'review' : '30';
  const [from]=inboxRange({period},today);
  let arrivals=0, changes=0;
  for (const project of projects) {
    const seen=londonDay(project.FirstSeenAt);
    if (cutoff ? discoveredAfter(project,cutoff) : newDiscovery(project) && seen>=from && seen<=today)
      arrivals++;
    else if (!coverage.missingChanges && (cutoff ? updatedAfter(project,cutoff) : updatedDuring(project,from,today)))
      changes++;
  }
  return {period,arrivals,changes:coverage.missingChanges ? null : changes};
}

// A review aid within the existing change count. Never reorder assigned
// work, treat a change as contact permission or silently omit held jobs.
export function changedWork(projects,today,cutoff,catchUp) {
  if (!catchUp?.changes || registerCoverage(projects).missingHistory) return null;
  const [from]=inboxRange({period:catchUp.period},today);
  const checks=[];
  for(const project of projects) {
    if (!(cutoff ? updatedAfter(project,cutoff) : updatedDuring(project,from,today))) continue;
    const due=dailyReview(project,today);
    const quote=!!project.Contact.quoteReview || !!project.Package?.quote_status;
    const review=changeReview(project);
    checks.push({project,review,day:due?.day ?? null,reason:due?'Review due':quote?'Quote on file':'Listing update'});
  }
  if(checks.length!==catchUp.changes) return null;
  checks.sort((a,b)=>(a.day ?? 'z').localeCompare(b.day ?? 'z') ||
    Number(b.reason==='Quote on file')-Number(a.reason==='Quote on file') ||
    latestChangeFirst(a.project,b.project));
  return {identified:checks.filter(row=>row.review).length,rows:checks.slice(0,5)};
}

// Only private callers can contribute a checked task inventory. A team's
// choice of system is never an account check or evidence of an empty list.
export function sourceCoverage(focus,morning,taskState='not_checked') {
  const {crm,mail}=correspondencePractice(focus);
  const tasks=['checked','denied','stale','unknown','unavailable','not_configured'].includes(taskState)
    ? taskState : 'not_checked';
  return {
    crm:{practice:crm,record_access:'not_checked'},
    mail:{practice:mail,record_access:'not_checked'},
    tasks:{practice:['external','not_configured'].includes(morning?.task_source) ? morning.task_source : 'unknown',record_access:tasks},
    contact_authorised:false,
  };
}

// A register read cannot check a private thread. Keep CRM and mailbox choices independent.
export function manualSearch(focus) {
  const {crm,mail,contact_authorised}=sourceCoverage(focus);
  const records=crm.practice==='external' ? 'your CRM' : 'your team records';
  const mailbox=mail.practice==='external' ? ' and your authorised mailbox' : '';
  return {
    crm,mail,contact_authorised,
    search:`Search ${records}${mailbox} by project name or reference. Check the bidder and package.`,
    crm_step:{
      external:'CRM access not checked. Match the CCS reference to the linked project, then check the deal, company and buyer. Ask the owner if they disagree.',
      not_configured:'CRM not configured. Check who owns the conversation and any promised callbacks.',
      unknown:'CRM setup unknown. Ask the owner where the team records calls and follow-ups.',
    }[crm.practice],
    mail_step:{
      external:'Mailbox access not checked. Verify the sender and original thread before relying on a match.',
      not_configured:'Mailbox not configured. Ask the owner for the original correspondence.',
      unknown:'Mailbox setup unknown. Confirm who can check the original thread.',
    }[mail.practice],
  };
}
export function validOrder(order) {
  return Array.isArray(order) && order.length === morningSections.length &&
    morningSections.every(section => order.includes(section));
}
export function validMorning(plan) {
  return !!plan && typeof plan === 'object' && !Array.isArray(plan) &&
    Object.keys(plan).length === 2 && Object.hasOwn(plan,'order') && validOrder(plan.order) &&
    Object.hasOwn(plan,'task_source') && ['external','not_configured','unknown'].includes(plan.task_source);
}

// A due quote belongs under tenders, including any accompanying team action.
// If only the action is due show it under tasks. Undated quotes without a
// due action need a date check, never a guessed deadline.
export function reviewSection(review) {
  return review.reasons.some(reason=>reason.label==='Quote review') ? 'tenders' : 'tasks';
}
export function morningChecks(projects, today, daily = dailyReviewRows(projects,today)) {
  if (registerCoverage(projects).missingHistory) return null;
  const tasks = [], tenders = [];
  for (const row of daily) {
    (reviewSection(row.review)==='tenders' ? tenders : tasks).push(row);
  }
  const undated = projects.filter(p=>matchesQuote(p,'undated_without_action',today)).sort(compareQuotes);
  return {tasks,tenders,undated};
}

// Preserve the user's project ordering. Match only by the main contractor's
// source ID within one selected register. A name alone cannot join companies.
export function morningCompanies(projects, matches) {
  if (!matches || registerCoverage(projects).missingHistory) return null;
  const groups = new Map();
  let unresolved = 0;
  for (const project of matches) {
    const id = contractorId(project);
    if (!id || id.length>64 || !checkedConversationReference(project) ||
        typeof project.MainContractor!=='string' || !project.MainContractor.trim()) {
      unresolved++;
      continue;
    }
    if (!groups.has(id)) groups.set(id,{project,count:0,portfolio:[]});
    groups.get(id).count++;
  }
  for (const project of projects) groups.get(contractorId(project))?.portfolio.push(project);
  const companies = Array.from(groups,([id,{project,count,portfolio}])=>{
    const name=project.MainContractor.trim();
    const conflict=portfolio.some(p=>typeof p.MainContractor!=='string' ||
      p.MainContractor.trim().toLowerCase()!==name.toLowerCase() || !checkedConversationReference(p));
    return { project, facts:{
      main_contractor_id:id, contractor:conflict ? null : name, check_identity:conflict,
      matched_projects:count, active_projects:portfolio.length,
      ...(conflict ? {} : portfolioActivity(portfolio)),
    }};
  });
  return {companies,unresolved};
}
