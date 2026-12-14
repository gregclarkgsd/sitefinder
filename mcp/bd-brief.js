import { discoveryFilter, discoveryIssue, newestFirst } from '../workspace-discovery.js';
import {
  buyerResearch, compareQuotes, contractorId, earliestAction, londonDay, matchesBuyer, matchesContact,
  matchesQuote, matchesQuoteAward, packageHold, quoteAward, quoteTiming, registerCoverage, siteCheckNeeded,
} from '../src/projectInbox.js';

// Only include the evidence needed for triage. Open get_project for details.
function summary(p, today) {
  return {
    site_id: p.Id.replace(/^site/i, ''),
    project: p.Name, contractor: p.MainContractor, location: p.LaId,
    main_contractor_id: contractorId(p) ?? null,
    first_seen_at: p.FirstSeenAt, package_evidence_available: p.Package !== undefined,
    stage: p.Package?.stage ?? null, awarded_to: p.Package?.awarded_to ?? null,
    priced_for: p.Package?.priced_for ?? null, quote_status: p.Package?.quote_status ?? null,
    quote_award: p.Contact.quoteReview && p.Package !== undefined ? quoteAward(p.Package) : null,
    trade_start_quarter: p.Package?.trade_start_quarter ?? null,
    contact: p.Contact.label, last_contact: p.Contact.last ?? null,
    sitefinder_review: matchesContact(p,'review') ? null : p.Contact.next ?? null,
    queued: matchesContact(p, 'queued'), needs_review: matchesContact(p, 'review'),
    site_check_needed: siteCheckNeeded(p), package_hold: packageHold(p) ?? null,
    buyer_check: p.Package === undefined ? null : buyerResearch(p),
    quote_timing: quoteTiming(p, today), quote_review_day: londonDay(p.Contact.quoteReview?.at) || null,
  };
}

// A CRM task may concern an older job, including one outside the discovery
// window. Match exact site keys only and never infer a CRM relationship.
export function taskProjectContext({projects, lastImport, source}, siteIds) {
  const today = londonDay(Date.now());
  if (registerCoverage(projects).missingHistory)
    throw Error('Contact history unavailable. Keep the CRM tasks unchanged and retry.');
  const byId = new Map();
  for (const project of projects) {
    const id = project.Id.replace(/^site/i, '');
    if (byId.has(id)) throw Error('Conflicting site identifiers. Check project links.');
    byId.set(id,project);
  }
  return {
    source, captured_at: lastImport?.capturedAt ?? null,
    capture_today: londonDay(lastImport?.capturedAt) === today,
    guidance: 'Preserve CRM task order, owner, deadline and status. These are contextual records, not tasks or permission to contact. Unresolved means no verified match. Use a non-null main_contractor_id for a separate portfolio search, not proof of buyer identity. Confirm who is handling the conversation in shared records before chasing.',
    results: siteIds.map(raw => {
      const site_id = raw.replace(/^site/, '');
      const p = byId.get(site_id);
      return p ? {matched:true, ...summary(p,today)} : {matched:false,site_id};
    }),
  };
}

export function bdBrief(feed, {new_since, limit}) {
  const {projects, lastImport} = feed;
  const coverage = registerCoverage(projects);
  const today = londonDay(Date.now());
  const period = new_since ?? (lastImport?.reviewedThrough ? 'review' : '7');
  const issue = discoveryIssue({new_since:period, contact:'new_uncontacted'}, lastImport, coverage);
  if (issue) throw Error(issue);
  if (coverage.missingDiscovery) throw Error('Discovery dates incomplete. Refresh before briefing.');
  const packages = projects.every(p => p.Package !== undefined);
  const list = (filters, rows, order = newestFirst) => ({
    search_projects: {expected_workspace_id:feed.workspace,...filters},
    total: rows.length,
    examples: rows.sort(order).slice(0,limit).map(p => summary(p,today)),
  });
  const arrivals = projects.filter(discoveryFilter({new_since:period}, lastImport, today));
  const due = {action_due_by:today};
  const actions = list(due, projects.filter(discoveryFilter(due,lastImport,today)), earliestAction);
  return {
    source: feed.source, london_day: today, captured_at: lastImport?.capturedAt ?? null,
    reviewed_through: lastImport?.reviewedThrough ?? null, new_since: period,
    warnings: [
      ...(!new_since && period === '7' ? ['No saved review. Showing the last 7 UK calendar days.'] : []),
      ...(!lastImport ? ['No confirmed import. Saved register only.'] :
        londonDay(lastImport.capturedAt) !== today ? ['No source capture today. Report the capture time.'] : []),
      ...(!packages ? ['Package evidence unavailable. Buyer and award checks paused; quote reviews cover tracked quotes only.'] : []),
    ],
    guidance: 'Keep assigned tasks in their original system. Lists overlap. Due signals and quotes are internal reviews, not instructions to call. An award check compares names only: verify the winning contractor and buyer, never assume the package was lost. SiteFinder does not know who owns a conversation. Check shared records or ask the team before chasing. Never infer permission from missing contact.',
    other_job: list({contact:'other_job'}, projects.filter(p => matchesContact(p,'other_job'))),
    do_not_contact: list({contact:'do_not_contact'}, projects.filter(p => matchesContact(p,'do_not_contact'))),
    new_projects: list({new_since:period}, arrivals),
    new_without_contact: list({new_since:period,contact:'new_uncontacted'},
      arrivals.filter(p => matchesContact(p,'new_uncontacted'))),
    sitefinder_reviews_due: actions,
    quotes_due: list({quote_review:'due'}, projects.filter(p => matchesQuote(p,'due',today)), compareQuotes),
    quotes_undated: list({quote_review:'undated'}, projects.filter(p => matchesQuote(p,'undated',today)), compareQuotes),
    quote_award_checks: packages ? list({quote_award:'different'},
      projects.filter(p => matchesQuoteAward(p,'different')), compareQuotes) : null,
    buyer_checks: packages ? list({buyer_research:'needs_check'}, projects.filter(p => matchesBuyer(p,'needs_check'))) : null,
    ...Object.fromEntries(['contacted','queued','review'].map(contact =>
      [contact,list({contact}, projects.filter(p => matchesContact(p,contact)))])),
  };
}
