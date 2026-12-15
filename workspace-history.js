import { readPages } from "./supabase/functions/_shared/read-pages.js";
import { compareStamp, contactIndex, contractorChangeAt, followUpForReview, pairedSend, recordedAt, siteCheckNeeded, siteDate, sourceChange } from "./src/projectInbox.js";

// This comparison can only veto a match. Keep exact IDs for every lookup.
// A previous site can be inactive, or the only evidence may be a child row.
function disputedReferences(...tables) {
  const first = new Map(), disputed = new Set();
  for (const rows of tables) for (const {project_id: raw} of rows) {
    if (typeof raw !== 'string') continue;
    const digits = /^(?:site)?([0-9]+)$/i.exec(raw.trim())?.[1];
    if (!digits) continue;
    const key = digits.replace(/^0+(?=\d)/, '');
    if (!first.has(key)) first.set(key,raw);
    else if (first.get(key) !== raw) {
      disputed.add(first.get(key));
      disputed.add(raw);
    }
  }
  return disputed;
}

// A tracking row cannot identify the CRM conversation owner. An additional
// mailbox needs separate identity checks, even alongside a directory ID.
const account = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function assignment(row,userId,now) {
  if (row?.assigned_email != null) return {status:'verify'};
  if (row?.assigned_to == null) return undefined;
  if (typeof row.assigned_to !== 'string' || !account.test(row.assigned_to) ||
      typeof userId !== 'string' || !account.test(userId) || !recordedAt(row.updated_at,now))
    return {status:'verify'};
  return {status:row.assigned_to.toLowerCase()===userId.toLowerCase() ? 'mine' : 'other',
    trackingUpdatedAt:row.updated_at};
}

