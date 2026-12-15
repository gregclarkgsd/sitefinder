import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {maxPrivateViews, validViewChange, validViewList} from "../../src/registerPreferences.js";
import type {Read} from "./projects";

type Storage = {read:Read;workspace:string;role:string};
type List<T>={revision:string|null; entries:{name:string;filters:T}[]};

function PrivateViews<T extends {view:string}>({
  storage:{read,workspace,role},current,name,paused,apply,clearName,
}:{
  storage:Storage;current:T;name:string;paused:boolean;apply:(view:T)=>void;clearName:()=>void;
}) {
  const [list,setList]=useState<List<T>>();
  const [problem,report]=useState("");
  const [busy,wait]=useState(false);
  const [remove,confirmRemove]=useState("");
  const active=useRef<AbortController|null>(null);
  const load=useCallback(async (change?:List<T>)=>{
    active.current?.abort();
    const request=new AbortController();
    active.current=request;
    wait(true);
    report("");
    confirmRemove("");
    try {
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(10000)]);
      const response=await read(workspace,"my-views",signal,change);
      if(request.signal.aborted) return;
      if(response.status===409) {
        setList(undefined);
        report("Another session changed your views. Reload before trying again.");
        return;
      }
      if(!response.ok) throw Error();
      const {workspace:id,role:ownerRole,...result}=await response.json();
      if(id!==workspace || role!==ownerRole || !validViewList(result) || signal.aborted ||
          (change && (!result.revision || change.revision===result.revision))) throw Error();
      setList(result);
      if(change && change.entries.some(row=>row.name===nameRef.current)) clearName();
    } catch {
      if(request.signal.aborted) return;
      setList(undefined);
      report(change?"Save unconfirmed. Reload to see what was kept.":"Could not load your private views.");
    } finally {
      if(!request.signal.aborted) wait(false);
    }
  },[read,workspace,role,clearName]);
  const nameRef=useRef(name);
  nameRef.current=name;
  useEffect(()=>{
    void load();
    return ()=>active.current?.abort();
  },[load]);
  const duplicate=list?.entries.some(entry=>entry.name.toLowerCase()===name.toLowerCase());
  const full=list && list.entries.length>=maxPrivateViews;
  const change=list && {revision:list.revision,entries:[...list.entries,{name,filters:current}]};
  const ready=!!change && validViewChange(change);
  return <section aria-label="Private views" className="border-t pt-2 space-y-2">
    <p className="text-xs muted">Keep filters, search and sorting for your next sign-in to this workspace.
      Only you can reopen them in this role. Leave private contact details out of names and searches.</p>
    <div className="flex gap-2 items-center flex-wrap">
      <Button type="button" size="sm" disabled={!ready || busy || paused}
        onClick={()=>void load(change)}>Save for next sign-in</Button>
      {busy && <span role="status">Checking private views…</span>}
      {problem && <><span role="alert">{problem}</span>
        <Button size="sm" variant="outline" onClick={()=>void load()}>Reload private views</Button></>}
    </div>
    {list && <div className="text-sm space-y-1" aria-live="polite">
      {duplicate ? <p>That private view name is already in use.</p> :
        full ? <p>Remove a private view to keep another.</p> :
          name && !ready && !paused ? <p>Check the filters and shorten long searches before saving.</p> : null}
      {list.entries.map(({name:title,filters})=>
        <div key={title} className="flex flex-wrap gap-1 items-center">
          <Button variant="outline" size="sm" className="min-w-0 max-w-full" disabled={busy}
            aria-label={"Open private view "+title} onClick={()=>apply(filters)}>
            <Bookmark /><span className="truncate">{title}</span>
          </Button>
          {remove===title ? <>
            <Button variant="outline" size="sm" disabled={busy}
              onClick={()=>void load({revision:list.revision,entries:list.entries.filter(item=>item.name!==title)})}>Confirm removal</Button>
            <Button variant="ghost" size="sm" onClick={()=>confirmRemove("")}>Cancel</Button>
          </> : <Button variant="ghost" size="icon" aria-label={"Remove private view "+title}
            disabled={busy} onClick={()=>confirmRemove(title)}><X /></Button>}
        </div>)}
    </div>}
  </section>;
}

export function RegisterViews<T extends {view:string}>({
  current, saved, update, apply, paused, storage,
}: {
  current: T;
  saved: {name:string; filters:T}[];
  update: (entries:{name:string; filters:T}[])=>void;
  apply: (entry:T)=>void;
  paused:boolean;
  storage?:Storage;
}) {
  const [draft, edit] = useState("");
  const clearName=useCallback(()=>edit(""),[]);
  const name = draft.trim().replace(/\s+/g," ");
  const duplicate = name && saved.some(item=>item.name.toLowerCase()===name.toLowerCase());
  const disabled = !name || !!duplicate || paused;
  return (
    <section aria-label="My project views" className="rounded-lg border p-3 space-y-2 my-2">
      <form className="flex gap-2 flex-wrap items-center" onSubmit={event=>{
        event.preventDefault();
        if(disabled) return;
        update([...saved, { name, filters:current }]);
        edit("");
      }}>
        <Input aria-label="View name" placeholder="Name these filters" maxLength={48}
          className="h-8 min-w-32 flex-1 max-w-xs" autoComplete="off" value={draft}
          onChange={e=>edit(e.target.value)} />
        <Button size="sm" disabled={disabled} type="submit"><Bookmark /> Save filters</Button>
      </form>
      {duplicate && <p role="alert" className="text-sm">Choose a different name. This view is already saved.</p>}
      <p className="muted text-xs">
        {paused && "Check the current filters before saving. "}
        Save filters keeps this search and sort order until you switch workspaces,
        sign out, reload the page or lose access. Hold Shift when sorting to add a second column.
        {" "}Date shortcuts follow the UK calendar. Dates you enter stay fixed.
      </p>
      <ul aria-live="polite" className="flex flex-wrap gap-2">
        {saved.map(({name, filters})=>(
          <li key={name} className="inline-flex min-w-0 max-w-full items-center border rounded-md">
            <Button size="sm" variant="ghost" className="min-w-0 h-auto text-left"
              aria-label={"Open view "+name} onClick={()=>apply(filters)}>
              <span className="truncate">{name}<small className="block muted">{filters.view}</small></span>
            </Button>
            <Button variant="ghost" size="icon" aria-label={"Remove view "+name}
              onClick={()=>update(saved.filter(item=>item.name!==name))}><X /></Button>
          </li>
        ))}
      </ul>
      {storage && <PrivateViews key={storage.workspace+storage.role} storage={storage} current={current}
        name={name} paused={paused} apply={apply} clearName={clearName} />}
    </section>
  );
}
