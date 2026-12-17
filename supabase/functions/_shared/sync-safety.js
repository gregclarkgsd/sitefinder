export function isExplicitlyEnabled(value) {
  return String(value || '').trim().toLowerCase() === 'true';
}

// Match the workspace's decimal key without rounding large string IDs.
// Provider prefixes may differ in case; never strip padding or whitespace.
function siteNumber(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return;
  return /^(?:site)?([1-9]\d{0,63})$/i.exec(String(value))?.[1];
}

export function canonicalCcsSiteId(value) {
  const number = siteNumber(value);
  if (!number) throw new Error('Invalid CCS project identifier');
  return number;
}

// Call once per catalogue, including inactive rows. Keep the original key
// because notes, outreach and CRM links reference it. Do not guess which
// history wins if both forms of the same identifier already exist.
export function ccsIdentityIndex(storedIds) {
  const keys = new Map();
  for (const id of storedIds) {
    const number = siteNumber(id);
    if (!number || (id !== number && id !== 'site' + number)) throw new Error('Invalid stored CCS identifier');
    if (keys.has(number)) throw new Error('Ambiguous CCS history');
    keys.set(number, id);
  }
  return keys;
}

export function alignCcsMarkers(markers, keys) {
  const seen = new Set();
  return markers.map(marker => {
    if (typeof marker?.Id !== 'string') throw new Error('Invalid CCS marker');
    const number = canonicalCcsSiteId(marker.Id);
    if (seen.has(number)) throw new Error('Duplicate CCS marker');
    seen.add(number);
    const Id = keys.get(number) ?? 'site' + number;
    return Id === marker.Id ? marker : {...marker, Id};
  });
}

// A 200 can still be an error envelope or another site's record. Do not
// include source content (including contacts) in the stored error.
export function validSiteDetail(detail, projectId) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail) ||
      typeof detail.SiteClosed !== 'boolean' || detail.error || detail.Error) return false;
  const expected = siteNumber(projectId);
  const ids = ['Id','SiteId','SiteID'].filter(key => Object.hasOwn(detail,key));
  return Boolean(expected) && ids.length > 0 && ids.every(key => siteNumber(detail[key]) === expected);
}

// Legacy imports stamp last_seen_at and detail_last_checked_at together
// on success. A retained snapshot is evidence, not a new site check.
export function checkedInLatestObservation(project) {
  const observed = Date.parse(project?.last_seen_at);
  const now = Date.now();
  return project?.detail_error === null &&
    observed <= now && now - observed <= 36 * 60 * 60 * 1000 &&
    Date.parse(project.detail_last_checked_at) === observed;
}

export function canContactSite(project) {
  return checkedInLatestObservation(project) && project.is_active === true &&
    project.site_closed === false && project.outreach_disposition === 'open';
}

// Only for the legacy nightly-ccs-project-sync schedule (see OPERATIONAL-CRON-JOBS).
// At 02:00 UTC yesterday's run expires even if cron never inserts a new row.
// Workspace imports have their own receipts and no fixed schedule.
export function ccsWindowStart(now = Date.now()) {
  const day = 86_400_000, offset = 2 * 3_600_000;
  return Math.floor((now - offset) / day) * day + offset;
}

// Even a recent site check may belong to an earlier import if a later
// attempt stopped before writing projects. Don't hand it to a provider.
export function importCoversSite(run, project, now = Date.now()) {
  if (run?.status !== 'completed') return false;
  const seen = Date.parse(project?.last_seen_at), end = Date.parse(run.completed_at);
  const start = Date.parse(run.started_at);
  return ccsWindowStart(now) <= start && start <= seen && seen <= end && end <= now;
}

export async function latestImportCovers(db, projects) {
  if (!projects.length || !projects.every(checkedInLatestObservation)) return false;
  const {data, error} = await db.from('ccs_sync_runs')
    .select('status,started_at,completed_at')
    .order('id',{ascending:false}).limit(1).maybeSingle();
  return !error && projects.every(project => importCoversSite(data, project));
}

export function assertSafeCcsFeedSnapshot(markerFeed, targetProjectCount, activeProjectCount) {
  if (!Array.isArray(markerFeed)) {
    throw new Error('CCS marker feed did not return an array');
  }
  if (!Number.isInteger(targetProjectCount) || targetProjectCount < 1) {
    throw new Error('CCS marker feed returned no target projects; refusing to deactivate existing data');
  }

  const activeCount = Math.max(0, Number(activeProjectCount) || 0);
  if (activeCount < 20) return;
  const minimumExpected = Math.max(10, Math.ceil(activeCount * 0.5));
  if (targetProjectCount < minimumExpected) {
    throw new Error(
      `CCS marker feed dropped from ${activeCount} active projects to ${targetProjectCount}; `
      + `minimum safe count is ${minimumExpected}`,
    );
  }
}
