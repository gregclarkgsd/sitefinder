import { readPages } from "./supabase/functions/_shared/read-pages.js";
import { contactIndex, followUpForReview, pairedSend, recordedAt, siteCheckNeeded } from "./src/projectInbox.js";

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
export async function attachProjectHistory({ db, id, userId }, projects, { syntheticOverlay = false } = {}) {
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
  try {
    sites = await rows("ccs_projects", fields + ",last_changed_at", "project_id");
  } catch (error) {
    if (error?.code !== "42703") throw error;
    sites = await rows("ccs_projects", fields, "project_id");
  }
  const history = index(sites);
  for (const project of projects) {
    const meta = history[project.Id];
    if (!meta) throw Error("Project history incomplete");
    project.FirstSeenAt = meta.first_seen_at;
    project.LastChangedAt = meta.last_changed_at;
    project.DiscoveredAfterBaseline = typeof meta.discovered_after_baseline === 'boolean'
      ? meta.discovered_after_baseline : undefined;
  }
  const [tracking, leads, communications, suppressions] = await Promise.all([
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
  ]);
  if (leads.length) {
    // Only read the presence of provider evidence, never its contents.
    // The original synthetic staging overlay lacks these columns and table.
    const byId = new Map(leads.map(lead => [lead.id, lead]));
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
  const activity = projectActivity({ tracking:Object.values(stages), leads, communications }, now);
  const disputed = disputedReferences(sites, tracking, leads, communications);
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
    };
  }
}

// Only return timestamps and fixed labels. Never put subjects, addresses,
// internal action text, provider keys or thread identifiers in the feed.
export function projectActivity({ tracking, leads, communications }, now = Date.now()) {
  const records = new Map();
  const replied = new Set();
  const record = (id) => {
    if (!records.has(id)) records.set(id, {});
    return records.get(id);
  };
  function event(id, at, label) {
    if (!recordedAt(at, now)) return;
    const time = Date.parse(at);
    const r = record(id);
    if (!r.last || time > Date.parse(r.last.at)) r.last = { at, label };
  }
  function due(id, at, label) {
    if (!Number.isFinite(Date.parse(at))) return;
    const r = record(id);
    if (!r.next || Date.parse(at) < Date.parse(r.next.at))
      r.next = { at, label };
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
      replied.add(c.outreach_lead_id || c.project_id);
      event(c.project_id, c.occurred_at, "Reply received");
    }
  }
  for (const lead of leads) {
    if (pairedSend(lead, now)) event(lead.project_id, lead.sent_at, "Email sent");
    event(lead.project_id, lead.last_reply_at, "Reply received");
  }
  for (const row of tracking)
    due(row.project_id, row.next_action_at, "Team action");
  for (const lead of leads) {
    if (
      followUpForReview(lead, now) &&
      !replied.has(lead.id) &&
      !replied.has(lead.project_id)
    ) {
      due(lead.project_id, lead.next_follow_up_at, "Review follow-up");
    }
  }
  return records;
}
