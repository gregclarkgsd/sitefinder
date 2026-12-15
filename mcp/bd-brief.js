import { checkedViews } from '../workspace-views.js';
import { canonical, channelReview, focusFor } from '../src/teamFocus.js';
import { pursuitSignal } from '../src/pursuitReview.js';
import { changedWork, manualSearch, morningChecks, morningCompanies, registerCatchUp, reviewSection, sourceCoverage } from '../src/morning.js';
import { createHash } from 'node:crypto';
import { discoveryFilter, discoveryIssue, newestFirst } from '../workspace-discovery.js';
import {
  assignmentHold, assignmentStatus, awardResearch, callPreparation, changeReview, changeTime, checkedConversationReference, dailyReviewRows, rankOpportunities, latestChangeFirst, needsImportCheck,
  buyerResearch, compareQuotes, contractorId, contractorProjectIndex, discoveryTime, earliestAction, londonDay, matchesBuyer, matchesContact,
  contractorChangeAt, matchesQuote, matchesQuoteAward, packageHold, portfolioActivity, projectTaskDay, quoteAward, quoteTiming, registerCoverage, siteCheckNeeded, tenderBidderCheck,
} from '../src/projectInbox.js';

export function sourceSummary(project) {
  const research=awardResearch(project);
  const bidder=tenderBidderCheck(project);
  const changed=contractorChangeAt(project);
  const taskDay=projectTaskDay(project);
  const assignee=assignmentStatus(project);
  return {...(research && {award_research:research}),tracking_assignee:assignee,
    ...(changed && {last_contractor_change_at:changed}),
    ...(bidder && {tender_bidder_check:bidder}),
    latest_source_change:changeReview(project),
    ...(project.Contact?.bounceReview && {bounce_review:true}),
    ...(project.Contact?.projectTasks && {project_task_check:project.Contact.projectTasks==='open'?'open':'verify'}),
    ...(taskDay && {project_task_day:taskDay}),
    assignment_hold:assignmentHold(project) ?? null,
    tracking_updated_at:['mine','other'].includes(assignee) ? project.Contact.assignment.trackingUpdatedAt : null,
    publication_date:project.PublicationDate ?? null, project_type:project.ProjectType ?? null};
}

// Only include the evidence needed for triage. Open get_project for details.
function summary(p, today) {
  return {
    site_id: p.Id.replace(/^site/i, ''),
    project: p.Name, contractor: p.MainContractor, location: p.LaId,
    main_contractor_id: contractorId(p) ?? null,
    ...sourceSummary(p), first_seen_at: discoveryTime(p)===undefined?null:p.FirstSeenAt, package_evidence_available: p.Package !== undefined,
    last_changed_at: changeTime(p) === undefined ? null : p.LastChangedAt,
    stage: p.Package?.stage ?? null, awarded_to: p.Package?.awarded_to ?? null,
    priced_for: p.Package?.priced_for ?? null, quote_status: p.Package?.quote_status ?? null,
    quote_award: p.Contact.quoteReview && p.Package !== undefined ? quoteAward(p.Package) : null,
    trade_start_quarter: p.Package?.trade_start_quarter ?? null,
    contact: p.Contact.label, last_contact: p.Contact.last ?? null,
    sitefinder_review: matchesContact(p,'review') ? null : p.Contact.next ?? null,
    ...(!matchesContact(p,'review') && p.Contact.additionalAction && {additional_action:p.Contact.additionalAction}),
    queued: matchesContact(p, 'queued'), needs_review: matchesContact(p, 'review'),
    site_check_needed: siteCheckNeeded(p), package_hold: packageHold(p) ?? null,
    buyer_check: p.Package === undefined ? null : buyerResearch(p),
    quote_timing: quoteTiming(p, today), quote_review_day: londonDay(p.Contact.quoteReview?.at) || null,
  };
}

export function conversationLookup(project,focus) {
  const reference = checkedConversationReference(project);
  if (!reference) return null;
  return {
    reference,
    thread_verified: false,
    manual_search:manualSearch(focus),
    guidance: 'Manual search only. Confirm the job, bidder and scope for each task. Missing correspondence does not prove no contact. Never construct a thread URL or send.',
  };
}

function searchScope(feed,digest) {
  return {
    expected_workspace_id:feed.workspace,
    task_context_digest:digest,
    ...(feed.stagingRevision ? {expected_revision:feed.stagingRevision} : {}),
  };
}

