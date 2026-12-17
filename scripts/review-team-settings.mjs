#!/usr/bin/env node
// Private local review only. Supply synthetic or previously authorised
// files explicitly. Never read deployment settings or apply the result.
import { readFileSync, lstatSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { reviewTeamProposal } from '../workspace-views.js';

export function localText(file) {
  if (!lstatSync(file).isFile()) throw Error();
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file));
}

// JSON.parse accepts duplicate keys and silently keeps only the last.
// Check every object separately, including escaped spellings of keys.
export function settingsJSON(raw) {
  try {
    if (typeof raw!=='string') throw Error();
    const parsed=JSON.parse(raw);
    const objects=[];
    for (const [token] of raw.matchAll(/[{}]|"(?:[^"\\]|\\.)*"(?:\s*:)?/g)) {
      if (token==='{') objects.push(new Set());
      else if (token==='}') objects.pop();
      else if (token.endsWith(':')) {
        const key=JSON.parse(token.slice(0,-1));
        if (objects.at(-1).has(key)) throw Error();
        objects.at(-1).add(key);
      }
    }
    return parsed;
  } catch {throw Error('Check the JSON and use each settings field once.');}
}

export function previewTeamSettings(args, read = localText) {
  const [origin, workspace, current, proposal] = args;
  if (args.length !== 4 || !current || !proposal || proposal === '--empty')
    throw Error('Usage: node scripts/review-team-settings.mjs <database-origin> <workspace-uuid> <current.json|--empty> <proposal.json>');
  let raw, changes;
  try {
    raw = current === '--empty' ? undefined : read(current);
    if (current!=='--empty') settingsJSON(raw);
    changes = settingsJSON(read(proposal));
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
