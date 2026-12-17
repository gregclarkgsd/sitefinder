#!/usr/bin/env node
// Local operator only. Never reads process settings or updates a running service.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {lstatSync,mkdirSync,readdirSync,writeFileSync} from 'node:fs';
import {loadWorkspaceViews,reviewTeamProposal} from '../workspace-views.js';
import {localText,settingsJSON} from './review-team-settings.mjs';

function requireCheck(ok) {
  if (!ok) throw Error('Cannot verify the team settings package.');
}

export function planSettings(origin,workspace,before,proposal) {
  const prior=before===undefined?{origin,workspaces:[]}:settingsJSON(before);
  const edited=reviewTeamProposal(before,origin,workspace,settingsJSON(proposal));
  const entries=[...prior.workspaces];
  const index=entries.findIndex(row=>row.workspace_id===workspace);
  if (edited===null) {
    requireCheck(index!==-1);
    entries.splice(index,1);
  } else if (index===-1) entries.push(edited);
  else entries[index]=edited;
  // No configured workspaces means an absent environment setting.
  const after=entries.length ? JSON.stringify({origin,workspaces:entries}) : undefined;
  const next=loadWorkspaceViews(after,origin);
  const original=loadWorkspaceViews(before,origin);
  requireCheck(isDeepStrictEqual(next(workspace) ?? null,edited));
  for (const {workspace_id:id} of prior.workspaces)
    if (id!==workspace) requireCheck(isDeepStrictEqual(next(id),original(id)));
  const pin=createHash('sha256').update(JSON.stringify([
    'team-settings-v1',origin,workspace,before,proposal,after,
  ])).digest('hex');
  return {before,after,pin};
}

function run(args) {
  const [mode,origin,workspace,current,proposal,directory,pin]=args;
  const create=mode==='prepare';
  requireCheck(args.length===(create?6:7) &&
    (create || ['verify-forward','verify-rollback'].includes(mode)));
  const active=current==='--empty'?undefined:localText(current);
  const change=localText(proposal);
  if (create) {
    const plan=planSettings(origin,workspace,active,change);
    // A new directory only. If a write fails no pin is issued. Preserve
    // the partial output for the operator rather than removing files.
    mkdirSync(directory,{mode:0o700});
    for(const side of ['before','after']) {
      const file=side+(plan[side]===undefined?'.unset':'.json');
      writeFileSync(join(directory,file),plan[side] ?? '',{flag:'wx',mode:0o600});
    }
    return plan.pin;
  }
  const dir=lstatSync(directory);
  requireCheck(dir.isDirectory() && !(dir.mode & 0o077));
  const files=readdirSync(directory);
  requireCheck(files.length===2);
  function load(side) {
    const unset=files.includes(side+'.unset');
    const file=join(directory,side+(unset?'.unset':'.json'));
    requireCheck(!(lstatSync(file).mode & 0o077));
    const raw=localText(file);
    if (!unset) return raw;
    requireCheck(raw==='');
    return undefined;
  }
  const plan=planSettings(origin,workspace,load('before'),change);
  requireCheck(plan.pin===pin && plan.after===load('after') &&
    active===(mode==='verify-forward'?plan.before:plan.after));
  return 'Verified local comparison only. No settings applied.';
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {console.log(run(process.argv.slice(2)));}
  catch {
    console.error('Check the command, original proposal, selected team, current configuration and private package. Nothing applied.');
    process.exitCode=1;
  }
}
