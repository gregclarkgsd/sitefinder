import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { commitmentReview, callbackReviewDay, projectActionChecks } from "../../src/commitmentReview.js";
import { callbackCalendar, followUpAdvice } from "../../src/attemptReview.js";
import { assignmentLabels, siteDate } from "../../src/projectInbox.js";
import { day, displayDate } from "./projects";

type Props = {
  zone?:string; recorded?:string|null; actions:{label:string;at:string}[];
  assignment:keyof typeof assignmentLabels; taskWarning?:string; taskDay?:string;
};
const relation:Record<string,string> = {
  earlier:"before the callback", later:"after the callback", same_day:"same day as the callback",
};

// Manual comparison only. The project assignment cannot fill either field.
function OwnerCheck({assignment}:Pick<Props,"assignment">) {
  const [task,taskOwner]=useState("");
  const [conversation,conversationOwner]=useState("");
  const advice=conversation==="pending" ? "Confirm the handover with both colleagues. Wait for the new owner to accept it before following up."
    : conversation==="disputed" ? "Resolve the conflicting ownership records before following up."
    : conversation==="colleague" ? "Ask the colleague handling the conversation to agree who will follow up."
    : task==="colleague" ? "Check the existing task with the colleague handling it before adding another reminder."
    : !conversation || !task ? "Check both owners in your team records before planning a follow-up."
    : "Confirm the latest contact and keep any promise already made to the buyer.";
  return <fieldset className="space-y-2 rounded-md border p-2">
    <legend className="px-1 font-semibold">Who is handling this?</legend>
    <p>Project · {assignmentLabels[assignment]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="grid min-w-0 gap-1">Follow-up task owner
        <select className="field w-full min-w-0" value={task} onChange={e=>taskOwner(e.target.value)}>
          <option value="">Check team records</option>
          <option value="mine">Me</option><option value="colleague">A colleague</option>
        </select>
      </label>
      <label className="grid min-w-0 gap-1">Buyer conversation owner
        <select className="field w-full min-w-0" value={conversation} onChange={e=>conversationOwner(e.target.value)}>
          <option value="">Check team records</option>
          <option value="mine">Me</option><option value="colleague">A colleague</option>
          <option value="pending">Handover pending</option><option value="disputed">Conflicting records</option>
        </select>
      </label>
    </div>
    <div role="status" className="space-y-1">
      <p>{advice}</p>
      {assignment==="other" && <p className="amber">Check with the other project assignee before any approach.</p>}
      {assignment==="verify" && <p className="amber">Resolve the project assignment before any approach.</p>}
    </div>
  </fieldset>;
}

function DateCheck({recorded,zone,actions,assignment,taskWarning,taskDay}:Props) {
  const [calendar,setCalendar]=useState(()=>callbackCalendar(zone));
  useEffect(()=>{
    if (!calendar) return;
    const update=()=>setCalendar(callbackCalendar(zone));
    const timer=window.setTimeout(update,Math.max(0,Date.parse(calendar.refresh_at)-Date.now()));
    document.addEventListener("visibilitychange",update);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",update);
    };
  },[calendar,zone]);
  const [scope,confirm]=useState(false);
  const [kind,choose]=useState("");
  const [promised,setPromised]=useState("");
  const [task,setTask]=useState("");
  if (!calendar) return <p role="alert">Check your team’s time zone before comparing dates.</p>;
  const reviewDay=callbackReviewDay(recorded ?? null,calendar.time_zone);
  const projectDates=projectActionChecks(actions,calendar.time_zone,scope && kind==="date" ? promised : null);
  const registerDay=recorded ? day(recorded) : undefined;
  const result=scope && (kind==="window" || kind==="date") ? commitmentReview({
    today:calendar.day,reviewDay,
    taskDay:task || null,callback:kind==="window" ? {window:true} : {day:promised},
  }) : null;
  const dates = [
    ["SiteFinder review",reviewDay,result?.review_vs_callback],
    ["Team task",task,result?.task_vs_callback],
  ] as const;
  return (
    <section aria-label="Compare callback dates" className="mt-3 space-y-3 text-xs">
      <p className="muted break-words">
        {calendar.source==="workspace" ? "Team" : "Register"} time · {calendar.time_zone} · {displayDate(calendar.day)}
      </p>
      <OwnerCheck assignment={assignment}/>
      {taskWarning && <p className="amber">{taskWarning}{taskDay && " Earliest open task · "+displayDate(taskDay)}</p>}
      {!!projectDates.length && <div className="space-y-1 rounded-md border p-2">
        <strong>Already scheduled on this project</strong>
        {projectDates.map(({label,day,position},i)=><p key={i}>{label} · {day ? displayDate(day) : "Date unknown"}
          {position && " · "+relation[position]}</p>)}
        <p>{followUpAdvice.check_project_actions}</p>
      </div>}
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={scope} onChange={e=>{
          confirm(e.target.checked); choose(""); setPromised(""); setTask("");
        }} />
        {recorded!==undefined ? "I matched the buyer, package and quote revision to the same invitation."
          : "I matched the buyer to the same project conversation and scope of work."}
      </label>
      {scope && <>
        <label className="grid gap-1">Buyer commitment
          <select className="field w-full" value={kind} onChange={e=>{choose(e.target.value);setPromised("");setTask("")}}>
            <option value="">Check the conversation</option>
            <option value="date">Agreed callback date</option>
            <option value="window">Agreed window only</option>
            <option value="conflict">Conflicting promises</option>
            <option value="none">No promise found</option>
          </select>
        </label>
        {kind==="date" && <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1">Agreed callback
            <input className="field w-full min-w-0" type="date" autoComplete="off"
              value={promised} onChange={e=>setPromised(e.target.value)}/>
          </label>
          <label className="grid min-w-0 gap-1">Existing task date, if known
            <input className="field w-full min-w-0" type="date" autoComplete="off"
              value={task} onChange={e=>setTask(e.target.value)}/>
          </label>
        </div>}
        <div role="status" className="rounded-md bg-muted p-2 space-y-1">
          {kind==="date" && siteDate(promised) && result?.state!=="check" && <>
            <strong>Callback · {displayDate(promised)}</strong>
            {dates.map(([label,date,position])=>label==="SiteFinder review" && recorded===undefined ? null : <p key={label}>
              {label} · {date && position ? displayDate(date)+" · "+relation[position] : "Date unknown"}
            </p>)}
            {registerDay && reviewDay && registerDay!==reviewDay &&
              <p>The register shows {displayDate(registerDay)} in London. The same review falls on {displayDate(reviewDay)} for your team.</p>}
          </>}
          <p>{kind==="conflict" ? "Keep both promises. Reconcile the dates with the owner before planning a follow-up."
            : kind==="none" ? "Confirm planned work with the owner. Check for an existing reminder before adding one."
            : result?.advice ?? "Check for an agreed date, a window or conflicting promises."}</p>
        </div>
      </>}
      <p className="muted">Internal review only. Contact holds still apply. Closing this check clears your entries. Nothing is saved or scheduled.</p>
    </section>
  );
}

export function QuoteCommitments(props:Props) {
  const [open,toggle]=useState(false);
  return <>
    <Button size="sm" variant="outline" className="mt-2" aria-expanded={open} onClick={()=>toggle(!open)}>
      {open?"Close date check":"Compare callback dates"}
    </Button>
    {open && <DateCheck {...props}/>}
  </>;
}
