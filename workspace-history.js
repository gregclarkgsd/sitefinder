import { readPages } from "./supabase/functions/_shared/read-pages.js";
import { contactIndex } from "./src/projectInbox.js";

// Only for the full tenant schema. Never load single-company history or
// return recipient lists, suppression addresses or message bodies to the UI.
export async function attachProjectHistory({ db, id }, projects) {
  async function rows(table, fields, key = "id") {
    const data = await readPages(
      (options) =>
        db
          .from(table)
          .select("tenant_id," + fields, options)
          .eq("tenant_id", id),
      key,
    );
    if (data.some((row) => row.tenant_id !== id))
      throw Error("Workspace mismatch");
    return data;
  }
  const index = (records) =>
    Object.fromEntries(records.map((r) => [r.project_id, r]));
  const history = index(
    await rows(
      "ccs_projects",
      "project_id,first_seen_at,discovered_after_baseline,marker_email",
      "project_id",
    ),
  );
  for (const project of projects) {
    const meta = history[project.Id];
    if (!meta) throw Error("Project history incomplete");
    project.FirstSeenAt = meta.first_seen_at;
    project.DiscoveredAfterBaseline = meta.discovered_after_baseline === true;
  }
  const [tracking, leads, communications, suppressions] = await Promise.all([
    rows("lead_tracking", "project_id,stage", "project_id"),
    rows(
      "outreach_leads",
      "id,project_id,status,recipient_email,sent_at,last_reply_at,gmail_message_id,gmail_thread_id",
    ),
    rows("outreach_communications", "id,project_id,channel,direction,status"),
    rows("outreach_suppressions", "id,email"),
  ]);
  const contacts = contactIndex({
    projects,
    history,
    tracking: index(tracking),
    leads,
    communications,
    suppressions,
    ready: true,
  });
  for (const project of projects) project.Contact = contacts.get(project.Id);
}
