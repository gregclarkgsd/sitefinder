import {
  checkedConversationReference, contractorId, dailyReviewRows, matchesQuote,
  compareQuotes, portfolioActivity, registerCoverage, discoveredAfter, inboxRange,
  londonDay, newDiscovery, recordedAt, siteDate, updatedAfter, updatedDuring,
} from './projectInbox.js';

// This names the team's intended task source. It says nothing about today's
// access, the current operator or the contents of any external task list.
export const morningSections = ['tasks', 'tenders', 'discovery'];

// Return to the whole register even when personal research rules use a
// shorter window. Keep unavailable dates distinct from an empty result.
export function registerCatchUp(projects,today,cutoff,coverage=registerCoverage(projects)) {
  if (coverage.missingDiscovery || !siteDate(today)) return null;
  if (cutoff!=null && (!siteDate(cutoff) && !recordedAt(cutoff,Date.now()) ||
      londonDay(cutoff)>today)) return null;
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

// Only private callers can contribute a checked task inventory. A team's
// choice of system is never an account check or evidence of an empty list.
export function sourceCoverage(focus,morning,taskState='not_checked') {
  const practice=value=>['external','not_configured'].includes(value) ? value : 'unknown';
  const tasks=['checked','denied','stale','unknown','unavailable','not_configured'].includes(taskState)
    ? taskState : 'not_checked';
  return {
    crm:{practice:practice(focus?.crm),record_access:'not_checked'},
    mail:{practice:practice(focus?.mail),record_access:'not_checked'},
    tasks:{practice:practice(morning?.task_source),record_access:tasks},
    contact_authorised:false,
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
