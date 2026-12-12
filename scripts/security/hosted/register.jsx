import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceProjects} from '../../../src/WorkspaceProjects';
import '../../../src/styles.css';

function read(id,path,signal) {
  return fetch('./workspace/'+id+'/'+path,{cache:'no-store',redirect:'error',signal});
}

function Staging() {
  const [identity,setIdentity]=useState(null);
  const [status,setStatus]=useState('Signed out');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const clear=()=>setIdentity(null);
    window.addEventListener('pagehide',clear);
    return ()=>window.removeEventListener('pagehide',clear);
  },[]);
  async function login(mode) {
    setIdentity(null);
    setBusy(true);
    setStatus('Changing session…');
    try {
      const response=await fetch('./session/'+mode,{method:'POST',cache:'no-store',redirect:'error'});
      if(!response.ok) throw Error();
      const session=await response.json();
      if(session.user) setIdentity(session);
      setStatus(session.user||'Signed out');
    } catch {
      setStatus('Session unavailable');
    } finally {setBusy(false)}
  }
  return <>
    <div className="testControls">
      <strong>Synthetic staging · read only</strong>
      {Object.entries({alder:'Alder admin',birch:'Birch admin',viewer:'Shared viewer',logout:'Sign out'})
        .map(([id,name])=><button key={id} disabled={busy} onClick={()=>login(id)}>{name}</button>)}
      <output>{status}</output>
    </div>
    {identity&&<WorkspaceProjects sessionKey={identity.user} workspaces={identity.workspaces} read={read}/>}
  </>;
}
createRoot(document.getElementById('root')).render(<Staging/>);
