import {workspaceSitePattern} from '../src/projectInbox.js';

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
  function stop() {
    stopped = true;
    throw Error('Cannot verify this workspace read. Discard the briefing and reconnect.');
  }
  async function receive(name, args) {
    if (stopped) stop();
    const briefing=name==='get_task_project_context' || name==='get_bd_brief' || name==='search_projects';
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
    if (briefing) {
      // Allow a single legacy read, never combine it with another snapshot.
      // Recheck after awaiting: concurrent replies may arrive in either order.
      const digest=data.task_context_digest;
      if ((digest !== undefined && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) ||
          (args.task_context_digest !== undefined && args.task_context_digest !== digest) ||
          (snapshot !== undefined && (!snapshot || snapshot !== digest))) stop();
      snapshot=digest ?? null;
    }
    return data;
  }
  const identity = await receive('get_workspace_context', {});
  const scope = {expected_workspace_id:workspaceId,
    ...(expectedRevision ? {expected_revision:expectedRevision} : {})};
  let taskOrder;
  const session = {
    identity,
    // Do not send CRM task data to discovery. Compare exact references locally
    // and keep task positions (including repeats) for the caller to join.
    async morningReview(references, options = {}) {
      if (!options || typeof options !== 'object' || Array.isArray(options) ||
          (options.expected_workspace_id !== undefined && options.expected_workspace_id !== workspaceId) ||
          (options.expected_revision !== undefined && options.expected_revision !== expectedRevision)) stop();
      const linked = references !== undefined;
      if (linked && !Array.isArray(references)) stop();
      const ids = linked ? Array.from(references, value =>
        typeof value === 'string' ? workspaceSitePattern.exec(value)?.[1] ?? null : null) : null;
      const order = JSON.stringify(ids);
      if ((options.shortlist_cursor && taskOrder === undefined) ||
          (taskOrder !== undefined && taskOrder !== order)) stop();
      taskOrder = order;
      const tasks = linked ? await session.taskCards(ids) : null;
      const {new_since, priorities, limit, shortlist_cursor, task_context_digest} = options;
      const brief = await session.read('get_bd_brief',{new_since,priorities,limit,shortlist_cursor,task_context_digest});
      const slots = new Map();
      let unresolved = 0;
      tasks?.cards.forEach((card,index) => {
        if (!card.matched) { unresolved++; return; }
        if (!slots.has(card.site_id)) slots.set(card.site_id,[]);
        slots.get(card.site_id).push(index);
      });
      const compare = list => {
        if (!list) return list;
        if (!Array.isArray(list.examples)) stop();
        const research = [], already_assigned = [];
        for (const row of list.examples) {
          if (typeof row?.site_id !== 'string' ||
              workspaceSitePattern.exec(row.site_id)?.[1] !== row.site_id) stop();
          const indices = slots.get(row.site_id);
          if (indices) already_assigned.push({site_id:row.site_id,task_indices:[...indices]});
          else research.push(row);
        }
        // Totals and continuation arguments belong to the unfiltered register.
        const {examples,total,...rest} = list;
        return {...rest,register_total:total,research,already_assigned};
      };
      return {
        tasks,
        task_coverage: !linked ? 'not_checked' : unresolved ? 'unresolved_links' : 'supplied_tasks_only',
        unresolved_tasks: linked ? unresolved : null,
        review: {...brief,new_without_contact:compare(brief.new_without_contact),
          new_business_shortlist:compare(brief.new_business_shortlist)},
      };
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
          if (row?.site_id !== id || typeof row.matched !== 'boolean') stop();
          if (!row.matched) {
            cards.set(id, {matched:false, site_id:id, reason:row.reason ?? 'No verified match'});
            continue;
          }
          const checks = data.call_preparation_by_site?.[id];
          const lookup = data.conversation_lookup_by_site?.[id];
          if (!checks || lookup?.reference !== 'CCS ' + id || lookup.thread_verified !== false ||
              !Object.hasOwn(data.other_jobs_by_site ?? {}, id)) stop();
          cards.set(id, {matched:true, site_id:id, project:row, checks,
            other_jobs:data.other_jobs_by_site[id], manual_reference:lookup.reference});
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
      const data = await receive(name, request);
      if (name === 'search_projects' &&
          (request.new_since || request.updated_since || request.seen_from || request.seen_to ||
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
