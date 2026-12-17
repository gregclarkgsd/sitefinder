import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { buyerEvidence, buyerQuestions, buyerSources, projectBuyerHolds, supportsQuestion } from "../../src/buyerEvidence.js";
import {
  assignmentHold, checkedConversationReference, conversationReference, londonDay,
  matchesContact, packageHold, siteCheckNeeded, siteDate,
} from "../../src/projectInbox.js";
import { displayDate, title, type Project } from "./projects";

type Props = {
  candidate: {id: string; name: string; company: string; decision: string; domain?: string};
  projects: Project[];
  summary?: (review: ReturnType<typeof buyerEvidence>)=>React.ReactNode;
  fixedProject?: boolean;
  crmConfigured?: boolean;
};
type Item = {
  question: string; answer: string; source: string; day: string;
  through: string | null; confidence: number | null;
};
const questions: Record<string,string> = {
  employment:"Current employment", involvement:"Project involvement", authority:"Buying authority",
};
const sources: Record<string,string> = {
  employer:"Employer confirmation", project_team:"Project team", tender:"Tender record",
  conversation:"Direct conversation", crm:"Verified CRM record", directory:"Company directory",
};
const states: Record<string,string> = {
  supported:"Supported", contradicted:"Evidence against", conflict:"Conflicting evidence",
  unknown:"Unverified", stale:"Check freshness", out_of_scope:"Outside scope",
};
const restrictions: Record<string,string> = {
  bounce:"Bounced address", leaver:"Left the company", suppression:"Opt-out or suppression",
  objection:"Objection", ownership:"Ownership unclear", identity:"Identity unclear",
  reply:"Reply to review", unknown_history:"History unavailable",
  rejected:"Finding rejected", contact_hold:"Project or contact hold", stale:"Check current site details",
  project_block:"Do not contact on this project", other_job:"Check the other job with its owner",
  project_bounce:"Review the bounced email on this project",
};
const manualHolds=["identity","leaver","bounce","suppression","objection","reply","ownership","unknown_history"];

function projectHolds(p: Project | undefined,packageSelected:boolean) {
  if (!p) return [];
  return projectBuyerHolds({
    ownership:assignmentHold(p),stale:p.SiteClosed || siteCheckNeeded(p),
    review:matchesContact(p,"review"),queued:matchesContact(p,"queued"),
    task:p.Contact?.projectTasks,packageHold:packageHold(p) || (packageSelected && p.Package===undefined),label:p.Contact?.label,
    last:p.Contact?.last?.label,bounce:matchesContact(p,"bounce"),
  });
}