// Only for the full tenant schema. Never load single-company history or
// return recipient lists, suppression addresses or message bodies to the UI.
export async function attachProjectHistory({ db, id, userId }, projects,
  { syntheticOverlay = false, changeEvidence = !syntheticOverlay } = {}) {
  async function rows(table, fields, key = "id", predicate) {
    const data = await readPages((options) => {
      const query = db.from(table).select("tenant_id," + fields, options).eq("tenant_id", id);
      return predicate ? query.or(predicate) : query;
    }, key);
    if (data.some((row) => row.tenant_id !== id))
      throw Error("Workspace mismatch");
    return data;
  }
  const index = (records) =>
    Object.fromEntries(records.map((r) => [r.project_id, r]));
  const fields = "project_id,first_seen_at,discovered_after_baseline,marker_email,outreach_disposition,site_closed";
  // Some staging overlays predate the change timestamp. Keep the existing
  // contact checks on those schemas, but never substitute last_seen_at.
  let sites;
  const versions=changeEvidence ? [",last_changed_at,last_change_evidence,last_contractor_change_at",
    ",last_changed_at,last_change_evidence",",last_changed_at",""] : [",last_changed_at",""];
  for(const extra of versions){
    try {
      sites=await rows("ccs_projects",fields+extra,"project_id");
      break;
    } catch(error) {
      if (!extra || error?.code !== "42703") throw error;
    }
  }
  const history = index(sites);
  for (const project of projects) {
    const meta = history[project.Id];
    if (!meta) throw Error("Project history incomplete");
    project.FirstSeenAt = meta.first_seen_at;
    project.LastChangedAt = meta.last_changed_at;
    project.DiscoveredAfterBaseline = typeof meta.discovered_after_baseline === 'boolean'
      ? meta.discovered_after_baseline : undefined;
    delete project.LastChangeEvidence;
    const evidence=sourceChange(project,meta.last_change_evidence);
    if(evidence) project.LastChangeEvidence=evidence;
    delete project.LastContractorChangeAt;
    const changed=contractorChangeAt(project,meta.last_contractor_change_at);
    if(changed) project.LastContractorChangeAt=changed;
  }
  const [tracking, leads, communications, suppressions, tasks] = await Promise.all([
    rows("lead_tracking", "project_id,stage,next_action_at,assigned_to,assigned_email,updated_at", "project_id")
      .catch(error => {
        // The original synthetic overlay lacks the account and update columns.
        if (!syntheticOverlay || error?.code !== "42703") throw error;
        return rows("lead_tracking", "project_id,stage,next_action_at", "project_id");
      }),
    rows(
      "outreach_leads",
      "id,project_id,status,recipient_email,sent_at,last_reply_at,gmail_message_id,gmail_thread_id,last_bounce_at,last_unsubscribe_at,next_follow_up_at,follow_up_enabled,follow_up_step",
    ),
    rows(
      "outreach_communications",
      "id,project_id,channel,direction,status,occurred_at,sender_email,recipient_email,outreach_lead_id",
    ),
    rows("outreach_suppressions", "id,email"),
    // The original synthetic overlay has no task table. On the full schema
    // a denied or incomplete read must stop the register.
    syntheticOverlay ? [] : rows("project_tasks","id,project_id,completed,completed_at,created_at,updated_at,due_date"),
  ]);
  const byId = new Map(leads.map(lead => [lead.id,lead]));
  if (leads.length) {
    // Only read the presence of provider evidence, never its contents.
    // The original synthetic staging overlay lacks these columns and table.
    async function flags(predicate) {
      try {
        return await rows("outreach_leads", "id", "id", predicate);
      } catch (error) {
        if (syntheticOverlay && error?.code === "42703") return [];
        throw error;
      }
    }
    const [claims, replies, outcomes] = await Promise.all([
      flags("send_claimed_at.not.is.null,send_error.not.is.null"),
      flags("reply_message_id.not.is.null,reply_outcome.not.is.null"),
      rows("outreach_reply_outcomes", "id,project_id,outreach_lead_id").catch(error => {
        if (syntheticOverlay && ["PGRST205", "42P01"].includes(error?.code)) return [];
        throw error;
      }),
    ]);
    for (const row of claims) {
      if (!byId.has(row.id)) throw Error("Dispatch history changed");
      byId.get(row.id).dispatchReview = true;
    }
    for (const row of replies) {
      if (!byId.has(row.id)) throw Error("Reply history changed");
      byId.get(row.id).replyEvidence = true;
    }
    for (const row of outcomes) {
      const lead = byId.get(row.outreach_lead_id);
      if (!lead || lead.project_id !== row.project_id) throw Error("Reply history changed");
      lead.replyEvidence = true;
    }
  }
  const now = Date.now();
  const stages = index(tracking.map(row => ({
    project_id:row.project_id, stage:row.stage, next_action_at:row.next_action_at,
    assignment:assignment(row,userId,now),
  })));
  const contacts = contactIndex({
    projects,
    history,
    tracking: stages,
    leads,
    communications,
    suppressions,
    ready: true,
  }, now);
  const activity = projectActivity({ tracking:Object.values(stages), leads, communications }, now, byId);
  const disputed = disputedReferences(sites, tracking, leads, communications, tasks);
  // Share the earliest open calendar day for internal review only. A project
  // task does not establish the buyer, conversation owner or callback.
  const taskChecks = new Map(), taskDays = new Map();
  for (const task of tasks) {
    const {project_id:key,completed,completed_at:end,created_at:start,updated_at:edit} = task;
    // Match the recovery gate before trusting a completion or scheduling a
    // review. The due date itself may legitimately be in the future.
    const ordered=recordedAt(start,now) && recordedAt(edit,now) && compareStamp(start,edit)<=0;
    if (ordered && completed === true && recordedAt(end,now) &&
        compareStamp(start,end)<=0 && compareStamp(end,edit)<=0) continue;
    if (ordered && completed === false && end === null) {
      taskChecks.set(key,'open');
      const day=siteDate(task.due_date);
      if (day && (!taskDays.has(key) || day<taskDays.get(key))) taskDays.set(key,day);
    } else if (!taskChecks.has(key)) taskChecks.set(key,'verify');
  }
  // A communication pointing to a lead on a different job cannot establish
  // which job owns the conversation. Pause both until the link is corrected.
  for (const row of communications) {
    const linked=byId.get(row.outreach_lead_id);
    if (linked && linked.project_id!==row.project_id) {
      disputed.add(row.project_id);
      disputed.add(linked.project_id);
    }
  }
  for (const project of projects) {
    let status = contacts.get(project.Id);
    if (disputed.has(project.Id)) {
      status = {
        group: 'review', referenceConflict: true,
        label: status.label === 'Do not contact' ? status.label : 'Check project reference',
        contacted: status.group === 'contacted' || Boolean(status.contacted),
        ...(status.group === 'queued' || status.queued ? {queued:true} : {}),
      };
    }
    if (
      status.group !== "review" &&
      (history[project.Id].site_closed !== false || siteCheckNeeded(project))
    ) {
      status = {
        group: "review",
        label: "Check site status",
        ...(status.group === "queued" || status.queued ? {queued:true} : {}),
        contacted: status.group === "contacted" || Boolean(status.contacted),
      };
    }
    const record = activity.get(project.Id);
    const stage = stages[project.Id];
    // A package can predate a pipeline update. Keep that quote visible
    // without converting an unrelated sales task into a quote deadline.
    const quoting = stage?.stage === "quoting";
    const packageReview = project.Package?.quote_status && !["won", "lost"].includes(stage?.stage);
    const reviewAt = quoting ? stage.next_action_at : null;
    const assigned = !disputed.has(project.Id) && stage?.assignment;
    project.Contact = {
      ...status,
      ...(!disputed.has(project.Id) && taskChecks.has(project.Id) && {projectTasks:taskChecks.get(project.Id)}),
      ...(!disputed.has(project.Id) && taskDays.has(project.Id) && {projectTaskDay:taskDays.get(project.Id)}),
      ...(assigned ? {assignment:assigned} : {}),
      ...(quoting || packageReview
        ? {
            quoteReview: {
              ...(!quoting ? { source: "package" } : {}),
              at: Number.isFinite(Date.parse(reviewAt)) ? reviewAt : null,
            },
          }
        : {}),
      last: record?.last,
      next: status.group === "review" ? undefined : record?.next,
      ...(status.group !== "review" && record?.additionalAction ? {additionalAction:record.additionalAction} : {}),
    };
  }
}