// A CRM task may concern an older job, including one outside the discovery
// window. Match exact site keys only and never infer a CRM relationship.
export function taskProjectContext(feed, siteIds, expectedDigest) {
  const {projects, lastImport, source} = feed;
  checkedViews(feed.shortlistProfile,feed.workspace);
  const focus=feed.shortlistProfile?.focus;
  const today = londonDay(Date.now());
  if (registerCoverage(projects).missingHistory)
    throw Error('Contact history unavailable. Keep the CRM tasks unchanged and retry.');
  const byId = new Map();
  for (const project of projects) {
    const id = project.Id.replace(/^site/i, '');
    if (byId.has(id)) throw Error('Conflicting site identifiers. Check project links.');
    byId.set(id,project);
  }
  const digest = checkTaskSnapshot(discoverySnapshot(feed,today),expectedDigest);
  const results = siteIds.map(raw => {
    const site_id = raw.replace(/^site/, '');
    const p = byId.get(site_id);
    if (p && !checkedConversationReference(p))
      return {matched:false,site_id,reason:'Check project reference'};
    return p ? {matched:true, ...summary(p,today),
      ...(focus?.qualification && {qualification_checks:pursuitSignal(p,focus)}),
      site_status:p.SiteClosed===true ? 'closed' : siteCheckNeeded(p) ? 'check' : 'open',
    } : {matched:false,site_id};
  });
  const linked = new Set(results.filter(row => row.matched).map(row => row.site_id));
  // Limit to firms of matched tasks in this one authorised feed. A missing
  // source ID is unknown; a similar name or a client ID is not a substitute.
  const portfolio = contractorProjectIndex(projects);
  const otherJobs = id => {
    const current = byId.get(id);
    const firm = contractorId(current);
    const others = portfolio(current);
    if (!others) return null;
    return {
      total: others.length, ...portfolioActivity(others),
      examples: others.slice(0,3).map(p => ({
        site_id:p.Id.replace(/^site/i,''), project:p.Name, first_seen_at:discoveryTime(p)===undefined?null:p.FirstSeenAt,
        contact:p.Contact.label, ...sourceSummary(p),
        needs_review:matchesContact(p,'review'), queued:matchesContact(p,'queued'),
        package_evidence_available:p.Package !== undefined, quote_status:p.Package?.quote_status ?? null,
      })),
      search_all_including_current:{...searchScope(feed,digest),main_contractor_id:firm},
    };
  };
  return {
    source, captured_at: lastImport?.capturedAt ?? null, task_context_digest:digest,
    capture_today: londonDay(lastImport?.capturedAt) === today,
    ...channelReview(focus?.channels),
    guidance: 'Preserve CRM task order, owner, deadline and status. These are contextual records, not tasks or permission to contact. Unresolved means no verified match. Use a non-null main_contractor_id for a separate portfolio search, not proof of buyer identity. Confirm who is handling the conversation in shared records before chasing.',
    results,
    other_jobs_by_site: Object.fromEntries([...linked].map(id => [id,otherJobs(id)])),
    other_jobs_guidance: 'Same CCS main contractor ID in this register only, excluding the current project and disputed references. Null means unavailable. Up to three examples. Activity is on those jobs, not proof of the same buyer, quote recipient or permission to contact. Check CRM history separately.',
    call_preparation_by_site: Object.fromEntries([...linked].map(id => [id,callPreparation(byId.get(id))])),
    conversation_lookup_by_site: Object.fromEntries([...linked].map(id => [id,conversationLookup(byId.get(id),focus)])),
  };
}

