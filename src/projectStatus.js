import { programmeEstimate } from '../supabase/functions/_shared/programme.js';
import { ccsIdentityIndex, ccsWindowStart, importCoversSite } from '../supabase/functions/_shared/sync-safety.js';

// The legacy register joins cached markers to a separately loaded nightly
// snapshot. Only advance the review cutoff for a complete, matching import.
export function importWarning(run, projects, history, now = Date.now()) {
  if (run?.status === 'failed') return 'Latest CCS import failed. Some new projects may be missing.';
  if (run?.status === 'running') return 'CCS import has not finished. Refresh after it completes.';
  const start = Date.parse(run?.started_at), end = Date.parse(run?.completed_at);
  if (run?.status !== 'completed' || !(start <= end && end <= now))
    return 'Latest CCS import could not be verified.';
  if (start < ccsWindowStart(now))
    return 'No completed CCS update since the latest 02:00 UTC schedule. Showing the previous list. Refresh before reviewing or contacting projects.';
  const failed=run.detail_errors > 0 ? `Site checks failed for ${run.detail_errors} of ${run.total_projects} projects. See Needs review.` : '';
  // The feed uses the schedule's stored key where available. A different
  // spelling in history must be reconciled, never joined automatically.
  let listed, active;
  try {
    listed=ccsIdentityIndex(projects.map(p=>p.Id));
    active=ccsIdentityIndex(Object.keys(history).filter(id=>history[id]?.is_active===true));
  } catch {
    return [failed,'Project references are invalid or repeated. Check both sources before marking reviewed.'].filter(Boolean).join(' ');
  }
  let matched=0, aliases=0;
  for (const [number,id] of listed) {
    if (active.get(number)===id) matched++;
    else if (active.has(number)) aliases++;
  }
  if (matched!==active.size || matched!==listed.size) {
    const common=matched+aliases;
    const counts=`${matched} matched, ${listed.size-common} feed only, ${active.size-common} import only`;
    return [failed,'Active import and feed differ.',counts+(aliases ? `, ${aliases} with different ID formats.` : '.'),
      'Check the references and capture times. Last review has not moved.'].filter(Boolean).join(' ');
  }
  if (failed) return failed;
  if (run.detail_errors !== 0 || run.detail_projects !== run.total_projects ||
      projects.length !== run.total_projects || projects.some(({Id}) => {
        const row = history[Id], seen = Date.parse(row?.last_seen_at);
        return !row?.is_active || row.checkSite || !importCoversSite(run,row,now) ||
          !(Date.parse(row.first_seen_at) <= seen);
      })) return 'The feed and imported records do not match yet. Last review has not moved.';
  return '';
}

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
