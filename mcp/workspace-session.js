import {isDeepStrictEqual} from 'node:util';
import {findingDay} from '../src/companyResearch.js';
import {verifiedMembers,verifiedPortfolio} from './company-portfolios.js';
import {assignmentHold, changeReview, compareStamp, dailyReview, inboxRange, packageHold, priorityMatch, recordedAt, siteDate, tenderBidderCheck,
  updatedAfter, updatedDuring, workspaceSitePattern} from '../src/projectInbox.js';
import {manualSearch, reviewSection, validMorning, sourceCoverage} from '../src/morning.js';
import {canonical, sourceProjectType, validFocus} from '../src/teamFocus.js';
import {discoveryPeriods, priorityRules} from '../workspace-discovery.js';

// Wrap a connected MCP SDK client for one read-only briefing. Older servers
// can silently ignore expected_revision; check the reply before returning it.
export async function openWorkspaceSession(agent, workspaceId, expectedRevision) {
  if (typeof workspaceId !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(workspaceId) ||
      (expectedRevision !== undefined && (typeof expectedRevision !== 'string' ||
        !/^[a-f0-9]{40}$/.test(expectedRevision))))
    throw Error('Verify the intended workspace and release before connecting.');
  let stopped = false;
  let snapshot;
  // Bind the minimum team evidence to each exact site in this one briefing.
  // Private task and conversation owners stay in the caller.
  const assignments=new Map();
  const taskMatches=new Map();
  function stop() {
    stopped = true;
    throw Error('Cannot verify this workspace read. Discard the briefing and reconnect.');
  }
  async function receive(name, args) {
    if (stopped) stop();
    const award=name==='list_contractors' && args.award_site_id!==undefined;
    const portfolio=name==='list_contractors' && args.portfolio_role!==undefined;
    const since=name==='list_contractors' ? args.research_since : undefined;
    if (since!==undefined && (!args.research_trade || !siteDate(since) || findingDay(since)!==since)) stop();
    const briefing=award || portfolio || name==='get_project' || name==='get_task_project_context' || name==='get_bd_brief' || name==='search_projects';
    if (briefing && snapshot !== undefined) {
      if (!snapshot || (args.task_context_digest !== undefined && args.task_context_digest !== snapshot)) stop();
      args={...args,task_context_digest:snapshot};
    }
    let data;
    try {
      const response = await agent.callTool({name, arguments:args});
      if (!response.isError && response.content?.length === 1 && response.content[0].type === 'text')
        data = JSON.parse(response.content[0].text);
    } catch {
      stop();
    }
    if (stopped || data?.workspace_id !== workspaceId ||
        data.staging_revision !== expectedRevision) stop();
    if (award && (!args.task_context_digest || data.award_site_id!==args.award_site_id ||
        data.award_company!==args.company_check?.company || data.lookup_authorised!==false ||
        data.contact_authorised!==false || data.company_check?.before_lookup?.lookup_authorised!==false)) stop();
    if (name==='list_contractors' && args.research_trade!==undefined) {
      const overview=data.team_research;
      const pack=packages.find(p=>p.trade===args.research_trade);
      if (!pack || !researchCompanies.length || !Array.isArray(overview?.companies) ||
          overview.companies.length!==researchCompanies.length) stop();
      const companies=overview.companies.map((row,i)=>{
        const states=row?.title_states;
        if (!['matched','unmatched','ambiguous'].includes(row?.state)) stop();
        if (row.state==='ambiguous' ? states!==null :
          !Array.isArray(states) || states.length!==pack.roles.length ||
          states.some(state=>!['no_finding','rejected_only','reviewed','check_date','review_required'].includes(state)
            || (row.state==='unmatched' && state!=='no_finding'))) stop();
        const summary={company:researchCompanies[i],state:row.state,title_states:states};
        if (since===undefined) return summary;
        const dates=row.date_checks;
        if (states===null) return {...summary,date_checks:null};
        if (!Array.isArray(dates) || dates.length!==states.length) stop();
        return {...summary,date_checks:states.map((state,index)=>{
          if (state==='no_finding' || state==='rejected_only') return null;
          const entry=dates[index];
          if (!entry || ![entry.before,entry.since,entry.undated].every(n=>Number.isSafeInteger(n) && n>=0)
            || !(entry.before || entry.since || entry.undated)
            || (state==='check_date' && !entry.undated) || (state==='reviewed' && entry.undated)) stop();
          return {before:entry.before,since:entry.since,undated:entry.undated};
        })};
      });
      if (!isDeepStrictEqual(overview,{trade:pack.trade,titles:pack.roles,companies,
          ...(since!==undefined ? {research_since:since} : {}),
          current_crm:'not_checked',lookup_authorised:false,contact_authorised:false})) stop();
    }
    if (name==='list_contractors' && args.company_check?.trade!==undefined) {
      const result=data.company_check;
      const trade=args.company_check.trade;
      const pack=packages.find(entry=>entry.trade===trade);
      if (!pack || result?.trade!==trade || result.before_lookup?.lookup_authorised!==false ||
          !['matched','unmatched','ambiguous'].includes(result.state)) stop();
      if (result.state==='ambiguous') {
        if (result.title_checks!==null) stop();
      } else if (!Array.isArray(result.title_checks) ||
          !isDeepStrictEqual(result.title_checks.map(row=>row?.title),pack.roles)) stop();
    }
    if (['get_task_project_context','get_project','search_projects'].includes(name) &&
        !isDeepStrictEqual(data.channel_review,channelReview)) stop();
    if (name==='get_project') {
      const id=workspaceSitePattern.exec(args.site_id)?.[1];
      if (!id || data.site_id!==id) stop();
      if (data.conversation_lookup!=null) checkLookup(data.conversation_lookup,id);
    }
    if (name==='get_task_project_context') {
      const requested=new Set((Array.isArray(args.site_ids)?args.site_ids:[]).map(site=>workspaceSitePattern.exec(site)?.[1]));
      if (data.results!==undefined) {
        if (!Array.isArray(data.results) || data.results.length!==args.site_ids?.length) stop();
        for (const [i,row] of data.results.entries()) {
          const id=workspaceSitePattern.exec(args.site_ids[i])?.[1];
          if (!id || row?.site_id!==id || typeof row.matched!=='boolean' ||
              (taskMatches.has(id) && taskMatches.get(id)!==row.matched)) stop();
          // An ambiguous reference may appear in the register despite being
          // unavailable to link. Compare match status only between task reads.
          taskMatches.set(id,row.matched);
          if (row.matched) verifyAssignment(row);
        }
      }
      for (const [id,lookup] of Object.entries(data.conversation_lookup_by_site ?? {})) {
        if (!requested.has(id)) stop();
        checkLookup(lookup,id);
      }
    }
    if (name==='get_bd_brief' && (settingsKey(data)!==initialPlan ||
        (data.source_coverage!==undefined && !isDeepStrictEqual(data.source_coverage,
          sourceCoverage(identity.workspace_focus,identity.workspace_morning))))) stop();
    if (briefing) {
      // Allow a single legacy read, never combine it with another snapshot.
      // Recheck after awaiting: concurrent replies may arrive in either order.
      const digest=data.task_context_digest;
      if ((digest !== undefined && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) ||
          (args.task_context_digest !== undefined && args.task_context_digest !== digest) ||
          (snapshot !== undefined && (!snapshot || snapshot !== digest))) stop();
      snapshot=digest ?? null;
    }
    if (name==='get_bd_brief') {
      for (const list of [...Object.values(data),data.catch_up?.change_checks]) {
        if (!Array.isArray(list?.examples)) continue;
        for (const row of list.examples) if (row?.site_id!==undefined) verifyAssignment(row);
      }
    }
    if (name==='search_projects' && Array.isArray(data.projects))
      for (const row of data.projects) verifyAssignment(row);
    if (name==='get_project') verifyAssignment(data);
    if (portfolio && !verifiedPortfolio(data,args,workspaceId,expectedRevision,snapshot)) stop();
    if (name==='search_projects' && args.company_portfolio && !verifiedMembers(data,args,snapshot)) stop();
    const paused=name==='get_bd_brief' && data.discovery_unavailable!==undefined;
    if (paused) {
      const period=args.new_since ?? (data.reviewed_through ? 'review' : '7');
      const updates=period==='review' ? 'updated_since_review' : 'updated_in_period';
      if (identity.supports_partial_discovery!==true || args.allow_partial_discovery!==true || args.shortlist_cursor ||
          data.discovery_unavailable!=='incomplete_dates' || !data.import_checks ||
          data.new_since!==period || !discoveryPeriods.includes(period) ||
          (period==='review' && !siteDate(data.reviewed_through) && !recordedAt(data.reviewed_through,Date.now())) ||
          data.catch_up!==null || data.new_projects!==null || data.new_without_contact!==null ||
          data[updates]!==null || data[period==='review'?'updated_in_period':'updated_since_review']!==undefined ||
          data.new_business_shortlist!==(args.priorities ? null : undefined) ||
          data.morning_companies!==null || data.morning_counts?.research!==null ||
          (data.workspace_focus ? data.research_fit?.counts!==null : data.research_fit!==undefined)) stop();
    }
    if (name==='get_bd_brief' && data.catch_up!=null) verifyCatchUp(data);
    if (name==='get_bd_brief' && data.import_checks!==undefined) {
      const link=data.import_checks;
      const digest=link?.search_projects?.discovery_digest;
      if (!snapshot || (!paused && data.catch_up?.changes!==null) || !Number.isSafeInteger(link?.total) || link.total<1 ||
          typeof digest!=='string' || !/^[a-f0-9]{64}$/.test(digest) ||
          !isDeepStrictEqual(link.search_projects,{
            expected_workspace_id:workspaceId,task_context_digest:snapshot,import_check:paused?'any':'changes',
            discovery_digest:digest,...(expectedRevision && {expected_revision:expectedRevision}),
          })) stop();
    }
    return data;
  }
  function verifyCatchUp(brief) {
    const {reviewed_through:cutoff,arrivals,changes}=brief.catch_up;
    if (cutoff!==brief.reviewed_through || !snapshot ||
        (cutoff!==null && !siteDate(cutoff) && !recordedAt(cutoff,Date.now()))) stop();
    const window=cutoff ? 'review' : '30';
    const checks=brief.catch_up.change_checks;
    if (checks!=null) {
      const {identified,examples}=checks;
      if (!changes?.total || !siteDate(brief.london_day) || checks.contact_authorised!==false ||
          !Number.isSafeInteger(identified) || identified<0 || identified>changes.total ||
          !Array.isArray(examples) || !examples.length || examples.length>Math.min(5,changes.total)) stop();
      const [from]=inboxRange({period:window},brief.london_day);
      const seen=new Set();
      let known=0,prior='';
      for (const row of examples) {
        const id=row?.site_id;
        if(typeof id!=='string' || workspaceSitePattern.exec(id)?.[1]!==id || seen.has(id) ||
            typeof row.needs_review!=='boolean' || !row.contact) stop();
        seen.add(id);
        const info=row.latest_source_change;
        const site={FirstSeenAt:row.first_seen_at,LastChangedAt:row.last_changed_at,
          LastChangeEvidence:info && {at:info.at,kinds:info.kinds}};
        if (!(cutoff ? updatedAfter(site,cutoff) : updatedDuring(site,from,brief.london_day)) ||
            !isDeepStrictEqual(info,changeReview(site))) stop();
        if(info) known++;
        const key=row.review_reason==='Review due' && siteDate(row.review_due) && row.review_due<=brief.london_day
          ? row.review_due : row.review_due!==null ? null :
            row.review_reason==='Quote on file' ? 'y' : row.review_reason==='Listing update' ? 'z' : null;
        if(!key || key<prior) stop();
        prior=key;
      }
      if(known>identified || identified-known>changes.total-examples.length) stop();
    }
    const updated=cutoff ? brief.updated_since_review : brief.updated_in_period;
    for (const [key,list,matching] of [['new_since',arrivals,brief.new_projects],['updated_since',changes,updated]]) {
      if (key==='updated_since' && list===null) {
        if (brief.new_since===window && matching!==null) stop();
        continue;
      }
      const digest=list?.search_projects?.discovery_digest;
      if (!Number.isSafeInteger(list?.total) || list.total<0 || typeof digest!=='string' ||
          !/^[a-f0-9]{64}$/.test(digest) || !isDeepStrictEqual(list.search_projects,{
            expected_workspace_id:workspaceId,task_context_digest:snapshot,[key]:window,
            discovery_digest:digest,...(expectedRevision && {expected_revision:expectedRevision}),
          })) stop();
      if (brief.new_since===window && (list.total!==matching?.total ||
          !isDeepStrictEqual(list.search_projects,matching.search_projects))) stop();
    }
  }
  const identity = await receive('get_workspace_context', {});
  function planKey(plan) {
    if (plan===undefined) return null;
    if (!validMorning(plan)) stop();
    return JSON.stringify([plan.task_source,plan.order]);
  }
  function settingsKey(data) {
    const focus=data.workspace_focus;
    if (focus!==undefined && !validFocus(focus)) stop();
    return JSON.stringify([planKey(data.workspace_morning),canonical(focus)]);
  }
  const initialPlan=settingsKey(identity);
  const manual=manualSearch(identity.workspace_focus);
  function checkLookup(lookup,id) {
    // Previous releases provided only the checked reference and thread flag.
    if (lookup?.reference!=='CCS '+id || lookup.thread_verified!==false ||
        (lookup.manual_search!==undefined && !isDeepStrictEqual(lookup.manual_search,manual))) stop();
  }
  const packages=structuredClone(identity.workspace_focus?.packages ?? []);
  const researchCompanies=[...(identity.workspace_focus?.research_companies ?? [])];
  const channelReview=identity.workspace_focus?.channels ?
    {...identity.workspace_focus.channels,contact_authorised:false} : undefined;
  const scope = {expected_workspace_id:workspaceId,
    ...(expectedRevision ? {expected_revision:expectedRevision} : {})};
  let taskOrder, worklist;
  function checkedRules(value) {
    if (value===undefined) return;
    const parsed=priorityRules.safeParse(value);
    if (!parsed.success) stop();
    return parsed.data;
  }
  function checkOrder(previous,row) {
    if (previous && (row.score>previous.score || (row.score===previous.score &&
        compareStamp(row.first_seen_at,previous.first_seen_at)>0))) stop();
  }
  // Check all criteria, not just the server's claimed matches. Otherwise a
  // missing contribution could make a perfectly summed score misleading.
  function checkScoring(page,rules) {
    const scored=rules?.[0]?.points!==undefined;
    if (page==null) {
      if (scored && (page!==null || !rules.some(r=>r.trade || r.main_contract_stage))) stop();
      return;
    }
    if (page.scoring!==(scored?'points':undefined) || !Array.isArray(page.examples)) stop();
    const fields=new Set((rules ?? []).flatMap(rule=>Object.keys(rule).filter(k=>k!=='points' && rule[k]!==undefined)));
    let previous;
    for (const row of page.examples) {
      if (!row || typeof row!=='object' || Array.isArray(row)) stop();
      if (!scored) {
        if (['score','contributions','ranking_facts'].some(k=>Object.hasOwn(row,k))) stop();
        continue;
      }
      const {ranking_facts:facts,rule,matched_on,score,contributions}=row;
      const seen=row.first_seen_at;
      if (!facts || typeof facts!=='object' || Array.isArray(facts) ||
          Object.keys(facts).length!==fields.size ||
          !(siteDate(seen) ? Date.parse(seen)<=Date.now() : recordedAt(seen,Date.now()))) stop();
      for (const key of fields) {
        const value=facts[key];
        if (!Object.hasOwn(facts,key) ||
            ((key==='location' || key==='project_type') && value!==(row[key] ?? null))) stop();
        if (value===null) continue;
        // An explicitly blank location can never match a non-empty rule,
        // but another criterion can still qualify that site for research.
        if (typeof value!=='string' || (key!=='location' && !value.trim()) ||
            (key.endsWith('_id') && !/^[1-9]\d*$/.test(value)) ||
            (key==='project_type' && !sourceProjectType(value)) ||
            (key==='main_contract_stage' && !['live','tender'].includes(value))) stop();
      }
      const computed=priorityMatch(facts,rules);
      if (!isDeepStrictEqual(computed,{rule,matched_on,score,contributions})) stop();
      checkOrder(previous,row);
      previous=row;
    }
  }
  // Internal reviews remain visible even for assigned or suppressed sites.
  // Matching a site does not establish the same bidder, scope or commitment.
  function dailyRows(rows, list) {
    return rows.map(row => {
      const id = row?.site_id;
      if (typeof id !== 'string' || workspaceSitePattern.exec(id)?.[1] !== id ||
          list.seen.has(id) || !siteDate(row.day) || row.day > list.filters.daily_review ||
          row.day < list.lastDay || !Array.isArray(row.reasons) || !row.reasons.length ||
          row.reasons[0]?.day !== row.day || typeof row.needs_review !== 'boolean' ||
          typeof row.contact !== 'string' || !row.contact ||
          row.reasons.some(reason => !siteDate(reason?.day) || reason.day < row.day ||
            reason.day > list.filters.daily_review || typeof reason.label !== 'string' || !reason.label)) stop();
      // Rebuild the due list from the disclosed dates on every page. Do not
      // accept a missing obligation, a future reason or a held email review.
      const {sitefinder_review:next,additional_action:second,quote_review_day:quote}=row;
      for (const item of [next,second]) {
        if (item!=null && (row.needs_review || !['Team action','Review follow-up'].includes(item.label) ||
            !isDeepStrictEqual(item,{label:item.label,at:item.at}) ||
            (!siteDate(item.at) && !recordedAt(item.at,Infinity)))) stop();
      }
      if (second!=null && (!next || next.label===second.label || compareStamp(next.at,second.at)>0)) stop();
      if (quote!=null && !siteDate(quote)) stop();
      const expected=dailyReview({Contact:{label:row.contact,next,additionalAction:second,
        ...taskEvidence(row),
        quoteReview:quote ? {at:quote} : undefined}},list.filters.daily_review);
      if (!isDeepStrictEqual(expected,{day:row.day,reasons:row.reasons})) stop();
      if (row.morning_section!==undefined && row.morning_section!==reviewSection(row)) stop();
      if (list.other?.has(id)) stop();
      list.seen.add(id);
      list.lastDay = row.day;
      return {...row, morning_section:reviewSection(row), task_indices:list.coverage.task_coverage === 'not_checked'
        ? null : [...(list.slots.get(id) ?? [])]};
    });
  }
  function taskEvidence(row) {
    const {project_task_day:projectTaskDay,project_task_check:projectTasks}=row;
    if ((projectTasks!==undefined && !['open','verify'].includes(projectTasks)) ||
        (projectTaskDay!==undefined && (projectTasks!=='open' || !siteDate(projectTaskDay)))) stop();
    return {projectTasks,projectTaskDay};
  }
  function verifyAssignment(row) {
    if (!row || typeof row.site_id!=='string') stop();
    const {site_id:id,tracking_assignee:status,tracking_updated_at:stamp}=row;
    // The original test release lacks this entire projection. Keep the
    // absence distinct from a checked row with no recorded assignee.
    const legacy=status===undefined && stamp===undefined && row.assignment_hold===undefined &&
      row.project_task_check===undefined && row.project_task_day===undefined;
    if (!legacy) {
      if (!['mine','other','verify','unknown'].includes(status) ||
          (['mine','other'].includes(status) ? !recordedAt(stamp,Date.now()) : stamp!==null)) stop();
      const expected=assignmentHold({Contact:{assignment:status==='unknown' ? undefined : {status,trackingUpdatedAt:stamp}}});
      if (row.assignment_hold!==(expected ?? null)) stop();
    }
    const evidence={status,stamp,...taskEvidence(row)};
    if (assignments.has(id) && !isDeepStrictEqual(assignments.get(id),evidence)) stop();
    assignments.set(id,evidence);
  }
  function undatedRows(rows,list) {
    return rows.map(row=>{
      const id=row?.site_id;
      if (typeof id!=='string' || workspaceSitePattern.exec(id)?.[1]!==id ||
          list.seen.has(id) || list.other.has(id) || row.quote_timing!=='No date' ||
          typeof row.needs_review!=='boolean' || !row.contact || typeof row.contact!=='string') stop();
      const {projectTaskDay}=taskEvidence(row);
      if (projectTaskDay && projectTaskDay<=list.today) stop();
      list.seen.add(id);
      return {...row,morning_section:'tenders',task_indices:list.coverage.task_coverage==='not_checked'
        ? null : [...(list.slots.get(id) ?? [])]};
    });
  }
  // The first morning page uses brief summaries, subsequent pages use search
  // rows. Verify the same warning before discarding the private package fields.
  function verifyBidder(p,search=false) {
    if (!p) stop();
    const evidence=p.latest_source_change;
    const project={
      MainContractor:search?p.main_contractor:p.contractor,
      Package:search?p.package_evidence:p,
      LastContractorChangeAt:p.last_contractor_change_at,
      FirstSeenAt:p.first_seen_at,LastChangedAt:p.last_changed_at,
      LastChangeEvidence:evidence && {at:evidence.at,kinds:evidence.kinds},
    };
    const bidder=tenderBidderCheck(project);
    if (!isDeepStrictEqual(p.tender_bidder_check ?? null,bidder) ||
        (bidder && p.package_hold!==packageHold(project))) stop();
    return bidder;
  }
  function reviewRow(p) {
    const bidder=verifyBidder(p,true);
    return {
      ...(bidder && {tender_bidder_check:bidder}),
      site_id:p?.site_id,project:p?.project_name,contact:p?.project_contact_history,
      sitefinder_review:p?.next_action ?? null,
      ...(p?.additional_action && {additional_action:p.additional_action}),
      ...(p?.project_task_check!==undefined && {project_task_check:p.project_task_check}),
      ...(p?.project_task_day!==undefined && {project_task_day:p.project_task_day}),
      tracking_assignee:p?.tracking_assignee,tracking_updated_at:p?.tracking_updated_at,
      assignment_hold:p?.assignment_hold,quote_timing:p?.quote_review?.timing ?? null,
      quote_review_day:p?.quote_review?.team_date ?? null,
      needs_review:p?.needs_review,queued:p?.outreach_pending,package_hold:p?.package_hold,
    };
  }
  function taskReferences(references) {
    if (references === undefined) return null;
    if (!Array.isArray(references)) stop();
    return Array.from(references, value =>
      typeof value === 'string' ? workspaceSitePattern.exec(value)?.[1] ?? null : null);
  }
  function separate(rows, slots, seen) {
    const research = [], already_assigned = [];
    for (const row of rows) {
      const id = row?.site_id;
      if (typeof id !== 'string' || workspaceSitePattern.exec(id)?.[1] !== id || seen.has(id)) stop();
      seen.add(id);
      const indices = slots.get(id);
      if (indices) already_assigned.push({site_id:id,task_indices:[...indices]});
      else research.push(row);
    }
    return {research,already_assigned};
  }
  async function nextPage(list, references, limit) {
    if (stopped || !list || list.reading || JSON.stringify(taskReferences(references)) !== taskOrder ||
        !Number.isInteger(limit) || limit < 1 || limit > 100) stop();
    const {seen,total,filters} = list;
    const offset = seen.size;
    if (offset === total) return null;
    list.reading = true;
    const page = await session.read('search_projects',{...filters,offset,limit});
    if (stopped || page.offset !== offset || page.total_matches !== total ||
        page.returned !== Math.min(limit,total-offset) || !Array.isArray(page.projects) ||
        page.projects.length !== page.returned) stop();
    return page;
  }
  const initialRole = identity.role;
  const session = {
    identity,
    async confirmRole() {
      const current = await receive('get_workspace_context',{});
      if (!initialRole || current.role !== initialRole || settingsKey(current)!==initialPlan ||
          current.supports_partial_discovery!==identity.supports_partial_discovery) stop();
    },
    // Do not send CRM task data to discovery. Compare exact references locally
    // and keep task positions (including repeats) for the caller to join.
    async morningReview(references, options = {}) {
      if (!options || typeof options !== 'object' || Array.isArray(options) ||
          (options.expected_workspace_id !== undefined && options.expected_workspace_id !== workspaceId) ||
          (options.expected_revision !== undefined && options.expected_revision !== expectedRevision)) stop();
      const linked = references !== undefined;
      const ids = taskReferences(references);
      const order = JSON.stringify(ids);
      const {new_since, limit, shortlist_cursor:cursor, task_context_digest, team_fit} = options;
      const priorities=checkedRules(options.priorities);
      // Consume the private cursor before either read. A parallel retry,
      // replay or skipped page invalidates the whole briefing.
      if (stopped) stop();
      let shortlist_cursor;
      if (cursor !== undefined) {
        const next = worklist?.ranked?.next;
        if (!next || taskOrder !== order || !priorities || !isDeepStrictEqual(priorities,worklist.ranked.priorities) ||
            cursor?.offset !== next.offset || cursor.digest !== next.digest ||
            Object.keys(cursor).length !== 2) stop();
        shortlist_cursor = next;
        worklist.ranked.next = null;
      } else if (taskOrder !== undefined) stop();
      taskOrder = order;
      const tasks = linked ? await session.taskCards(ids) : null;
      const brief = await session.read('get_bd_brief',{new_since,priorities,limit,shortlist_cursor,task_context_digest,
        ...(identity.supports_partial_discovery===true && !shortlist_cursor && {allow_partial_discovery:true}),
        ...(team_fit!==undefined && {team_fit})});
      if (stopped || settingsKey(brief)!==initialPlan) stop();
      if (team_fit!==undefined && (!brief.workspace_focus || brief.research_fit?.selected!==team_fit)) stop();
      const slots = new Map();
      let unresolved = 0;
      tasks?.cards.forEach((card,index) => {
        if (!card.matched) { unresolved++; return; }
        if (!slots.has(card.site_id)) slots.set(card.site_id,[]);
        slots.get(card.site_id).push(index);
      });
      const coverage = {
        task_coverage: !linked ? 'not_checked' : unresolved ? 'unresolved_links' : 'supplied_tasks_only',
        unresolved_tasks: linked ? unresolved : null,
      };
      const compare = (list, seen, ranked=false) => {
        if (!list) return list;
        if (!Array.isArray(list.examples)) stop();
        // Ranked rows carry a compact set of facts. Reject any conflicting
        // action or hold before splitting out tasks, including page one.
        if (list.examples.some(row=>!row || row.assignment_hold!=null || row.additional_action!=null ||
            row.project_task_check!=null || row.project_task_day!=null ||
            row.sitefinder_review!=null || row.last_contact!=null || row.package_hold!=null ||
            row.next_action!=null || row.needs_review || row.queued ||
            ((!ranked || row.contact!==undefined) && row.contact!=='No contact logged') ||
            (!ranked && (row.queued!==false || row.needs_review!==false ||
              row.last_contact!==null || row.sitefinder_review!==null || row.package_hold!==null)))) stop();
        // Totals and continuation arguments belong to the unfiltered register.
        const {examples,total,...rest} = list;
        return {...rest,register_total:total,...separate(examples,slots,seen)};
      };
      const seen = new Set();
      const ordinary = compare(brief.new_without_contact,seen);
      const total = ordinary?.register_total;
      if (brief.discovery_unavailable) {
        worklist = {paused:true};
      } else {
        if (!Number.isSafeInteger(total) || seen.size !== Math.min(total, limit ?? 5)) stop();
        // Never copy arbitrary server arguments into the next request.
        const {discovery_digest,contact,new_since:period} = ordinary.search_projects ?? {};
        if (ordinary.search_projects?.team_fit!==team_fit || contact !== 'new_uncontacted' || typeof period !== 'string' || period !== brief.new_since ||
            (new_since !== undefined && new_since !== period) ||
            typeof discovery_digest !== 'string' || !/^[a-f0-9]{64}$/.test(discovery_digest)) stop();
        if (shortlist_cursor) {
          if (worklist.total !== total || worklist.filters.discovery_digest !== discovery_digest) stop();
        } else {
          worklist = {filters:{new_since:period,contact,discovery_digest,...(team_fit && {team_fit})},slots,coverage,seen,total};
        }
        ordinary.next_offset = worklist.seen.size < total ? worklist.seen.size : null;
      }
      const daily = brief.daily_review;
      const {daily_review, daily_review_digest} = daily?.search_projects ?? {};
      if (!siteDate(daily_review) || daily_review !== brief.london_day ||
          typeof daily_review_digest !== 'string' || !/^[a-f0-9]{64}$/.test(daily_review_digest) ||
          !Number.isSafeInteger(daily.total) || !Array.isArray(daily.examples) ||
          daily.examples.length !== Math.min(daily.total, limit ?? 5)) stop();
      const checks = {filters:{daily_review,daily_review_digest},seen:new Set(),lastDay:'',
        total:daily.total,slots,coverage};
      for(const row of daily.examples) verifyBidder(row);
      daily.examples = dailyRows(daily.examples,checks);
      if (!shortlist_cursor) worklist.daily = checks;
      const current = worklist.daily;
      if (current.total !== checks.total || current.filters.daily_review_digest !== daily_review_digest) stop();
      daily.next_offset = current.seen.size < current.total ? current.seen.size : null;
      const undated=brief.morning_undated;
      if (undated!==undefined) {
        if (undated?.search_projects?.quote_review!=='undated_without_action' ||
            !Number.isSafeInteger(undated.total) || !Array.isArray(undated.examples) ||
            undated.examples.length!==Math.min(undated.total,limit ?? 5)) stop();
        const list={filters:{quote_review:'undated_without_action'},slots,coverage,today:daily_review,
          total:undated.total,seen:new Set(),other:current.seen};
        for(const row of undated.examples) verifyBidder(row);
        undated.examples=undatedRows(undated.examples,list);
        if (!shortlist_cursor) {
          worklist.undated=list;
          current.other=list.seen;
        }
        const saved=worklist.undated;
        if (!saved || saved.total!==list.total) stop();
        undated.next_offset=saved.seen.size<saved.total ? saved.seen.size : null;
      } else if (worklist.undated) stop();
      // A missing package feed may return null on the first page only.
      // Rank and count all sites, including those matched to existing tasks.
      const page = brief.new_business_shortlist;
      if ((!priorities && page !== undefined) || (priorities && page === undefined) ||
          (shortlist_cursor && page === null)) stop();
      let ranked = page;
      if (page != null) {
        const list = worklist.ranked ??= {seen:new Set(),total:page.total,priorities};
        const offset = list.seen.size;
        if (!Number.isSafeInteger(list.total) || list.total > total ||
            page.total !== list.total || page.offset !== offset ||
            !Array.isArray(page.examples) || page.examples.length !== Math.min(limit ?? 5,list.total-offset)) stop();
        if (page.scoring==='points' && page.examples.length) {
          // Keep the boundary privately, including assigned sites that will
          // be removed from research and rows the caller may later edit.
          checkOrder(list.last,page.examples[0]);
          const {score,first_seen_at}=page.examples.at(-1);
          list.last={score,first_seen_at};
        }
        ranked = compare(page,list.seen,true);
        const next = page.next_cursor;
        if (list.seen.size === list.total) {
          if (next !== null) stop();
        } else {
          if (next?.offset !== list.seen.size || typeof next.digest !== 'string' ||
              !/^[a-f0-9]{64}$/.test(next.digest)) stop();
          list.next = {offset:next.offset,digest:next.digest};
        }
      }
      return {
        tasks,...coverage,
        review: {...brief,new_without_contact:ordinary,new_business_shortlist:ranked},
      };
    },
    async nextDailyPage(references, limit = 25) {
      const list = worklist?.daily;
      const page = await nextPage(list,references,limit);
      if (stopped) stop();
      if (!page) return null;
      const rows = page.projects.map(p => ({
        ...reviewRow(p),
        day:p?.daily_review?.day, reasons:p?.daily_review?.reasons, morning_section:p?.morning_section,
      }));
      const examples = dailyRows(rows,list);
      list.reading = false;
      return {...list.coverage,examples,total:list.total,offset:page.offset,
        next_offset:list.seen.size < list.total ? list.seen.size : null};
    },
    async nextUndatedPage(references,limit=25) {
      const list=worklist?.undated;
      const page=await nextPage(list,references,limit);
      if (stopped) stop();
      if (!page) return null;
      const examples=undatedRows(page.projects.map(reviewRow),list);
      list.reading=false;
      return {...list.coverage,examples,total:list.total,offset:page.offset,
        next_offset:list.seen.size < list.total ? list.seen.size : null};
    },
    // Advance by register rows, not by unassigned rows. The task index
    // stays in this session; no task text or IDs are sent to search.
    async nextResearchPage(references, limit = 25) {
      const list = worklist;
      if (list?.paused) stop();
      const page = await nextPage(list,references,limit);
      if (stopped) stop();
      if (!page) return null;
      const {seen,total,slots,coverage} = list;
      if (page.projects.some(row => row?.project_contact_history!=='No contact logged' ||
            row.contact_logged !== false || row.needs_review !== false || row.assignment_hold!=null ||
            row.outreach_pending !== false || row.package_hold !== null ||
            row.last_contact !== null || row.next_action !== null || row.additional_action!=null ||
            row.project_task_check!=null || row.project_task_day!=null)) stop();
      const result = separate(page.projects,slots,seen);
      list.reading = false;
      return {...coverage,...result,register_total:total,offset:page.offset,next_offset:seen.size < total ? seen.size : null};
    },
    // Keep private CRM tasks in the caller. Only exact, distinct site IDs
    // cross the wire. Never publish a partially prepared call list.
    async taskCards(references) {
      if (stopped || !Array.isArray(references)) stop();
      const keys = Array.from(references, value =>
        typeof value === 'string' ? workspaceSitePattern.exec(value)?.[1] : undefined);
      const sites = [...new Set(keys.filter(Boolean))];
      const cards = new Map();
      let capture;
      for (let i = 0; i < sites.length; i += 25) {
        const site_ids = sites.slice(i, i + 25);
        const data = await receive('get_task_project_context', {...scope, site_ids});
        if (!Array.isArray(data.results) || data.results.length !== site_ids.length ||
            (i && (!capture || capture !== data.captured_at))) stop();
        capture = data.captured_at;
        if (sites.length > 25 && (typeof capture !== 'string' || !Number.isFinite(Date.parse(capture)))) stop();
        for (const [index, id] of site_ids.entries()) {
          const row = data.results[index];
          if (!row.matched) {
            cards.set(id, {matched:false, site_id:id, reason:row.reason ?? 'No verified match'});
            continue;
          }
          const checks = data.call_preparation_by_site?.[id];
          const lookup = data.conversation_lookup_by_site?.[id];
          if (!checks || !lookup || !Object.hasOwn(data.other_jobs_by_site ?? {}, id)) stop();
          cards.set(id, {matched:true, site_id:id, project:row, checks,
            ...(channelReview && {channel_review:channelReview}),
            other_jobs:data.other_jobs_by_site[id], manual_reference:lookup.reference,manual_search:manual});
        }
      }
      return {
        captured_at:capture ?? null,
        cards:keys.map(id => id ? structuredClone(cards.get(id)) :
          {matched:false, reason:'Check project reference'}),
      };
    },
    async read(name, args = {}) {
      if (!['search_projects','get_project','list_contractors','list_locations',
            'get_task_project_context','get_bd_brief','sitefinder_status'].includes(name) ||
          (args.expected_workspace_id !== undefined && args.expected_workspace_id !== workspaceId) ||
          (args.expected_revision !== undefined && args.expected_revision !== expectedRevision)) stop();
      const request = {...args,...scope};
      const rules=name==='get_bd_brief' ? checkedRules(request.priorities) : undefined;
      if (rules) request.priorities=structuredClone(rules);
      const data = await receive(name, request);
      if (name==='get_bd_brief' && !data.discovery_unavailable) checkScoring(data.new_business_shortlist,rules);
      if (name === 'search_projects' && request.daily_review &&
          (typeof data.daily_review_digest !== 'string' || !/^[a-f0-9]{64}$/.test(data.daily_review_digest) ||
           (request.daily_review_digest !== undefined && request.daily_review_digest !== data.daily_review_digest) ||
           (request.offset && !request.daily_review_digest))) stop();
      if (name === 'search_projects' &&
          (request.company_portfolio || request.import_check || request.team_fit || request.new_since || request.updated_since || request.seen_from || request.seen_to ||
            request.discovery_digest !== undefined)) {
        if (typeof data.discovery_digest !== 'string' || !/^[a-f0-9]{64}$/.test(data.discovery_digest) ||
            (request.discovery_digest !== undefined && request.discovery_digest !== data.discovery_digest) ||
            (request.offset && !request.discovery_digest)) stop();
      }
      return data;
    },
  };
  return session;
}
