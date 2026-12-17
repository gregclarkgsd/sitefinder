// Read-only client. A proposal never applies anything, confers no rights,
// and carries only the criteria explicitly selected for team review.
import {loadProjectFeed} from './projectSession.js';
import {canonical,focusFor,focusIssues,sourceProjectType} from './teamFocus.js';
import {validMorning} from './morning.js';
import {londonDay,validPriorityScoring} from './projectInbox.js';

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
async function verifiedProposal({id,version,read,signal,projects,capture,cutoff,today,draft},valid,unchanged) {
  const check=ok=>{
    if (!ok || signal.aborted) throw Error('Refresh the workspace and review the settings again.');
  };
  check(typeof version==='string' && /^[a-f0-9]{64}$/.test(version) && valid);
  const copy=structuredClone(draft);
  const feed=await loadProjectFeed(await read(id,'projects',signal));
  const profile=feed.shortlistProfile;
  check(!feed.stale && feed.workspace===id && feed.role==='admin' && feed.settingsVersion===version &&
    (profile===undefined || profile?.workspace_id===id) && unchanged(profile) &&
    JSON.stringify(feed.projects)===JSON.stringify(projects) && sameSettings(copy,draft) &&
    feed.lastImport?.capturedAt===capture && (feed.lastImport?.reviewedThrough ?? null)===(cutoff ?? null) &&
    londonDay(Date.now())===today);
  return copy;
}

export async function prepareTeamProposal(args) {
  const {id,version,current,draft}=args;
  const copy=await verifiedProposal(args,
    !teamIssues(draft).length && !teamIssues(current).length && !sameSettings(current,draft) &&
      (!current.focus?.channels || !!draft.focus?.channels),
    profile=>sameSettings(profile?.morning ?? null,current.morning) && sameSettings(profile?.focus ?? null,current.focus));
  return {workspace_id:id,base_version:version,focus:copy.focus,morning:copy.morning};
}

function validCriterion([key,value]) {
  if (key==='points') return true; // validated across rules below
  if (typeof value!=='string' || !value || value.trim()!==value) return false;
  switch (key) {
    case 'main_contractor_id': case 'client_id': return /^[1-9]\d{0,63}$/.test(value);
    case 'main_contract_stage': return ['live','tender'].includes(value);
    case 'project_type': return sourceProjectType(value);
    case 'location': return value.length<=200;
    case 'trade': return value.length<=120;
    default: return false;
  }
}

export function shortlistIssue(current,draft) {
  const {action,view}=draft ?? {};
  const {name,new_since,priorities}=view ?? {};
  if (!Array.isArray(current) || !['add','replace'].includes(action) || !view ||
      Object.keys(draft).length!==2 || Object.keys(view).length!==3 ||
      !['review','yesterday','last_week','7','30','90'].includes(new_since))
    return 'Check the proposed shortlist.';
  if (action==='add' && current.length>=8) return 'All eight slots are in use. Select a shortlist to replace.';
  if (typeof name!=='string' || !name || name.trim()!==name || name.length>60 ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'()/–-]*$/u.test(name))
    return 'Use a team name of up to 60 characters, starting with a letter or number.';
  const existing=current.find(v=>v.name.toLowerCase()===name.toLowerCase());
  if (action==='add' && existing) return 'This name is in use. Choose another or select the existing shortlist to replace it.';
  if (action==='replace' && existing?.name!==name) return 'Select an existing shortlist to replace.';
  if (sameSettings(existing,view)) return 'This shortlist already has these settings.';
  if (!validPriorityScoring(priorities) || !priorities.length || priorities.length>10 ||
      !priorities.every(rule=>Object.entries(rule).every(validCriterion)) ||
      !validPriorityScoring(priorities.map(rule=>({...rule,points:1}))))
    return 'Choose one to ten distinct priorities with valid team criteria.';
  return '';
}

export async function prepareShortlistProposal(args) {
  const {id,version,current,draft}=args;
  const shortlist=await verifiedProposal(args,!shortlistIssue(current,draft),
    profile=>sameSettings(profile?.views ?? [],current));
  return {workspace_id:id,base_version:version,shortlist};
}
