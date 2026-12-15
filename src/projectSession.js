import { checkedSchedule } from './legacyFeed.js';
import { validImportTimes } from './projectInbox.js';

// Preview data is never a fallback for cloud records. Do not import old,
// unscoped browser keys: they can contain private notes from a prior login.
const previewKeys = {saved:'sitefinder-preview-saved',notes:'sitefinder-preview-notes'};

export function projectSession(cloudEnabled, getStorage=()=>window.localStorage) {
  function restore(field) {
    const empty = field==='saved' ? [] : {};
    if (cloudEnabled) return empty;
    try {
      const data=JSON.parse(getStorage().getItem(previewKeys[field]));
      if (field==='saved') return Array.isArray(data) ? data.filter(id=>typeof id==='string') : [];
      if (!data || typeof data!=='object' || Array.isArray(data)) return {};
      return Object.fromEntries(Object.entries(data).filter(([,note])=>typeof note==='string'));
    } catch {
      return empty;
    }
  }
  function save(field,data) {
    if (cloudEnabled) return;
    try {
      getStorage().setItem(previewKeys[field],JSON.stringify(data));
    } catch {
      // Storage can be disabled. The local preview still works in memory.
    }
  }
  return {restore,save};
}

export async function loadProjectFeed(response) {
  if (!response.ok) throw new Error('Unable to load projects. Check your access and retry.');
  const data=await response.json();
  if (!Array.isArray(data?.projects)) throw new Error('Invalid project list. Please retry.');
  if (data.workspace!==undefined && data.lastImport!=null && !validImportTimes(data.lastImport))
    throw new Error('Cannot verify the workspace import or review. Refresh the register.');
  return {projects:data.projects,stale:data.stale===true,
    ...(data.workspace===undefined && 'scheduleComparison' in data ? {scheduleComparison:checkedSchedule(data)} : {}),
    ...(data.workspace !== undefined ? {workspace:data.workspace,role:data.role} : {}),
    ...(data.workspace && data.privateViews===true && ['admin','member'].includes(data.role) ? {privateViews:true} : {}),
    ...(data.shortlistProfile !== undefined ? {shortlistProfile:data.shortlistProfile} : {}),
    ...(data.profileDigest!==undefined ? {profileDigest:data.profileDigest} : {}),
    ...(data.role==='admin' && typeof data.settingsVersion==='string' &&
      /^[a-f0-9]{64}$/.test(data.settingsVersion) ? {settingsVersion:data.settingsVersion} : {}),
    ...(data.lastImport ? {lastImport:data.lastImport} : {})};
}

export async function loadProjectList(response) {
  return (await loadProjectFeed(response)).projects;
}

// A superseded request must not populate a different drawer, even if its
// transport ignores cancellation.
export function latestRequest() {
  let current;
  function cancel() {
    current?.abort();
    current=null;
  }
  function start() {
    cancel();
    current=new AbortController();
    return current.signal;
  }
  return {start,cancel};
}