// Only return timestamps and fixed labels. Never put subjects, addresses,
// internal action text, provider keys or thread identifiers in the feed.
export function projectActivity({ tracking, leads, communications }, now = Date.now(),
    byLead = new Map(leads.map(lead=>[lead.id,lead]))) {
  const records = new Map();
  // An address can veto a second chase on this job. Never export it,
  // transfer a reply to a different bidder or infer an award from it.
  const replied = new Set(), unlinked = new Set(), byRecipient = new Map();
  const address = value => typeof value==='string' ? value.trim().toLowerCase() : '';
  function noteReply(id,value,at) {
    const key=address(value);
    if (!key || !recordedAt(at,now)) return;
    if (!byRecipient.has(id)) byRecipient.set(id,new Map());
    const recipients=byRecipient.get(id);
    if (!recipients.has(key) || compareStamp(at,recipients.get(key))>0) recipients.set(key,at);
  }
  const record = (id) => {
    if (!records.has(id)) records.set(id, {});
    return records.get(id);
  };
  function event(id, at, label) {
    if (!recordedAt(at, now)) return;
    const r = record(id);
    const order=r.last && compareStamp(at,r.last.at);
    if (!r.last || order>0 || (order===0 && label==='Reply received')) r.last = { at, label };
  }
  for (const c of communications) {
    if (c.channel === "phone" && c.status === "logged")
      event(c.project_id, c.occurred_at, "Call logged");
    if (c.channel !== "email") continue;
    if (c.direction === "outbound" && ["sent", "delivered"].includes(c.status))
      event(c.project_id, c.occurred_at, "Email sent");
    if (
      c.direction === "inbound" &&
      ["received", "replied"].includes(c.status)
    ) {
      const linked=byLead.get(c.outreach_lead_id);
      if (!c.outreach_lead_id || !linked || linked.project_id!==c.project_id)
        unlinked.add(c.project_id);
      if (c.outreach_lead_id) replied.add(c.outreach_lead_id);
      if (linked?.project_id===c.project_id) noteReply(c.project_id,linked.recipient_email,c.occurred_at);
      noteReply(c.project_id,c.sender_email,c.occurred_at);
      event(c.project_id, c.occurred_at, "Reply received");
    }
  }
  for (const lead of leads) {
    if (pairedSend(lead, now)) event(lead.project_id, lead.sent_at, "Email sent");
    event(lead.project_id, lead.last_reply_at, "Reply received");
    noteReply(lead.project_id,lead.recipient_email,lead.last_reply_at);
  }
  // A team deadline and the earliest applicable email review can coexist.
  // Keep the two dates distinct even when they fall on the same day.
  for (const row of tracking) {
    if (Number.isFinite(Date.parse(row.next_action_at)))
      record(row.project_id).next = {at:row.next_action_at,label:"Team action"};
  }
  const followUps=new Map();
  for (const lead of leads) {
    const reply=byRecipient.get(lead.project_id)?.get(address(lead.recipient_email));
    if (
      followUpForReview(lead, now) &&
      !replied.has(lead.id) &&
      !unlinked.has(lead.project_id) &&
      (!reply || compareStamp(reply,lead.sent_at)<0)
    ) {
      const previous=followUps.get(lead.project_id);
      if (!previous || compareStamp(lead.next_follow_up_at,previous)<0)
        followUps.set(lead.project_id,lead.next_follow_up_at);
    }
  }
  for (const [id,at] of followUps) {
    const r=record(id), followUp={at,label:"Review follow-up"};
    if (!r.next) r.next=followUp;
    else if (compareStamp(at,r.next.at)<0) {
      r.additionalAction=r.next;
      r.next=followUp;
    } else r.additionalAction=followUp;
  }
  return records;
}
