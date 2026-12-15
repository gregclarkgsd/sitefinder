// Deployment-managed, team-visible criteria only. No projects, saved results,
// CRM fields, credentials or per-user data. No default across workspaces.
import { z } from 'zod/v4';
import { discoveryPeriods, priorityRules } from './workspace-discovery.js';
import { validMorning } from './src/morning.js';
import { validFocus } from './src/teamFocus.js';

const uniqueRules = list => {
  const signatures = list.map(rule=>JSON.stringify(Object.keys(rule).sort().map(field=>[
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
