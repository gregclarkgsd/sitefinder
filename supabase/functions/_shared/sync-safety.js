export function isExplicitlyEnabled(value) {
  return String(value || '').trim().toLowerCase() === 'true';
}

export function canonicalCcsSiteId(value) {
  const siteId = String(value || '').trim().replace(/^site/i, '');
  if (!/^\d+$/.test(siteId)) throw new Error('Invalid CCS project identifier');
  return siteId;
}

// Call once per catalogue, including inactive rows. Keep the original key
// because notes, outreach and CRM links reference it. Do not guess which
// history wins if both forms of the same identifier already exist.
export function ccsIdentityIndex(storedIds) {
  const keys = new Map();
  for (const id of storedIds) {
    if (typeof id !== 'string' || !/^(?:site)?\d+$/.test(id)) throw new Error('Invalid stored CCS identifier');
    const number = canonicalCcsSiteId(id);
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
