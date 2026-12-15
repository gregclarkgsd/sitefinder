import { useState } from "react";
import { Button } from "@/components/ui/button";
import { readTaskDates, taskDateReview, taskProjectRows } from "../../src/taskDates.js";
import { callbackFollowUp } from "../../src/commitmentReview.js";
import { assignmentLabels, assignmentStatus, matchesContact } from "../../src/projectInbox.js";
import { displayDate, title, type Project } from "./projects";
import { useTeamCalendar } from "./use-team-calendar";

const deadlines:Record<string,string>={overdue:"Overdue",today:"Due today",later:"Later",undated:"No deadline"};
const promises:Record<string,string>={today:"Today",past:"Check outcome",future:"Wait until",window:"Confirm window"};

type Props={zone?:string; projects:Project[]; openProject:(project:Project)=>void};

function CallbackReview({row,day}:{row:number;day:string}) {
  const [open,toggle]=useState(false);
  const [owner,assign]=useState("unknown");
  const [activity,record]=useState("unavailable");
  const review=callbackFollowUp(owner,activity);
  return <div className="col-start-2 col-span-2 mt-1 min-w-0">
    <button type="button" aria-expanded={open} className="blue font-semibold py-2"
      onClick={()=>{toggle(!open);assign("unknown");record("unavailable")}}>
      {open?"Close callback check":"Check callback"} · Row {row}
    </button>
    {open && <section aria-label={"Callback check for row "+row} className="grid gap-2 bg-muted p-3 rounded-md">
      <p>Check the original task and buyer. The project assignee may be different.</p>
      <label className="grid gap-1 min-w-0">Conversation owner
        <select className="field min-w-0 w-full" autoComplete="off" value={owner}
          onChange={e=>{assign(e.target.value);record("unavailable")}}>
          <option value="unknown">Owner unconfirmed</option>
          <option value="colleague">A colleague</option>
          <option value="pending">Handover pending</option>
          <option value="mine">I own this conversation</option>
        </select>
      </label>
      <label className="grid gap-1 min-w-0">Calls since {displayDate(day)} inclusive
        <select className="field min-w-0 w-full" autoComplete="off" value={activity}
          onChange={e=>record(e.target.value)}>
          <option value="unavailable">Current calls unchecked</option>
          <option value="none_recorded">Checked, no linked call</option>
          <option value="attempt">No answer or voicemail</option>
          <option value="conversation">Spoke to the buyer</option>
          <option value="agreement">Agreed a callback</option>
          <option value="restricted">Contact restricted</option>
          <option value="verify">Mixed or unclear records</option>
        </select>
      </label>
      <p className="muted">Use current calls on this task. Exclude imported history. Count missed attempts only for outgoing calls.</p>
      <p role="status" className={activity==="restricted"?"bad font-semibold":"amber"}>{review.advice}</p>
      <p>Keep all contact restrictions in place. Closing clears these answers.</p>
    </section>}
  </div>;
}

