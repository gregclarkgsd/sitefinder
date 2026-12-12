import React,{useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceProjects} from '../../../src/WorkspaceProjects';
import '../../../src/styles.css';

function Staging() {
  const [identity,setIdentity]=useState(null);
  const [status,setStatus]=useState('Signed out');
  const [busy,setBusy]=useState(false);
  const lastLogin=useRef('');
  const attempt=useRef(0);
  const revision=identity?.revision;
  const read=useCallback(async(id,path,signal)=>{
    const response=await fetch('./workspace/'+id+'/'+path,{cache:'no-store',redirect:'error',signal,
      headers:{'X-Fixture-Session':revision}});
    if(!signal.aborted&&response.status===401){
      setIdentity(null);
      setStatus('Session ended. Sign in again.');
    }
    return response;
  },[revision]);
  useEffect(()=>{
    if(!identity)return;
    const remaining=identity.expiresAt*1000-Date.now();
    const expire=()=>{
      setIdentity(null);
      setStatus('Session expired. Sign in again.');
    };
    const check=()=>{if(Date.now()>=identity.expiresAt*1000)expire()};
    const timer=setTimeout(expire,Math.max(0,remaining));
    document.addEventListener('visibilitychange',check);
    return ()=>{
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',check);
    };
  },[identity]);
  useEffect(()=>{
    const clear=()=>{
      attempt.current++;
      setIdentity(null);
      setBusy(false);
      setStatus('Session hidden. Sign in again.');
    };
    window.addEventListener('pagehide',clear);
    return ()=>window.removeEventListener('pagehide',clear);
  },[]);
  async function login(mode) {
    const seq=++attempt.current;
    setIdentity(null);
    setBusy(true);
    setStatus('Changing session…');
    try {
      const response=await fetch('./session/'+mode,{method:'POST',cache:'no-store',redirect:'error',
        headers:{'X-Fixture-Session':lastLogin.current}});
      if(!response.ok) throw Error();
      const session=await response.json();
      if(seq!==attempt.current)return;
      lastLogin.current=session.revision||'';
      if(session.user){
        if(!session.revision||!Number.isSafeInteger(session.expiresAt)||session.expiresAt*1000<=Date.now())throw Error();
        setIdentity(session);
      }
      setStatus(session.user||'Signed out');
    } catch {
      if(seq===attempt.current)setStatus('Session unavailable');
    } finally {if(seq===attempt.current)setBusy(false)}
  }
  return <>
    <div className="testControls">
      <strong>Synthetic staging · read only</strong>
      {Object.entries({alder:'Alder admin',birch:'Birch admin',viewer:'Shared viewer',logout:'Sign out'})
        .map(([id,name])=><button key={id} disabled={busy} onClick={()=>login(id)}>{name}</button>)}
      <output>{status}</output>
    </div>
    {identity&&<WorkspaceProjects key={revision} sessionKey={revision} workspaces={identity.workspaces} read={read}/>}
  </>;
}
createRoot(document.getElementById('root')).render(<Staging/>);