// Rank only after applying contact and discovery checks, before taking examples.
// One result per job even if multiple rules match. No cross-request preferences.
function shortlist(matches, limit, cursor, scope, focus, scored) {
  const changed = () => { throw Error('Shortlist changed. Restart the briefing with the verified workspace and original priorities.'); };
  if (!matches) return cursor ? changed() : null;
  // A cursor checks continuity, never grants access. Recompute from the
  // currently authorised feed so a new hold cannot leave a cached job visible.
  const offset = cursor?.offset ?? 0;
  const end = Math.min(matches.length,offset + limit);
  const hash = createHash('sha256').update(JSON.stringify(scope));
  for (const {project,rule,matched_on,score,contributions,ranking_facts} of matches)
    hash.update(JSON.stringify([project.Id,project.FirstSeenAt,sourceSummary(project),rule,matched_on,
      ...(scored ? [score,contributions,ranking_facts] : []),
      ...(focus ? [focusFor(project,focus)] : [])]));
  const digestAt = position => hash.copy().update(':'+position).digest('hex');
  if (cursor && (digestAt(offset) !== cursor.digest || offset >= matches.length)) changed();
  return {
    total:matches.length, offset, next_cursor:end < matches.length ? {offset:end,digest:digestAt(end)} : null,
    ...(scored && {scoring:'points'}),
    examples:matches.slice(offset,end).map(({project:p, rule, matched_on,score,contributions,ranking_facts}) => ({
      site_id: p.Id.replace(/^site/i,''), project:p.Name, location:p.LaId,
      contractor:p.MainContractor, client:p.Client, first_seen_at:p.FirstSeenAt,
      ...sourceSummary(p), rule, matched_on,
      ...(scored && {score,contributions,ranking_facts}),
      ...(focus && {team_focus:focusFor(p,focus)}),
    })),
    guidance:(scored ? 'Sum points from each matching rule once. Show the breakdown and rank highest first, newest on ties. Missing evidence earns no points. Scores are research preferences only. ' : '') +
      'Subset of new_without_contact for research only. Show matched fields and check ownership, contact history and external tasks before proposing a next step. Not proof of a relationship or permission to contact.',
  };
}

// Bind continuation to the ordered, visible work, not just its size.
// This is a change detector, never authority to read a workspace.
export function dailyReviewDigest(feed, today, rows) {
  const hash = createHash('sha256').update(JSON.stringify([
    feed.workspace, today, feed.lastImport?.capturedAt, feed.stagingRevision,
  ]));
  for (const {project,review} of rows)
    hash.update(JSON.stringify([summary(project,today),review]));
  return hash.digest('hex');
}

// Changes to a different project can change related-buyer warnings on
// this page. Bind each list to the complete authorised register, not just
// the rows in the page. Never cache the data or grant access via a digest.
export function discoverySnapshot(feed,today) {
  const hash=createHash('sha256').update(JSON.stringify([
    'discovery-v1',feed.workspace,feed.stagingRevision,today,feed.lastImport,
    ...(feed.shortlistProfile ? [canonical(feed.shortlistProfile)] : []),
  ]));
  for(const project of feed.projects) hash.update(JSON.stringify(project));
  return filters=>hash.copy().update(JSON.stringify(Object.entries(filters)
    .filter(([,value])=>value!==undefined).sort(([a],[b])=>a.localeCompare(b)))).digest('hex');
}

// A hold on a different job may change a call card without a new import.
// Bind cards and discovery to the same listing, never to private CRM text.
export function checkTaskSnapshot(version,expected) {
  const digest=version({purpose:'task-context-v2'});
  if (expected !== undefined && expected !== digest)
    throw Error('Task context changed. Discard the call cards and restart the briefing.');
  return digest;
}

