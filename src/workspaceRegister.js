import { latestRequest, loadProjectFeed } from './projectSession.js';
import { RegisterIntegrityError } from './projectInbox.js';
import { validMorning } from './morning.js';
import { validFocus } from './teamFocus.js';

// One lifecycle per explicit selection. Never restore a cached list or
// drawer on reconnect, even if a previous fetch ignores its abort signal.
export function watchRegister({id, read, reset, show, onUpdate=()=>{}, recover=false, requireRole=false, networkRequired=true, page=window, doc=document}) {
  const requests=latestRequest();
  let stopped=false;
  let suspended=false;
  let offline=networkRequired && page.navigator.onLine===false;
  let timer;
  let attempts=0;

  function clear(failed, retrying=false, incomplete=false) {
    requests.cancel();
    page.clearTimeout(timer);
    reset(failed,retrying,incomplete);
  }

  function unavailable(signal,transient) {
    if(stopped || signal.aborted)return;
    const retry=Boolean(recover && transient && !suspended && !offline && !doc.hidden);
    clear(true,retry);
    if(retry) {
      const delay=Math.min(30_000,2_000*2**Math.min(attempts++,4));
      timer=page.setTimeout(reload,delay);
    }
  }

  function retryable(response) {
    return !response || [408,429,500,502,503,504].includes(response.status);
  }

  const validRole=role=>['admin','member','viewer'].includes(role);

  function schedule(signal,role,receipt,settingsVersion,profileDigest) {
    timer=page.setTimeout(async()=>{
      if(signal.aborted)return;
      timer=page.setTimeout(()=>unavailable(signal,true),10_000);
      let response;
      try {
        response=await read(id,'access',signal);
        if(!response.ok)throw Error();
        const access=await response.json();
        if(access?.workspace!==id)throw Error();
        if(!signal.aborted){
          page.clearTimeout(timer);
          // Refresh the whole selection, including open editors, on a role
          // change. A viewer can still read projects but cannot retain edits.
          if(requireRole && access.role!==role) {
            if(!validRole(access.role))throw Error();
            return reload();
          }
          // The access response is a hint, never a replacement for the
          // receipt loaded alongside these rows. Keep an open draft intact.
          if (role==='admin' ? access.settingsVersion!==settingsVersion : access.profileDigest!==profileDigest) onUpdate(true);
          else if ('capturedAt' in access && (
            access.capturedAt !== (receipt?.capturedAt ?? null) ||
            access.reviewedThrough !== receipt?.reviewedThrough
          )) onUpdate(access.capturedAt !== (receipt?.capturedAt ?? null));
          schedule(signal,role,receipt,settingsVersion,profileDigest);
        }
      } catch {
        unavailable(signal,retryable(response));
      }
    },30_000);
  }

  async function reload() {
    if(stopped)return;
    clear(offline);
    if(offline || suspended || doc.hidden)return;
    const signal=requests.start();
    timer=page.setTimeout(()=>unavailable(signal,true),20_000);
    let response;
    try {
      response=await read(id,'projects',signal);
      const {projects,lastImport,workspace,role,shortlistProfile,settingsVersion,profileDigest,privateViews}=await loadProjectFeed(response);
      if(signal.aborted)return;
      if(requireRole && (workspace!==id || !validRole(role)))throw Error();
      if (profileDigest!==undefined && (typeof profileDigest!=='string' || !/^[a-f0-9]{64}$/.test(profileDigest))) throw Error();
      attempts=0;
      page.clearTimeout(timer);
      if (shortlistProfile !== undefined && (shortlistProfile?.workspace_id!==id ||
          !Array.isArray(shortlistProfile.views) ||
          (shortlistProfile.focus!==undefined && !validFocus(shortlistProfile.focus)) ||
          (shortlistProfile.morning!==undefined && !validMorning(shortlistProfile.morning)))) throw Error();
      show(projects,lastImport,role,shortlistProfile?.views,shortlistProfile?.morning,shortlistProfile?.focus,settingsVersion,privateViews);
      schedule(signal,role,lastImport,settingsVersion,profileDigest);
    } catch (error) {
      if (stopped || signal.aborted) return;
      if (error instanceof RegisterIntegrityError || response?.status===422)
        return clear(true,false,true);
      unavailable(signal,retryable(response));
    }
  }

  const events={
    offline:()=>{if(networkRequired){offline=true;clear(true)}},
    online:()=>{if(networkRequired){offline=false;reload()}},
    pagehide:()=>{suspended=true;clear(false)},
    pageshow:()=>{if(suspended){suspended=false;reload()}},
  };
  for(const [event,listener] of Object.entries(events))page.addEventListener(event,listener);
  doc.addEventListener('visibilitychange',reload);
  reload();
  return ()=>{
    stopped=true;
    requests.cancel();
    page.clearTimeout(timer);
    for(const [event,listener] of Object.entries(events))page.removeEventListener(event,listener);
    doc.removeEventListener('visibilitychange',reload);
  };
}
