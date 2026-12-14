import { discoveryFilter, discoveryIssue, newestFirst } from '../workspace-discovery.js';
import {
  buyerResearch, compareQuotes, earliestAction, londonDay, matchesBuyer, matchesContact,
  matchesQuote, packageHold, quoteTiming, registerCoverage, siteCheckNeeded,
} from '../src/projectInbox.js';

// Only include the evidence needed for triage. Open get_project for details.
function summary(p, today) {
  return {
    site_id: p.Id.replace(/^site/i, ''),
    project: p.Name, contractor: p.MainContractor, location: p.LaId,
    first_seen_at: p.FirstSeenAt, stage: p.Package?.stage ?? null,
    trade_start_quarter: p.Package?.trade_start_quarter ?? null,
    contact: p.Contact.label, last_contact: p.Contact.last ?? null,
    next_action: matchesContact(p,'review') ? null : p.Contact.next ?? null,
    queued: matchesContact(p, 'queued'), needs_review: matchesContact(p, 'review'),
    site_check_needed: siteCheckNeeded(p), package_hold: packageHold(p) ?? null,
    buyer_check: p.Package === undefined ? null : buyerResearch(p),
    quote_timing: quoteTiming(p, today), quote_review_day: londonDay(p.Contact.quoteReview?.at) || null,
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
    search_projects: filters,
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
      ...(!packages ? ['Package evidence unavailable. Buyer checks paused; quote reviews cover tracked quotes only.'] : []),
    ],
    guidance: 'Lists overlap. Due actions and quotes are internal reviews, not instructions to call. Never infer permission from missing contact. Verify the current project and buyer before any outreach.',
    new_projects: list({new_since:period}, arrivals),
    new_without_contact: list({new_since:period,contact:'new_uncontacted'},
      arrivals.filter(p => matchesContact(p,'new_uncontacted'))),
    actions_due: actions,
    quotes_due: list({quote_review:'due'}, projects.filter(p => matchesQuote(p,'due',today)), compareQuotes),
    quotes_undated: list({quote_review:'undated'}, projects.filter(p => matchesQuote(p,'undated',today)), compareQuotes),
    buyer_checks: packages ? list({buyer_research:'needs_check'}, projects.filter(p => matchesBuyer(p,'needs_check'))) : null,
    ...Object.fromEntries(['contacted','queued','review'].map(contact =>
      [contact,list({contact}, projects.filter(p => matchesContact(p,contact)))])),
  };
}
