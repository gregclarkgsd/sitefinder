import { programmeEstimate } from '../supabase/functions/_shared/programme.js';

export function recentActivity(meta = {}, now = Date.now()) {
  const first = Date.parse(meta.first_seen_at);
  const changed = Date.parse(meta.last_changed_at);
  const recent = time => time <= now && now - time <= 7 * 86_400_000;
  if (meta.discovered_after_baseline && recent(first)) return 'new';
  if (recent(changed) && changed > first + 1000) return 'updated';
  return '';
}

export function newestFirst(projects, history, now = Date.now()) {
  const dates = new Map(projects.map(({Id}) => {
    const date = Date.parse(history[Id]?.first_seen_at);
    return [Id, date <= now ? date : -Infinity];
  }));
  return [...projects].sort((a,b) => dates.get(b.Id) - dates.get(a.Id) || a.Id.localeCompare(b.Id));
}

export function currentEnrichment(projects, history, stored, now = new Date()) {
  return Object.fromEntries(projects.map(p => {
    const meta = history[p.Id];
    const schedule = meta ?? {site_start_date:p.SiteStartDate,site_end_date:p.SiteEndDate,site_closed:p.SiteClosed};
    return [p.Id, {...stored[p.Id], ...programmeEstimate(schedule, now)}];
  }));
}

export function hasCurrentAttioLink(link) {
  return Boolean(link?.attio_web_url && link.sync_status === 'synced');
}

export function needsProjectClassification(intelligence = {}) {
  return !intelligence.sector || !intelligence.work_type;
}
