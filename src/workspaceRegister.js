import { latestRequest, loadProjectFeed } from './projectSession.js';

// One lifecycle per explicit selection. Never restore a cached list or
// drawer on reconnect, even if a previous fetch ignores its abort signal.
export function watchRegister({id, read, reset, show, recover=false, page=window, doc=document}) {
  const requests=latestRequest();
  let stopped=false;
  let suspended=false;
  let offline=page.navigator.onLine===false;
  let timer;
  let attempts=0;

  function clear(failed, retrying=false) {
    requests.cancel();
    page.clearTimeout(timer);
    reset(failed,retrying);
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

  function schedule(signal) {
    timer=page.setTimeout(async()=>{
      if(signal.aborted)return;
      timer=page.setTimeout(()=>unavailable(signal,true),10_000);
      let response;
      try {
        response=await read(id,'access',signal);
        if(!response.ok || (await response.json())?.workspace!==id)throw Error();
        if(!signal.aborted){
          page.clearTimeout(timer);
          schedule(signal);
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
      const {projects,lastImport}=await loadProjectFeed(response);
      if(signal.aborted)return;
      attempts=0;
      page.clearTimeout(timer);
      show(projects,lastImport);
      schedule(signal);
    } catch {
      unavailable(signal,retryable(response));
    }
  }

  const events={
    offline:()=>{offline=true;clear(true)},
    online:()=>{offline=false;reload()},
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