function DateList({zone,projects,openProject}:Props) {
  const calendar=useTeamCalendar(zone);
  const [input,edit]=useState("");
  const [invalid,warn]=useState<number|null>(null);
  const [selection,review]=useState<ReturnType<typeof readTaskDates>["rows"]>([]);
  const [limit,show]=useState(10);
  const [filter,choose]=useState("All rows");
  const [comparison,compare]=useState<{row:number;limit:number}|null>(null);
  if (!calendar) return <p role="alert">Check your team’s time zone first.</p>;
  const check=(text:string)=>{
    const parsed=readTaskDates(text);
    warn(parsed.invalid);
    review(parsed.rows);
    show(10);
    choose("All rows");
    edit("");
  };
  const links=taskProjectRows(selection,projects);
  const results=selection.map(({due,callback,reference},index)=>({
    row:index+1,due,reference,promised:callback?.day,...links[index],...taskDateReview(calendar.day,due,callback),
  }));
  const groups:Record<string,typeof results>={
    "All rows":results,
    "Overdue":results.filter(r=>r.deadline==="overdue"),
    "Due today":results.filter(r=>r.deadline==="today"),
    "Callbacks today":results.filter(r=>r.callback==="today"),
    "Past callbacks":results.filter(r=>r.callback==="past"),
    "Missing dates":results.filter(r=>r.deadline==="undated" || r.callback==="window"),
  };
  if (results.some(r=>r.reference)) {
    groups["Check reference"]=results.filter(r=>r.reference && !r.project);
    groups["Repeated site"]=results.filter(r=>r.repeated);
  }
  const visible=groups[filter];
  const selected=comparison && visible.find(r=>r.row===comparison.row);
  const others=selected?.reference
    ? results.filter(r=>r.reference===selected.reference && r.row!==selected.row) : [];
  return <div className="mt-3 grid gap-2 min-w-0 max-w-2xl">
    <p>{displayDate(calendar.day)} · {calendar.time_zone}</p>
    {!results.length ? <>
      <p>Paste tasks for this workspace without headings. Put the deadline first, any promised callback second
        and an optional site reference third. Use a tab or comma between columns. Leave out names, notes and contact details.</p>
      <label className="grid gap-1 min-w-0 font-medium">Deadline and callback dates
        <textarea className="field min-w-0 w-full font-mono text-sm" rows={3} spellCheck={false} autoComplete="off"
          placeholder={"DD/MM/YYYY, DD/MM/YYYY\nYYYY-MM-DD,,CCS 44\n-, window"}
          value={input} onChange={e=>{edit(e.target.value);warn(null)}}
          onDrop={e=>e.preventDefault()}
          onPaste={e=>{e.preventDefault();check(e.clipboardData.getData("text/plain"))}}/>
      </label>
      <p className="muted">Use day/month/year or YYYY-MM-DD. Enter a dash for no deadline and “window” for a callback without an exact date. Pasting checks the whole list straight away.</p>
      <p className="muted">For a project check, use the exact reference such as CCS 44. Leave the second column blank if there’s no callback.</p>
      {invalid && <p role="alert" className="amber">Check row {invalid}. Use dates or a dash, an optional callback date or window, and only a CCS reference in column three. No rows were kept.</p>}
      <Button className="justify-self-start" size="sm" disabled={!input} onClick={()=>check(input)}>Check dates</Button>
    </> : <>
      <div role="group" aria-label="Filter task dates" className="flex flex-wrap gap-1">
        {Object.entries(groups).map(([name,rows])=>
          <Button key={name} size="xs" variant={filter===name?"default":"outline"} aria-pressed={filter===name}
            onClick={()=>{choose(name);show(10);compare(null)}}>{name} · {rows.length}</Button>)}
      </div>
      <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-2 font-medium muted">
        <span>Row</span><span>Deadline</span><span>Callback</span>
      </div>
      <ol aria-label="Dates in task list order">
        {visible.slice(0,limit).map(({row,due,deadline,callback,promised,reference,project,overlap})=>
          <li key={row} value={row} className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-2 border-t py-2">
            <span>{row}</span>
            <div><b className={deadline==="overdue"?"amber":""}>{deadlines[deadline]}</b>{due && <p>{displayDate(due)}</p>}</div>
            <div>{callback ? <><b className={callback==="past" || callback==="window"?"amber":""}>{promises[callback]}</b>
              {promised && <p>{displayDate(promised)}</p>}</> : <span className="muted">Not supplied</span>}</div>
            {reference && <div className="col-start-2 col-span-2 mt-1 min-w-0 break-words">
              {project ? <>
                <button type="button" className="text-left blue font-semibold py-1 hover:underline"
                  onClick={()=>openProject(project)}>{title(project)} · {reference}</button>
                <p className={matchesContact(project,"review")?"bad font-semibold":""}>{project.Contact.label}
                  {project.Contact.queued && project.Contact.group!=="queued" && " · In queue"}</p>
                <p className="muted">{assignmentLabels[assignmentStatus(project)]}
                  {project.Contact.projectTasks && (project.Contact.projectTasks==="open" ? " · Open project task" : " · Check task status")}</p>
              </> : <p className="amber">{reference} · Check reference with your team. No verified match here.</p>}
              {overlap && <>
                <p className="amber mt-1">Same site on another row. {overlap.first_callback && <>
                  Row {overlap.first_callback.row} lists a callback {overlap.first_callback.day
                    ? "on "+displayDate(overlap.first_callback.day) : "window"}.
                  {overlap.callback_count>1 && " "+(overlap.callback_count-1)+" more to check."}{" "}
                </>}Check whether it’s the same buyer before following up.</p>
                <button type="button" className="blue font-semibold py-2" aria-expanded={selected?.row===row}
                  onClick={()=>compare(selected?.row===row?null:{row,limit:10})}>
                  {selected?.row===row?"Hide comparison":"Compare rows"} · {overlap.other_rows+1}
                </button>
              </>}
            </div>}
            {promised && (callback==="today" || callback==="past") &&
              <CallbackReview key={calendar.day+filter} row={row} day={promised}/>}
            {selected?.row===row && comparison && <section aria-label={"Other tasks for "+reference}
              className="col-span-3 bg-muted rounded-md px-2 pb-1">
              <h4 className="font-semibold py-2">Other rows for {reference} · All dates</h4>
              {others.slice(0,comparison.limit).map(other=>
                <div key={other.row} className="border-t py-2 grid grid-cols-[2.5rem_1fr_1fr] gap-x-2">
                  <b>{other.row}</b>
                  <div>{deadlines[other.deadline]}{other.due && <p>{displayDate(other.due)}</p>}</div>
                  <div>{other.callback ? promises[other.callback] : "Not supplied"}
                    {other.promised && <p>{displayDate(other.promised)}</p>}</div>
                </div>)}
              {others.length>comparison.limit && <Button variant="outline" size="xs"
                onClick={()=>compare({row,limit:comparison.limit+10})}>Show more for this site</Button>}
            </section>}
          </li>)}
      </ol>
      {!visible.length && <p role="status">No matching rows in these dates.</p>}
      <p>Use the row number to check the original task. An overdue deadline doesn’t move a promised call forward. Check ownership, replies and contact restrictions before acting.</p>
      <div className="flex gap-2 flex-wrap">
        {visible.length>limit && <Button size="sm" variant="outline" onClick={()=>show(limit+10)}>Show more rows</Button>}
        <Button size="sm" variant="outline" onClick={()=>{compare(null);review([])}}>Clear list</Button>
      </div>
    </>}
    <p className="muted">This check stays in your browser. Closing it clears the dates. No tasks are created or changed.</p>
  </div>;
}

export function TaskDates(props:Props) {
  const [open,toggle]=useState(false);
  return <div className="border-t px-3 py-2 text-xs">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={()=>toggle(!open)}>
      {open?"Close task dates":"Check task dates"}
    </Button>
    {open && <DateList {...props}/>}
  </div>;
}
