import { latestRequest, loadProjectList } from './projectSession.js';

// One lifecycle per explicit selection. Never restore a cached list or
// drawer on reconnect, even if a previous fetch ignores its abort signal.
export function watchRegister({id, read, reset, show, page=window, doc=document}) {
  const requests=latestRequest();
  let stopped=false;
  let suspended=false;
  let offline=page.navigator.onLine===false;
  let timer;

  function clear(failed) {
    requests.cancel();
    page.clearTimeout(timer);
    reset(failed);
  }

  function schedule(signal) {
    timer=page.setTimeout(async()=>{
      if(signal.aborted)return;
      timer=page.setTimeout(()=>clear(true),10_000);
      try {
        const response=await read(id,'access',signal);
        if(!response.ok || (await response.json())?.workspace!==id)throw Error();
        if(!signal.aborted){
          page.clearTimeout(timer);
          schedule(signal);
        }
      } catch {
        if(!signal.aborted)clear(true);
      }
    },30_000);
  }

  async function reload() {
    if(stopped)return;
    clear(offline);
    if(offline || suspended || doc.hidden)return;
    const signal=requests.start();
    timer=page.setTimeout(()=>clear(true),20_000);
    try {
      const projects=await loadProjectList(await read(id,'projects',signal));
      if(signal.aborted)return;
      page.clearTimeout(timer);
      show(projects);
      schedule(signal);
    } catch {
      if(!signal.aborted)clear(true);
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
