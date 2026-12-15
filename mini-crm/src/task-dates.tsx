import { useState } from "react";
import { Button } from "@/components/ui/button";
import { readTaskDates, taskDateReview } from "../../src/taskDates.js";
import { displayDate } from "./projects";
import { useTeamCalendar } from "./use-team-calendar";

const deadlines:Record<string,string>={overdue:"Overdue",today:"Due today",later:"Later",undated:"No deadline"};
const promises:Record<string,string>={today:"Today",past:"Check outcome",future:"Wait until",window:"Confirm window"};

function DateList({zone}:{zone?:string}) {
  const calendar=useTeamCalendar(zone);
  const [input,edit]=useState("");
  const [invalid,warn]=useState<number|null>(null);
  const [selection,review]=useState<ReturnType<typeof readTaskDates>["rows"]>([]);
  const [limit,show]=useState(10);
  const [filter,choose]=useState("All rows");
  if (!calendar) return <p role="alert">Check your team’s time zone first.</p>;
  const check=(text:string)=>{
    const parsed=readTaskDates(text);
    warn(parsed.invalid);
    review(parsed.rows);
    show(10);
    choose("All rows");
    edit("");
  };
  const results=selection.map(({due,callback},index)=>({
    row:index+1,due,promised:callback?.day,...taskDateReview(calendar.day,due,callback),
  }));
  const groups:Record<string,typeof results>={
    "All rows":results,
    "Overdue":results.filter(r=>r.deadline==="overdue"),
    "Due today":results.filter(r=>r.deadline==="today"),
    "Callbacks today":results.filter(r=>r.callback==="today"),
    "Past callbacks":results.filter(r=>r.callback==="past"),
    "Missing dates":results.filter(r=>r.deadline==="undated" || r.callback==="window"),
  };
  const visible=groups[filter];
  return <div className="mt-3 grid gap-2 min-w-0 max-w-2xl">
    <p>{displayDate(calendar.day)} · {calendar.time_zone}</p>
    {!results.length ? <>
      <p>Paste one or two columns from your task list, without headings. Put the deadline first and any promised callback second.
        Use a tab or comma between them. Leave out names, notes and contact details.</p>
      <label className="grid gap-1 min-w-0 font-medium">Deadline and callback dates
        <textarea className="field min-w-0 w-full font-mono text-sm" rows={3} spellCheck={false} autoComplete="off"
          placeholder={"DD/MM/YYYY, DD/MM/YYYY\nYYYY-MM-DD\n-, window"}
          value={input} onChange={e=>{edit(e.target.value);warn(null)}}
          onDrop={e=>e.preventDefault()}
          onPaste={e=>{e.preventDefault();check(e.clipboardData.getData("text/plain"))}}/>
      </label>
      <p className="muted">Use day/month/year or YYYY-MM-DD. Enter a dash for no deadline and “window” for a callback without an exact date. Pasting checks the whole list straight away.</p>
      {invalid && <p role="alert" className="amber">Check row {invalid}. Enter only dates, a dash or a callback window. No rows were kept.</p>}
      <Button className="justify-self-start" size="sm" disabled={!input} onClick={()=>check(input)}>Check dates</Button>
    </> : <>
      <div role="group" aria-label="Filter task dates" className="flex flex-wrap gap-1">
        {Object.entries(groups).map(([name,rows])=>
          <Button key={name} size="xs" variant={filter===name?"default":"outline"} aria-pressed={filter===name}
            onClick={()=>{choose(name);show(10)}}>{name} · {rows.length}</Button>)}
      </div>
      <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-2 font-medium muted">
        <span>Row</span><span>Deadline</span><span>Callback</span>
      </div>
      <ol aria-label="Dates in task list order">
        {visible.slice(0,limit).map(({row,due,deadline,callback,promised})=>
          <li key={row} value={row} className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-2 border-t py-2">
            <span>{row}</span>
            <div><b className={deadline==="overdue"?"amber":""}>{deadlines[deadline]}</b>{due && <p>{displayDate(due)}</p>}</div>
            <div>{callback ? <><b className={callback==="past" || callback==="window"?"amber":""}>{promises[callback]}</b>
              {promised && <p>{displayDate(promised)}</p>}</> : <span className="muted">Not supplied</span>}</div>
          </li>)}
      </ol>
      {!visible.length && <p role="status">No matching rows in these dates.</p>}
      <p>Use the row number to check the original task. An overdue deadline doesn’t move a promised call forward. Check ownership, replies and contact restrictions before acting.</p>
      <div className="flex gap-2 flex-wrap">
        {visible.length>limit && <Button size="sm" variant="outline" onClick={()=>show(limit+10)}>Show more rows</Button>}
        <Button size="sm" variant="outline" onClick={()=>review([])}>Clear list</Button>
      </div>
    </>}
    <p className="muted">This check stays in your browser. Closing it clears the dates. No tasks are created or changed.</p>
  </div>;
}

export function TaskDates({zone}:{zone?:string}) {
  const [open,toggle]=useState(false);
  return <div className="border-t px-3 py-2 text-xs">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={()=>toggle(!open)}>
      {open?"Close task dates":"Check task dates"}
    </Button>
    {open && <DateList zone={zone}/>}
  </div>;
}
