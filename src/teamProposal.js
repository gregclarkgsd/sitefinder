// Read-only client. A proposal never applies anything, confers no rights,
// and carries no project values, personal shortlist, operator keys or notes.
import {loadProjectFeed} from './projectSession.js';
import {canonical,focusFor,focusIssues} from './teamFocus.js';
import {validMorning} from './morning.js';
import {londonDay} from './projectInbox.js';

export const sameSettings=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));

export function teamIssues(draft) {
  if (!draft || Object.keys(draft).length!==2 || !Object.hasOwn(draft,'focus') ||
      !Object.hasOwn(draft,'morning')) return ['Check the proposed fields.'];
  return [
    ...(draft.morning===null || validMorning(draft.morning) ? [] : ['Choose a morning order and task source.']),
    ...(draft.focus===null ? [] : focusIssues(draft.focus)),
  ];
}

export function fitImpact(eligible,current,proposed) {
  if (!eligible) return null;
  const counts=()=>({match:0,check:0,outside:0});
  const before=current ? counts() : null, after=proposed ? counts() : null;
  const changes=[];
  for (const project of eligible) {
    const from=current ? focusFor(project,current).fit : null;
    const to=proposed ? focusFor(project,proposed).fit : null;
    if (before) before[from]++;
    if (after) after[to]++;
    if (from!==to) changes.push({project,from,to});
  }
  return {before,after,changes};
}

// Require the same active admin selection and original snapshot through
// the end of the read. Settings can change without a new CCS import.
export async function prepareTeamProposal({id,version,read,signal,projects,capture,cutoff,today,current,draft}) {
  const check=ok=>{
    if (!ok || signal.aborted) throw Error('Refresh the workspace and review the settings again.');
  };
  check(typeof version==='string' && /^[a-f0-9]{64}$/.test(version) && !teamIssues(draft).length &&
    !teamIssues(current).length && !sameSettings(current,draft));
  const copy=structuredClone(draft);
  const feed=await loadProjectFeed(await read(id,'projects',signal));
  const profile=feed.shortlistProfile;
  check(!feed.stale && feed.workspace===id && feed.role==='admin' && feed.settingsVersion===version &&
    (profile===undefined || profile?.workspace_id===id) && sameSettings(profile?.morning ?? null,current.morning) &&
    sameSettings(profile?.focus ?? null,current.focus) && JSON.stringify(feed.projects)===JSON.stringify(projects) && sameSettings(copy,draft) &&
    feed.lastImport?.capturedAt===capture && (feed.lastImport?.reviewedThrough ?? null)===(cutoff ?? null) &&
    londonDay(Date.now())===today);
  return {workspace_id:id,base_version:version,focus:copy.focus,morning:copy.morning};
}
