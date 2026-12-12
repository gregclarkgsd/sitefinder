// Calendar estimates, not evidence of progress or a confirmed trade start.
export function programmeEstimate(project, now = new Date()) {
  function date(value) {
    if (!value) return null;
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  const start = date(project.site_start_date);
  const end = date(project.site_end_date);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthsRemaining = end
    ? Math.round((end.getTime() - today.getTime()) / (30.4375 * 86_400_000))
    : null;

  let programmeStage = 'unknown';
  if (project.site_closed || (end && end < today)) programmeStage = 'closed';
  else if (start && end && end > start) {
    if (today <= start) programmeStage = 'early';
    else {
      const progress = (today.getTime() - start.getTime()) / (end.getTime() - start.getTime());
      programmeStage = progress < 0.33 ? 'early' : progress < 0.67 ? 'mid' : 'late';
    }
  }

  let gsdTiming = 'unknown';
  if (end) {
    if (end < today) gsdTiming = 'overdue';
    else if (monthsRemaining !== null && monthsRemaining <= 3) gsdTiming = 'completing_0_3m';
    else if (monthsRemaining !== null && monthsRemaining <= 9) gsdTiming = 'decorating_3_9m';
    else if (monthsRemaining !== null && monthsRemaining <= 18) gsdTiming = 'monitor_9_18m';
    else gsdTiming = 'early_over_18m';
  }
  return {programme_stage: programmeStage, gsd_timing: gsdTiming, months_remaining: monthsRemaining};
}
