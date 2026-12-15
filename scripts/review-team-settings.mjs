#!/usr/bin/env node
// Private local review only. Supply synthetic or previously authorised
// files explicitly. Never read deployment settings or apply the result.
import { readFileSync, lstatSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { reviewTeamProposal } from '../workspace-views.js';

function localText(file) {
  if (!lstatSync(file).isFile()) throw Error();
  return readFileSync(file,'utf8');
}

export function previewTeamSettings(args, read = localText) {
  const [origin, workspace, current, proposal] = args;
  if (args.length !== 4 || !current || !proposal || proposal === '--empty')
    throw Error('Usage: node scripts/review-team-settings.mjs <database-origin> <workspace-uuid> <current.json|--empty> <proposal.json>');
  let raw, changes;
  try {
    raw = current === '--empty' ? undefined : read(current);
    changes = JSON.parse(read(proposal));
  } catch {
    throw Error('Check the local settings and proposal files.');
  }
  return reviewTeamProposal(raw,origin,workspace,changes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(previewTeamSettings(process.argv.slice(2)),null,2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