function Observation({ available, crm, add }: {
  available:string[]; crm:boolean; add:(item:Item)=>void;
}) {
  const [question, choose] = useState("employment");
  const [answer,setAnswer]=useState("");
  const [source,setSource]=useState("");
  const [day,setDay]=useState("");
  const [through,setThrough]=useState("");
  const [confidence,setConfidence]=useState("");
  const today=londonDay(Date.now());
  const dated=siteDate(day) && day<=today && (!through || (siteDate(through) && through>=day));
  const reliable=confidence==="" || (/^\d{1,3}$/.test(confidence) && Number(confidence)<=100);
  const valid=dated && reliable && answer && available.includes(question) &&
    supportsQuestion(source,question) && (source!=="crm" || crm);
  return (
    <div className="grid gap-2">
      <label className="grid gap-1">What did you check?
        <select className="field w-full" value={question} onChange={e=>{
          choose(e.target.value); setSource(""); setAnswer("");
        }}>
          {available.map(key=><option key={key} value={key}>{questions[key]}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Evidence source
        <select className="field w-full" value={source} onChange={e=>setSource(e.target.value)}>
          <option value="">Choose a source…</option>
          {buyerSources.filter(key=>supportsQuestion(key,question) && (key!=="crm" || crm))
            .map(key=><option key={key} value={key}>{sources[key]}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Finding
        <select className="field w-full" value={answer} onChange={e=>setAnswer(e.target.value)}>
          <option value="">Choose a finding…</option>
          <option value="yes">Supports this claim</option>
          <option value="no">Contradicts this claim</option>
        </select>
      </label>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
        <label className="grid gap-1 min-w-0">Evidence date
          <input className="field w-full min-w-0" type="date" max={today} value={day} onChange={e=>setDay(e.target.value)}/>
        </label>
        <label className="grid gap-1 min-w-0">Valid through
          <input className="field w-full min-w-0" type="date" min={day} value={through} onChange={e=>setThrough(e.target.value)}/>
        </label>
      </div>
      <label className="flex items-center justify-between gap-2">Source confidence (%)
        <input className="field w-20" inputMode="numeric" type="number" min="0" max="100" step="1"
          value={confidence} onChange={e=>setConfidence(e.target.value)}/>
      </label>
      <p className="muted text-xs">Leave validity or confidence blank if unknown. Use the source’s own assessment.</p>
      {day && !dated && <p className="amber">Check the date and validity period.</p>}
      {!reliable && <p className="amber">Use a whole percentage from 0 to 100.</p>}
      <Button size="sm" variant="outline" disabled={!valid} onClick={()=>{
        if (!valid) return;
        add({question,answer,source,day,through:through || null,confidence:confidence==="" ? null : Number(confidence)/100});
        setAnswer(""); setSource(""); setDay(""); setThrough(""); setConfidence("");
      }}>Add evidence to review</Button>
    </div>
  );
}

function Review({site,work,decision,holds,crm,summary}:{
  site:boolean; work:boolean; decision:string; holds:string[]; crm:boolean; summary?:Props["summary"];
}) {
  const [items,change]=useState<Item[]>([]);
  const review=buyerEvidence({site,packageSelected:work,decision,holds,observations:items});
  const available=buyerQuestions.filter(q=>review.checks[q].state!=="out_of_scope");
  const checks=buyerQuestions.map(q=>(
    <li key={q} className="py-1.5">
      <div className="flex justify-between flex-wrap gap-1">
        <b>{questions[q]}</b>
        <span className={["conflict","contradicted","stale"].includes(review.checks[q].state) ? "amber" : "muted"}>
          {states[review.checks[q].state]}
        </span>
      </div>
      {review.checks[q].evidence.map((e:Item & {freshness:string},i:number)=>(
        <p key={i} className="mt-1 break-words">
          {e.answer==="yes"?"For":"Against"} · {sources[e.source]} · {displayDate(e.day)}
          {e.through ? " · "+(e.freshness==="current"?"Valid through ":"Expired ")+displayDate(e.through) : " · Validity unknown"}
          {e.confidence===null?" · Confidence unknown":" · "+Math.round(e.confidence*100)+"% confidence"}
        </p>
      ))}
    </li>
  ));
  return (
    <>
      <div role="status" aria-live="polite">
        <ul className="divide-y border-y">{checks}</ul>
        {review.holds.length>0 && <p className="amber mt-2">Keep on hold · {review.holds.map(code=>restrictions[code]).join(" · ")}</p>}
        {available.some(q=>review.checks[q].state==="conflict") &&
          <p className="mt-1">Check both sources with your team before relying on either account.</p>}
        {available.some(q=>review.checks[q].state==="contradicted") &&
          <p className="mt-1">Resolve the contrary evidence with your team, even if its validity has expired or is unknown.</p>}
      </div>
      {summary?.(review)}
      <Observation available={available} crm={crm} add={item=>change(current=>[...current,item])}/>
      {items.length>0 && <Button size="sm" variant="ghost" onClick={()=>change(items.slice(0,-1))}>Undo last entry</Button>}
    </>
  );
}

export function BuyerScope({candidate, projects, fixedProject, crmConfigured, summary}:Props) {
  const [selected,select]=useState(fixedProject ? projects[0]?.Id ?? "" : "");
  const [search,find]=useState("");
  const [work,setWork]=useState("");
  const [flags,setFlags]=useState<string[]>([]);
  const choices=useMemo(()=>{
    const seen=new Set();
    const duplicates=new Set();
    for(const p of projects) {
      const ref=conversationReference(p.Id);
      if (seen.has(ref)) duplicates.add(ref);
      seen.add(ref);
    }
    return projects.filter(p=>checkedConversationReference(p) && !duplicates.has(conversationReference(p.Id)));
  },[projects]);
  const current=choices.find(p=>p.Id===selected);
  const matching=choices.filter(p=>(title(p)+" "+conversationReference(p.Id)).toLowerCase().includes(search.trim().toLowerCase()));
  if ((fixedProject || selected) && !current) return <p>Verify the project reference and history before reviewing this buyer.</p>;
  return (
    <div className="grid gap-3 pt-3 text-sm">
      <p className="break-words">{candidate.name} · {candidate.company} · {candidate.domain || "Domain unknown"}</p>
      <p className="muted text-xs">Use evidence about this person and company only. The original finding stays separate. Changing project or package clears the entries.</p>
      {!fixedProject && choices.length>0 && <>
        {choices.length>50 && <input type="search" aria-label="Find a project by name or CCS number" placeholder="Find a project or CCS number"
          className="field min-w-0" value={search} onChange={e=>{find(e.target.value);select("");setWork("")}}/>}
        <label className="grid min-w-0 gap-1">Project for this check
          <select className="field min-w-0 w-full" value={selected} onChange={e=>{select(e.target.value);setWork("")}}>
            <option value="">Company only</option>
            {matching.slice(0,50).map(p=><option key={p.Id} value={p.Id}>{title(p)} · {conversationReference(p.Id)}</option>)}
          </select>
        </label>
        {matching.length>50 && <p className="muted">Showing the first 50. Search to narrow the list.</p>}
      </>}
      {current ? <>
        <p className="break-words">{title(current)} · {conversationReference(current.Id)} · Listed contractor · {current.MainContractor || "Unknown"}</p>
        <label className="grid min-w-0 gap-1">Trade package
          <input className="field min-w-0" autoComplete="off" maxLength={120} placeholder="Enter the trade to check" value={work} onChange={e=>setWork(e.target.value)}/>
        </label>
        {!work && current.Package?.trade && <Button size="sm" variant="outline" className="whitespace-normal h-auto break-words"
          onClick={()=>setWork(current.Package!.trade)}>Use listed trade · {current.Package.trade}</Button>}
      </> : <p className="muted">Company only. Project involvement and package authority need their own evidence.</p>}
      <details>
        <summary className="cursor-pointer font-medium">Restrictions you added · {flags.length}</summary>
        <div className="grid gap-1 mt-1">
          {manualHolds.map(code=><label key={code} className="flex items-center gap-2">
            <input type="checkbox" checked={flags.includes(code)}
              onChange={e=>setFlags(e.target.checked ? [...flags,code] : flags.filter(f=>f!==code))}/>
            {restrictions[code]}
          </label>)}
        </div>
      </details>
      <Review key={JSON.stringify([selected,work.trim(),crmConfigured])} site={!!current} work={!!current && !!work.trim()}
        summary={summary} decision={candidate.decision} holds={[...flags,...projectHolds(current,!!work.trim())]} crm={crmConfigured!==false}/>
    </div>
  );
}

export function BuyerEvidence(props:Props) {
  const [open,show]=useState(false);
  return (
    <section className="my-3 border rounded-lg p-3 min-w-0">
      <Button variant="outline" size="sm" aria-expanded={open} onClick={()=>show(!open)}>
        {open ? "Close buyer check" : "Check buyer evidence"}
      </Button>
      {open && <>
        <p className="mt-2 text-xs muted">Private working check. Closing clears it. Nothing is saved, sent or authorised.</p>
        <BuyerScope {...props}/>
      </>}
    </section>
  );
}
