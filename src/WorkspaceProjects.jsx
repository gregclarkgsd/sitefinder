import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Search,RefreshCw} from 'lucide-react';
import {ProjectDrawer,ProjectTable} from './ProjectRecords';
import {latestRequest} from './projectSession';
import {watchRegister} from './workspaceRegister';

// One keyed component per session and authorised workspace. Neither a previous
// selection nor a cached project id is a valid default for a new membership.
export function WorkspaceProjects({sessionKey,workspaces,read,children}) {
  const [selection,select]=useState(null);
  const team=workspaces.find(t=>t.id===selection?.id && selection.session===sessionKey);
  return <div className="app">
    <header>
      <div className="brand">SiteFinder</div>
      <label>Workspace{' '}
        <select value={team?.id||''} onChange={e=>select({session:sessionKey,id:e.target.value})}>
          <option value="">Choose workspace</option>
          {workspaces.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      {children}
    </header>
    {team?<Register key={sessionKey+':'+team.id} team={team} read={read}/>:
      <main className="wide"><p className="notice" role="status">{workspaces.length?
        'Choose a workspace to see its projects.':'No workspace selected.'}</p></main>}
  </div>;
}

function Register({team,read}) {
  const [projects,setProjects]=useState(null);
  const [query,setQuery]=useState('');
  const [failure,setFailure]=useState(false);
  const [record,setRecord]=useState(null);
  const [revision,refresh]=useState(0);
  const detail=useMemo(()=>latestRequest(),[]);
  const reset=useCallback(failed=>{
    detail.cancel();
    setRecord(null);
    setProjects(null);
    setQuery('');
    setFailure(failed);
  },[detail]);
  useEffect(()=>{
    const stop=watchRegister({id:team.id, read, show:setProjects, reset});
    return ()=>{
      stop();
      detail.cancel();
    };
  },[team.id,read,revision,detail,reset]);

  async function open(project) {
    const signal=detail.start();
    setRecord({project});
    try {
      const response=await read(team.id,'projects/'+encodeURIComponent(project.Id),signal);
      if(!response.ok) throw Error();
      const data=await response.json();
      if(!signal.aborted) setRecord({project,data});
    } catch {
      if(signal.aborted) return;
      reset(true);
    }
  }
  const filtered=projects?.filter(p=>[p.Name,p.MainContractor,p.Client,p.LaId,p.Id]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()))||[];
  return <main className="wide">
    <section className="toolbar">
      <div><strong>{team.name} · {failure?'Access unavailable':projects===null?'Checking access…':
        `${filtered.length} ${filtered.length===1?'project':'projects'}`}</strong>
        <button className="icon" aria-label="Refresh projects" onClick={()=>refresh(v=>v+1)}><RefreshCw size={16}/></button>
      </div>
      <label className="search"><Search size={16}/><input type="search" disabled={projects===null} value={query} onChange={e=>setQuery(e.target.value)}
        placeholder="Project, company or location" aria-label="Search projects"/></label>
    </section>
    {failure?<div className="notice" role="alert">Access unavailable. Check your workspace and refresh.</div>:
      <ProjectTable readOnly loading={projects===null} projects={filtered} selected={record?.project}
        history={{}} tracking={{}} enrichment={{}} attioLinks={{}} open={open}/>}
    {record&&<ProjectDrawer readOnly selected={record.project} detail={record.data}
      close={()=>{detail.cancel();setRecord(null)}}/>}
  </main>;
}
