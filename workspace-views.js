// Deployment-managed, team-visible criteria only. No projects, saved results,
// CRM fields, credentials or per-user data. No default across workspaces.
import { createHash } from 'node:crypto';
import { z } from 'zod/v4';
import { discoveryPeriods, priorityRules } from './workspace-discovery.js';
import { validMorning } from './src/morning.js';
import { validFocus, canonical } from './src/teamFocus.js';

const uniqueRules = list => {
  // Named presets also require unique criteria in the legacy ordered mode.
  const signatures = list.map(rule=>JSON.stringify(Object.keys(rule)
    .filter(field=>field!=='points' && rule[field]!==undefined).sort().map(field=>[
      field, field==='project_type' ? rule[field] : rule[field].toLowerCase(),
    ])));
  return new Set(signatures).size===list.length;
};
const views = z.array(z.strictObject({
  name:z.string().trim().max(60).regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'()/–-]*$/u),
  new_since:z.enum(discoveryPeriods),
  priorities:priorityRules.refine(list=>list.length<=10 && uniqueRules(list)),
})).min(1).max(8).refine(rows=>new Set(rows.map(row=>row.name.toLowerCase())).size===rows.length);
const selection = z.strictObject({
  workspace_id:z.uuid(),
  views:z.union([views,z.tuple([])]),
  morning:z.custom(validMorning).optional(),
  focus:z.custom(validFocus).optional(),
}).refine(entry=>entry.views.length>0 || entry.morning!==undefined || entry.focus!==undefined);
const configuration = z.strictObject({
  origin:z.string(), workspaces:z.array(selection).min(1),
});

export function loadWorkspaceViews(raw, origin) {
  const teams = new Map();
  if (raw !== undefined) {
    try {
      const profile=configuration.parse(JSON.parse(raw));
      if (!origin || profile.origin!==origin || new URL(origin).origin!==origin) throw Error();
      for (const entry of profile.workspaces) {
        const id=entry.workspace_id;
        if (id!==id.toLowerCase() || teams.has(id)) throw Error();
        teams.set(id,entry);
      }
    } catch {
      throw Error('Check workspace shortlist configuration and database origin.');
    }
  }
  return id=>teams.get(id);
}

export function checkedViews(profile, workspace) {
  if (profile===undefined) return undefined;
  const parsed=selection.safeParse(profile);
  if (!parsed.success || parsed.data.workspace_id!==workspace)
    throw Error('Cannot verify shortlist workspace. Refresh before continuing.');
  return parsed.data.views;
}

// A change detector only. The operator verifies membership and authority
// separately and supplies the trusted database and workspace selection.
export function settingsVersion(origin, workspaceId, currentEntry) {
  try {
    const url = new URL(origin);
    if (!['http:','https:'].includes(url.protocol) || url.origin !== origin ||
        !z.uuid().safeParse(workspaceId).success || workspaceId !== workspaceId.toLowerCase()) throw Error();
    const current = currentEntry === undefined ? null : selection.parse(currentEntry);
    if (current && current.workspace_id !== workspaceId) throw Error();
    const tuple = JSON.stringify([origin,workspaceId,canonical(current)]);
    return createHash('sha256').update(tuple).digest('hex');
  } catch {
    throw Error('Cannot verify the database, workspace or current team settings.');
  }
}

const proposalSchema = z.strictObject({
  workspace_id:z.uuid(),
  base_version:z.string().regex(/^[a-f0-9]{64}$/),
  morning:z.custom(validMorning).nullable(),
  focus:z.custom(validFocus).nullable(),
});

// Propose a replacement for just the selected entry. Both edited fields
// must be explicit. Null clears one setting, never the existing named views.
export function reviewTeamProposal(raw, origin, workspaceId, proposal) {
  let current, proposed, next;
  try {
    if (raw !== undefined && typeof raw !== 'string') throw Error();
    current = loadWorkspaceViews(raw,origin)(workspaceId);
    proposed = proposalSchema.parse(structuredClone(proposal));
    if (proposed.workspace_id !== workspaceId) throw Error();
    const views = current?.views ?? [];
    if (views.length || proposed.morning || proposed.focus) {
      next = selection.parse({
        workspace_id:workspaceId, views,
        ...(proposed.morning && {morning:proposed.morning}),
        ...(proposed.focus && {focus:proposed.focus}),
      });
    }
  } catch {
    throw Error('Cannot verify this team settings proposal. Check the selection and criteria.');
  }
  const version = settingsVersion(origin,workspaceId,current);
  if (version !== proposed.base_version)
    throw Error('Team settings changed or the selection differs. Refresh before reviewing.');
  if (version === settingsVersion(origin,workspaceId,next))
    throw Error('This proposal makes no change to the selected team settings.');
  return next ?? null;
}
