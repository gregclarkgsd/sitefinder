import { useState } from "react";
import { Bookmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function RegisterViews<T extends {view:string}>({
  current, saved, update, apply, paused,
}: {
  current: T;
  saved: {name:string; filters:T}[];
  update: (entries:{name:string; filters:T}[])=>void;
  apply: (entry:T)=>void;
  paused:boolean;
}) {
  const [draft, edit] = useState("");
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
        Saves filters, search and sort order for the current register until you switch workspaces,
        sign out, reload the page or lose access. Hold Shift when sorting to add a second column.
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
    </section>
  );
}
