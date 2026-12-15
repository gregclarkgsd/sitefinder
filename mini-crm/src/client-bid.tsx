import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clientBidPlan, declineReasons } from "../../src/clientBid.js";
import { displayDate } from "./projects";

const initial = {
  day:"", time:"", offset:"", pack:"unconfirmed", estimator:"unknown",
  status:"unknown", proposal:"undecided", reason:"",
};
const labels: Record<string,string> = {
  today:"Due today", upcoming:"Upcoming", check_time:"Check cutoff today",
  passed:"Deadline passed", unknown:"Verify deadline",
};
const choice = "field w-full min-w-0 h-9";
const label = "grid min-w-0 gap-1 content-start";

function Recommendation({text,verify}: {text:string; verify:()=>boolean}) {
  const [message,show]=useState("");
  async function copy() {
    if (!verify()) return;
    try {
      await navigator.clipboard.writeText(text);
      show("Copied. Check the invitation before pasting into the private tender record.");
    } catch {
      show("Select the recommendation above to copy it manually.");
    }
  }
  return <div className="space-y-2">
    <p className="select-text rounded-md bg-muted p-2">{text}</p>
    <Button type="button" variant="outline" size="sm" onClick={copy}>Copy recommendation</Button>
    <p aria-live="polite" className="muted">{message}</p>
  </div>;
}

export function ClientBid({zone}: {zone?:string}) {
  const [data, set] = useState(initial);
  const {day,time,offset,pack,estimator,status,proposal,reason}=data;
  // A recommendation left open over the cutoff must stop looking current.
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const update=()=>tick(Date.now());
    const timer=window.setTimeout(update,60005-now%60000);
    document.addEventListener("visibilitychange",update);
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",update)};
  },[now]);
  function change(key:keyof typeof initial,value:string) {
    tick(Date.now());
    const next={...data,[key]:value};
    if(key==="pack" && pack!=="unconfirmed") return set({...initial,pack:value});
    if(key==="day") {next.time="";next.offset=""}
    if(key==="time" && !value) next.offset="";
    if(key!=="reason") next.reason="";
    if(key!=="reason" && key!=="proposal") next.proposal="undecided";
    if(key==="pack") {next.status="unknown";next.estimator="unknown"}
    if(key==="status") next.estimator="unknown";
    set(next);
  }
  const evidence={
    deadline:day ? {day,...(time && {time,offset})} : null,
    time_zone:zone,pack,estimator,status,proposal,reason:reason || null,
  };
  const result=clientBidPlan(evidence,now);
  const canRecommend=pack==="current" && estimator==="mine" && status==="pending" &&
    ["today","upcoming"].includes(result.timing);
  function pick(key:keyof typeof data,title:string,values:Record<string,string>) {
    return <label className={label}>{title}
      <select className={choice} aria-label={title} value={data[key]} autoComplete="off"
        onChange={e=>change(key,e.target.value)}>
        {Object.entries(values).map(([value,name])=><option key={value} value={value}>{name}</option>)}
      </select>
    </label>;
  }
  return (
    <section aria-label="Client bid review" className="grid gap-3 pt-3">
      <div>
        <strong className="text-sm">Client submission deadline</strong>
        <p>Check the latest invitation or extension. Use the time and UTC offset shown by the client. Leave an unknown time blank.</p>
      </div>
      <div className="grid gap-2 min-w-0 sm:grid-cols-3">
        <label className={label}>Return date
          <Input type="date" value={day} onChange={e=>change("day",e.target.value)}/>
        </label>
        <label className={label}>Cutoff time
          <Input type="time" disabled={!day} value={time} onChange={e=>change("time",e.target.value)}/>
        </label>
        {time && <label className={label}>UTC offset
          <Input autoComplete="off" placeholder="e.g. +00:00" value={offset} onChange={e=>change("offset",e.target.value)}/>
        </label>}
      </div>
      <div className="bg-muted rounded-md p-3 space-y-1">
        <strong>{labels[result.timing]} · {day?displayDate(day):"Date unknown"}{time && " · "+time+" UTC"+offset}</strong>
        <p>{zone?"Team calendar · "+zone:"Confirm the team time zone in settings."}
          {day && !time && " · Date only. Check the exact time with estimating."}</p>
      </div>
      <div className="grid gap-2 min-w-0 sm:grid-cols-2">
        {pick("pack","Direct client invitation",{
          unconfirmed:"Check with intake",current:"Current pack and folder verified",changed:"Changed or disputed pack",
        })}
        {pack==="current" && pick("status","Tender decision",{
          unknown:"Check tender board",pending:"Awaiting bid decision",pricing:"Pricing underway",
          submitted:"Already submitted",declined:"Already declined",withdrawn:"Invitation withdrawn",
        })}
        {pack==="current" && status==="pending" && pick("estimator","Assigned estimator",{
          unknown:"Check assignment",mine:"Assigned to me",other:"Another estimator",unassigned:"Unassigned",
        })}
        {canRecommend && pick("proposal","My recommendation",{
          undecided:"Undecided",bid:"Bid",decline:"Decline",
        })}
        {canRecommend && proposal==="decline" && pick("reason","Reason for declining",{
          "":"Choose a reason",...declineReasons,
        })}
      </div>
      <div role="status" className="rounded-md border p-3 space-y-1">
        <strong className={result.state==="hold"?"amber":""}>{result.heading}</strong>
        <p>{result.detail}</p>
        {result.recommendation && <Recommendation key={result.recommendation} text={result.recommendation}
          verify={()=>{
            const at=Date.now();
            tick(at);
            return result.recommendation===clientBidPlan(evidence,at).recommendation;
          }}/>}
      </div>
      <div className="flex gap-2 items-center">
        <Button type="button" size="xs" variant="outline" onClick={()=>set(initial)}>Clear invitation</Button>
        <p className="muted">Private review only. Closing clears the answers. No board change or client response.</p>
      </div>
    </section>
  );
}
