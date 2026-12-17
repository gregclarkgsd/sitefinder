import { z } from 'zod/v4';
import { needsImportCheck, validReviewPoint } from './src/projectInbox.js';
import { sourceProjectType } from './src/teamFocus.js';
import { actionDueBy, assignmentLabels, assignmentStatus, companySourceId, discoveryTime, discoveredAfter, inboxRange, londonDay, matchesContact, newDiscovery, siteDate, updatedAfter, updatedDuring, validPriorityScoring } from './src/projectInbox.js';

export const discoveryPeriods = ['review','yesterday','last_week','7','30','90'];
export const changePeriods = [...discoveryPeriods,'custom'];
export function validChangeWindow({updated_since,updated_from,updated_to}) {
  return updated_since === 'custom'
    ? !!(updated_from && updated_to && updated_from <= updated_to && updated_to <= londonDay(Date.now()))
    : updated_from === undefined && updated_to === undefined;
}
export const contactGroups = ['new_uncontacted','contacted','queued','review','other_job','do_not_contact','email_check'];
export const workspaceContacts = [...contactGroups,'unknown','no_contact_logged','bounce','project_tasks'];
const name = z.string().trim().min(1).max(200).optional();
export const companyIdFilter = z.string().max(64).regex(/^[1-9]\d*$/).optional();
// Source labels only. Reserve "unknown" for the missing-value filter.
export const projectTypeFilter = z.string().max(80).refine(value => value==='unknown' || sourceProjectType(value));

export const priorityRules = z.array(z.strictObject({
  main_contractor_id: companyIdFilter,
  client_id: companyIdFilter,
  project_type: projectTypeFilter.refine(value=>value!=="unknown").optional(),
  location: z.string().trim().min(1).max(200).optional(),
  main_contract_stage: z.enum(['tender','live']).optional(),
  trade: z.string().trim().min(1).max(120).optional(),
  points: z.number().int().min(1).max(1000).optional()
    .describe('Whole points per match. Supply for every distinct rule or omit for ordered priorities.'),
}).refine(({points,...criteria})=>Object.values(criteria).some(Boolean),'Choose at least one priority criterion.'))
  .min(1).max(50).refine(validPriorityScoring,'Score every rule or none. Scored criteria must be distinct.');

// Only an explicit marker can supply these facts. Never substitute a visit,
// an import timestamp, a guessed sector or a retained detail record.
export function sourceMarkerFacts(marker, projectId, receipt) {
  if (!marker || marker.held || (marker.Id != null && marker.Id !== projectId &&
      !(Number.isSafeInteger(marker.Id) && String(marker.Id) === projectId))) return {};
  const date = siteDate(marker.PublicationDate);
  const type = marker.ProjectType;
  const facts = {};
  if (date && date <= londonDay(receipt?.capturedAt ?? Date.now())) facts.PublicationDate = date;
  if (typeof type === 'string' && type !== 'unknown' && projectTypeFilter.safeParse(type).success)
    facts.ProjectType = type;
  return facts;
}

export const legacyDiscoveryQuery = z.object({
  new_since:z.enum(discoveryPeriods).optional(),
  updated_since:z.enum(changePeriods).optional(),
  updated_from:z.iso.date().optional(), updated_to:z.iso.date().optional(),
  seen_from:z.iso.date().optional(), seen_to:z.iso.date().optional(),
  contractor:name, location:name,
  main_contractor_id:companyIdFilter, client_id:companyIdFilter,
  exact_match:z.enum(['true','false']).optional().transform(v=>v==='true'),
  contact:z.enum(contactGroups).optional(),
  action_due_by:z.iso.date().optional(),
  daily_review:z.iso.date().optional(),
  related_activity:z.literal('true').optional(),
}).refine(q=>!q.seen_from || !q.seen_to || q.seen_from<=q.seen_to).refine(validChangeWindow);
export const assignmentFilter = z.enum(Object.keys(assignmentLabels));
export const importFilter = z.enum(['any','discovery','changes']);
export const discoveryQuery = legacyDiscoveryQuery.safeExtend({
  import_check:importFilter.optional(),
  contact:z.enum(workspaceContacts).optional(),
  project_type:projectTypeFilter.optional(), tracking_assignee:assignmentFilter.optional(),
});

export function discoveryIssue({tracking_assignee,new_since,updated_since,contact,action_due_by,related_activity,daily_review},receipt,coverage,today) {
  if (daily_review && daily_review !== today)
    return 'Daily review date changed. Refresh the briefing before continuing.';
  // Allow the diagnostic list itself, never use gaps to infer clean history.
  if ((tracking_assignee || (contact && contact!=='unknown') || action_due_by || related_activity || daily_review) && coverage.missingHistory)
    return 'Contact history unavailable. Refresh before filtering.';
  if (updated_since && new_since) return 'Choose new or updated projects, not both.';
  if (updated_since && updated_since !== 'review') {
    if (coverage.missingChanges || coverage.missingDiscovery)
      return 'Change or discovery dates are incomplete. Cannot confirm updates in this period.';
    return;
  }
  if (new_since !== 'review' && !updated_since) return;
  if (updated_since && coverage.missingChanges)
    return 'Change dates are incomplete. Cannot confirm updates since review.';
  if (!validReviewPoint(receipt?.reviewedThrough,today))
    return 'No personal review available in this workspace. Choose a date range.';
  if (coverage.missingDiscovery)
    return 'Discovery dates are incomplete. Cannot confirm what arrived since review.';
}

export function discoveryFilter({import_check,tracking_assignee,new_since,updated_since,updated_from,updated_to,seen_from,seen_to,contractor,location,project_type,main_contractor_id,client_id,exact_match,contact,action_due_by,related_activity}, receipt, today, related) {
  const [from,to] = inboxRange({period:new_since},today);
  const [start,end] = inboxRange({period:updated_since,since:updated_from,until:updated_to},today);
  const match = (value,filter) => !filter || (exact_match
    ? String(value ?? '').trim()===filter
    : String(value ?? '').toLowerCase().includes(filter.toLowerCase()));
  return project => {
    if (import_check && !needsImportCheck(project,import_check)) return false;
    if (tracking_assignee && assignmentStatus(project)!==tracking_assignee) return false;
    if (project_type && (project.ProjectType ?? 'unknown') !== project_type) return false;
    if (main_contractor_id && companySourceId(project.MainContractorId) !== main_contractor_id) return false;
    if (client_id && companySourceId(project.ClientId) !== client_id) return false;
    if (!match(project.MainContractor,contractor) || !match(project.LaId,location)) return false;
    if (contact && !matchesContact(project,contact)) return false;
    if (action_due_by && !actionDueBy(project,action_due_by)) return false;
    if (related_activity && !related.has(project.Id)) return false;
    if (new_since==='review' && !discoveredAfter(project,receipt?.reviewedThrough)) return false;
    if (updated_since && !(updated_since === 'review' ? updatedAfter(project,receipt?.reviewedThrough)
      : updatedDuring(project,start,end))) return false;
    if (from && !newDiscovery(project)) return false;
    if (!from && !seen_from && !seen_to) return true;
    const day = londonDay(discoveryTime(project));
    return Boolean(day && (!from || (day>=from && day<=to)) &&
      (!seen_from || day>=seen_from) && (!seen_to || day<=seen_to));
  };
}

export { newestFirst, latestChangeFirst } from './src/projectInbox.js';
