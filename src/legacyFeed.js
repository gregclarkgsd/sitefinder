// The legacy server has already checked both catalogues and normalised the
// schedule map keys to site + decimal ID. No source records leave this join.
export function compareSchedule(markers, schedules, target, markersReadAt, scheduleReadAt) {
  let matched=0, markersOnly=0, outsideTarget=0;
  for (const marker of markers) {
    const included=schedules.has(marker.Id);
    if (target(marker)) included ? matched++ : markersOnly++;
    else if (included) outsideTarget++;
  }
  const scheduleOnly=schedules.size-matched-outsideTarget;
  return {
    state:markersOnly || scheduleOnly || outsideTarget ? 'different' : 'aligned',
    matched,markersOnly,scheduleOnly,outsideTarget,markersReadAt,scheduleReadAt,
  };
}

// A stale cache, an older release or contradictory totals cannot support
// an alignment claim. Return only the recognised aggregate fields.
export function checkedSchedule(feed) {
  if (feed.stale!==false || !feed.scheduleComparison) return null;
  const {state,matched,markersOnly,scheduleOnly,outsideTarget,markersReadAt,scheduleReadAt}=feed.scheduleComparison;
  if (![matched,markersOnly,scheduleOnly,outsideTarget].every(n=>Number.isSafeInteger(n) && n>=0) ||
      matched+markersOnly!==feed.projects?.length || !feed.projects.length ||
      !(matched || scheduleOnly || outsideTarget) ||
      state!==(markersOnly || scheduleOnly || outsideTarget ? 'different' : 'aligned') ||
      ![markersReadAt,scheduleReadAt].every(n=>Number.isSafeInteger(n) && n>0 && n<=8640000000000000) ||
      new Date(markersReadAt).toISOString()!==feed.updatedAt) return null;
  return {state,matched,markersOnly,scheduleOnly,outsideTarget,markersReadAt,scheduleReadAt};
}

export function scheduleWarning(comparison) {
  if (!comparison) return 'Could not compare the feed with the active schedule.';
  if (comparison.state==='aligned') return '';
  const {matched,markersOnly,scheduleOnly,outsideTarget}=comparison;
  return 'Active schedule and project feed differ. '+matched+' matched, '+markersOnly+
    ' in the target feed only, '+scheduleOnly+' missing from the full feed, '+outsideTarget+
    ' outside the target area. Check the sources before assuming a site closed.';
}