export function bdBrief(feed, {new_since, limit, priorities, shortlist_cursor, task_context_digest, team_fit, allow_partial_discovery}) {
  const {projects, lastImport} = feed;
  const views=checkedViews(feed.shortlistProfile,feed.workspace);
  const morning=feed.shortlistProfile?.morning;
  const focus=feed.shortlistProfile?.focus;
  if (team_fit && !focus) throw Error('No workspace research criteria configured.');
  const selected = p=>!team_fit || focusFor(p,focus).fit===team_fit;
  const coverage = registerCoverage(projects);
  const today = londonDay(Date.now());
  const period = new_since ?? (lastImport?.reviewedThrough ? 'review' : '7');
  // Only the discovery lists may be omitted. Contact history, saved review
  // and snapshot checks still apply. Never continue a partial shortlist.
  const paused = coverage.missingDiscovery>0 && allow_partial_discovery===true && !shortlist_cursor;
  const issue = discoveryIssue({new_since:period, contact:'new_uncontacted'}, lastImport,
    paused ? {...coverage,missingDiscovery:0} : coverage);
  if (issue) throw Error(issue);
  if (coverage.missingDiscovery && !paused) throw Error('Discovery dates incomplete. Use search_projects with import_check discovery before briefing.');
  const packages = projects.every(p => p.Package !== undefined);
  const version=discoverySnapshot(feed,today);
  const digest=checkTaskSnapshot(version,task_context_digest);
  const list = (filters, rows, order = newestFirst) => ({
    search_projects: {...searchScope(feed,digest),...filters,...(filters.new_since || filters.updated_since
      ? {discovery_digest:version(filters)} : {})},
    total: rows.length,
    examples: rows.sort(order).slice(0,limit).map(p => ({
      ...summary(p,today), ...(focus && {team_focus:focusFor(p,focus)}),
    })),
  });
  const catchUp=registerCatchUp(projects,today,lastImport?.reviewedThrough,coverage);
  const changed=changedWork(projects,today,lastImport?.reviewedThrough,catchUp);
  const registerLink=(total,filters)=>total===null ? null : {total,
    search_projects:{...searchScope(feed,digest),...filters,discovery_digest:version(filters)}};
  const arrivals = paused ? null : projects.filter(discoveryFilter({new_since:period}, lastImport, today));
  const eligible = arrivals?.filter(p => matchesContact(p,'new_uncontacted'));
  const candidates = eligible?.filter(selected);
  const changes = {updated_since:period};
  const unavailable = discoveryIssue(changes,lastImport,coverage);
  if (shortlist_cursor && !priorities) throw Error('Repeat the original priorities to continue a shortlist.');
  const allRanked = !paused && priorities && rankOpportunities(projects,priorities,period,lastImport?.reviewedThrough,today);
  const ordered = allRanked && allRanked.filter(({project})=>selected(project));
  const totals = {match:0,check:0,outside:0};
  if (focus && !paused) {
    const base=priorities ? allRanked?.map(r=>r.project) : eligible;
    for (const p of base ?? []) totals[focusFor(p,focus).fit]++;
  }
  const ranked = paused ? null : priorities && shortlist(
    ordered,limit,shortlist_cursor,
    [feed.workspace,today,period,lastImport?.capturedAt,lastImport?.reviewedThrough,priorities,feed.stagingRevision,
      ...(views ? [views] : []),...(morning ? [morning] : []),...(focus ? [focus,team_fit] : [])],focus,priorities[0]?.points!==undefined);
  const due = {action_due_by:today};
  const actions = list(due, projects.filter(discoveryFilter(due,lastImport,today)), earliestAction);
  const daily = dailyReviewRows(projects, today);
  const checks = morningChecks(projects,today,daily);
  const firms=paused ? null : morningCompanies(projects,priorities ? ordered?.map(r=>r.project) : candidates.sort(newestFirst));
  return {
    source: feed.source, london_day: today, captured_at: lastImport?.capturedAt ?? null,
    ...(feed.workspace && {source_coverage:sourceCoverage(focus,morning)}),
    task_context_digest:digest,
    ...(views && {workspace_shortlists:views}),
    ...(morning && {workspace_morning:morning}),
    ...(focus && {workspace_focus:focus,research_fit:{
      selected:team_fit ?? 'all',counts:paused || (priorities && !allRanked) ? null : totals,
      guidance:'Counts before the fit filter for the chosen shortlist or new work. A job title match is a research lead only. Check the buyer, evidence and active permissions. Dates use the UK register calendar. CRM and mail settings describe team practice only.',
    }}),
    morning_counts:{
      team_actions:checks.tasks.length, due_quotes:checks.tenders.length, undated_quotes:checks.undated.length,
      research:priorities ? ranked?.total ?? null : candidates?.length ?? null,
      external_tasks:null, tender_board:null,
      guidance:'Follow workspace_morning.order when configured. Route daily_review by morning_section and add only morning_undated to tenders. Each site appears once. Research counts include sites already linked to external tasks. Check external tasks, the tender board and ownership separately.',
    },
    morning_undated:list({quote_review:'undated_without_action'},checks.undated,compareQuotes),
    morning_companies:firms ? {
      total:firms.companies.length, unmatched_sites:firms.unresolved,
      examples:firms.companies.slice(0,limit).map(({facts})=>({
        ...facts, search_all_projects:{...searchScope(feed,digest),main_contractor_id:facts.main_contractor_id},
      })),
      guidance:'First firms in the chosen project order. Totals include projects with existing tasks. These are portfolio checks only. Contact or pricing on a listed job does not establish who was contacted or priced. Resolve any identity conflict before relying on a company match.',
    } : null,
    reviewed_through: lastImport?.reviewedThrough ?? null, new_since: period,
    ...(paused ? {
      discovery_unavailable:'incomplete_dates',
      import_checks:registerLink(projects.filter(p=>needsImportCheck(p,'any')).length,{import_check:'any'}),
    } : coverage.missingChanges && {import_checks:registerLink(coverage.missingChanges,{import_check:'changes'})}),
    catch_up:catchUp && {
      reviewed_through:lastImport?.reviewedThrough ?? null,
      arrivals:registerLink(catchUp.arrivals,{new_since:catchUp.period}),
      changes:registerLink(catchUp.changes,{updated_since:catchUp.period}),
      change_checks:changed && {
        identified:changed.identified,contact_authorised:false,
        examples:changed.rows.slice(0,limit).map(({project,reason,day})=>({
          ...summary(project,today),review_reason:reason,review_due:day,
        })),
        guidance:'Existing jobs within changes. Due reviews first, then quotes, then latest updates. Null latest_source_change means the reason is unavailable. Keep all contact holds.',
      },
      guidance:'Whole active register, including held and assigned projects. Without a personal review use the last 30 UK calendar days. Overlaps the shortlist and selected date lists. Do not add their totals.',
    },
    warnings: [
      ...(paused ? ['New and changed projects unavailable. Check import history before comparing projects.'] : unavailable ? [unavailable] : []),
      ...(!paused && ranked === null ? ['Shortlist unavailable: requested stage or trade evidence is unavailable.'] : []),
      ...(!paused && !new_since && period === '7' ? ['No saved review. Showing the last 7 UK calendar days.'] : []),
      ...(!lastImport ? ['No confirmed import. Saved register only.'] :
        londonDay(lastImport.capturedAt) !== today ? ['No source capture today. Report the capture time.'] : []),
      ...(!packages ? ['Package evidence unavailable. Buyer and award checks paused; quote reviews cover tracked quotes only.'] : []),
    ],
    guidance: 'Keep assigned tasks in their original system. Lists overlap. Due signals and quotes are internal reviews, not instructions to call. An award check compares names only: verify the winning contractor and buyer, never assume the package was lost. The recorded project assignee does not establish who owns a conversation. Check shared records or ask the team before chasing. Never infer permission from missing contact.',
    other_job: list({contact:'other_job'}, projects.filter(p => matchesContact(p,'other_job'))),
    email_check: list({contact:'email_check'}, projects.filter(p => matchesContact(p,'email_check'))),
    bounce_check: list({contact:'bounce'}, projects.filter(p => matchesContact(p,'bounce'))),
    do_not_contact: list({contact:'do_not_contact'}, projects.filter(p => matchesContact(p,'do_not_contact'))),
    new_projects: paused ? null : list({new_since:period}, arrivals),
    [period==='review' ? 'updated_since_review' : 'updated_in_period']:paused || unavailable ? null : {
      ...list(changes,projects.filter(discoveryFilter(changes,lastImport,today)),latestChangeFirst),
      guidance:'Existing active sites by latest change or return only. Earlier changes are unavailable. No award or permission to contact implied.',
    },
    new_without_contact: paused ? null : {
      ...list({new_since:period,contact:'new_uncontacted',...(team_fit && {team_fit})}, candidates),
      guidance:'Register evidence only. On every page, including ranked examples, compare exact site IDs with the supplied active tasks. Keep assigned sites with those tasks, not in new outreach. Flag missing links and unavailable task history. Never treat these counts as permission to contact.',
    },
    ...(priorities ? {new_business_shortlist:ranked} : {}),
    sitefinder_reviews_due: actions,
    project_task_checks: {
      ...list({contact:'project_tasks'},projects.filter(p=>matchesContact(p,'project_tasks'))),
      guidance:'Project warnings, including future and undated work. The earliest known open task day is an internal check. Due projects already appear in daily_review. Confirm all tasks and promises separately.',
    },
    daily_review: {
      search_projects:{...searchScope(feed,digest), daily_review:today,
        daily_review_digest:dailyReviewDigest(feed,today,daily)},
      total:daily.length,
      examples:daily.slice(0,limit).map(({project,review})=>({...summary(project,today),...review,morning_section:reviewSection(review)})),
      guidance:'One row per site with a due team action, project task or quote review. Internal checks only. Keep contact holds and verify ownership and callbacks in team records.',
    },
    quotes_due: list({quote_review:'due'}, projects.filter(p => matchesQuote(p,'due',today)), compareQuotes),
    quotes_undated: list({quote_review:'undated'}, projects.filter(p => matchesQuote(p,'undated',today)), compareQuotes),
    quote_award_checks: packages ? list({quote_award:'different'},
      projects.filter(p => matchesQuoteAward(p,'different')), compareQuotes) : null,
    buyer_checks: packages ? list({buyer_research:'needs_check'}, projects.filter(p => matchesBuyer(p,'needs_check'))) : null,
    ...Object.fromEntries(['contacted','queued','review'].map(contact =>
      [contact,list({contact}, projects.filter(p => matchesContact(p,contact)))])),
  };
}
