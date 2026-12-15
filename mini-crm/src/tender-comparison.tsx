import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Plus, Scale, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayDate } from "./projects";
import { tenderComparison, timingSources, type compareTenders } from "../../src/tenderReview.js";
import { contractorNameKey } from "../../src/projectInbox.js";

const stages = { pricing:"Pricing", submitted:"Submitted", received:"Receipt confirmed" };
const outcomes = {
  unknown:"Unknown", reported:"Reported only", disputed:"Disputed",
  confirmed_won:"Documented win", confirmed_lost:"Documented loss",
};
const field = "field w-full min-w-0 h-9";
const noDates = {
  deadline:"", precision:"", buyingFrom:"", buyingThrough:"", buyingBasis:"", startQuarter:"", startBasis:"",
};
const blank = (trade:string) => ({
  ...noDates,
  bidder:"", trade, reference:"", status:"", outcome:"unknown", day:"",
  round:"", submitted_day:"", receipt_day:"", replaces:"", recheck:false,
});
type Row = ReturnType<typeof blank>;
type Props = { today:string; listedAward?:string; trade?:string };

const returnLabels:Record<string,string> = {
  passed:"Date passed. Check submission or extension with estimating.",
  today:"Due today. Check the return time with estimating.",
  upcoming:"Upcoming", check_submission:"Confirm the submission date.",
  check_extension:"Submitted after the recorded date. Check for an extension.",
  submitted:"Submitted by the recorded date",
};
const decisionLabels:Record<string,string> = {
  current:"In the expected window",upcoming:"Expected later",passed:"Window passed. Check the outcome internally.",
};
const showDate=(v:string)=>v.includes("-Q") ? v.slice(5)+" "+v.slice(0,4) : displayDate(v);

function TimingReview({row}: {row:ReturnType<typeof compareTenders>["rows"][number]}) {
  const {timing,return_by,buying,trade_start}=row;
  if (!timing) return null;
  const compare=timing.return_after_buying || timing.buying_after_start || timing.return_after_start;
  const active=!timing.historical && !row.check_outcome && row.outcome==="unknown" && row.revision_state!=="compare";
  return (
    <div className="my-2 rounded-md bg-muted p-2 space-y-1" aria-label="Tender timing">
      {timing.historical && <strong>Earlier dates · history only</strong>}
      <p>Return by · {return_by ? displayDate(return_by) : "Unknown"}
        {active && return_by && <> · {returnLabels[timing.return_state]}</>}</p>
      <p>Buying decision · {buying ? <>{showDate(buying.from)}{buying.through && " to "+displayDate(buying.through)}
        {" · "}{timingSources[buying.basis]}</> : "Unknown"}</p>
      <p>Trade start · {trade_start ? showDate(trade_start.quarter)+" · "+timingSources[trade_start.basis] : "Unknown"}</p>
      {timing.return_after_buying && <p className="amber">Return deadline falls after the buying window.</p>}
      {timing.buying_after_start && <p className="amber">Buying decision falls after the trade start quarter.</p>}
      {timing.return_after_start && <p className="amber">Return deadline falls after the trade start quarter.</p>}
      {active && (compare
        ? <p className="amber">Reconcile the dates with estimating before relying on this programme.</p>
        : buying && <p>{decisionLabels[timing.buying_state]}</p>)}
    </div>
  );
}

function TimingFields({row:r, change}: {row:Row; change:(patch:Partial<Row>)=>void}) {
  function source(start:boolean) {
    return <select className={field} aria-label={start?"Trade start source":"Buying source"}
      value={start?r.startBasis:r.buyingBasis}
      onChange={e=>change(start?{startBasis:e.target.value}:{buyingBasis:e.target.value})}>
      <option value="">Choose source</option>
      {Object.entries(timingSources).map(([key,title])=> (start || key!=="programme") &&
        <option key={key} value={key}>{title}</option>)}
    </select>;
  }
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer font-medium">Return deadline and buying window</summary>
      <p className="muted">Use this bidder’s records as of the date checked. Leave unknowns blank. Keep site finish and callbacks separate.</p>
      <div className="grid gap-2 min-w-0 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1">Documented return date
          <Input type="date" value={r.deadline} onChange={e=>change({deadline:e.target.value})}/>
        </label>
        <label className="grid min-w-0 gap-1">Buying window
          <select className={field} value={r.precision} onChange={e=>change({
            precision:e.target.value,buyingFrom:"",buyingThrough:"",buyingBasis:"",
          })}>
            <option value="">Unknown</option>
            <option value="day">One day</option>
            <option value="range">Date range</option>
            <option value="quarter">Quarter</option>
          </select>
        </label>
        {r.precision && <>
          <label className="grid min-w-0 gap-1">
            {r.precision==="quarter"?"Buying quarter":r.precision==="range"?"Buying from":"Decision date"}
            <Input type={r.precision==="quarter"?"text":"date"} autoComplete="off" placeholder="2027-Q1"
              value={r.buyingFrom} onChange={e=>change({buyingFrom:e.target.value.toUpperCase()})}/>
          </label>
          {r.precision==="range" && <label className="grid min-w-0 gap-1">Buying through
            <Input type="date" min={r.buyingFrom} value={r.buyingThrough} onChange={e=>change({buyingThrough:e.target.value})}/>
          </label>}
          <label className="grid min-w-0 gap-1">Buying source{source(false)}</label>
        </>}
        <label className="grid min-w-0 gap-1">Trade start quarter
          <Input autoComplete="off" placeholder="2027-Q2" value={r.startQuarter}
            onChange={e=>change({startQuarter:e.target.value.toUpperCase(),...(!e.target.value && {startBasis:""})})}/>
        </label>
        {r.startQuarter && <label className="grid min-w-0 gap-1">Trade start source{source(true)}</label>}
      </div>
    </details>
  );
}

function Comparison({ today, listedAward, trade="", close }: Props & {close:()=>void}) {
  const [rows, setRows] = useState([blank(trade)]);
  const [source, setSource] = useState("");
  const [company, setCompany] = useState("");
  const [day, setDay] = useState("");
  const [show, setShow] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const {issue,review} = tenderComparison({
    listedAward:listedAward ?? null, today, award:source ? {company,source,day} : null,
    rows:rows.map(({round,submitted_day,receipt_day,replaces,recheck,deadline,precision,buyingFrom,buyingThrough,
      buyingBasis,startQuarter,startBasis,...row})=>({
      ...row,...(round && {round}),...(submitted_day && {submitted_day}),
      ...(receipt_day && {receipt_day}),...(replaces && {replaces}),
      ...(deadline && {return_by:deadline}),
      ...(precision && {buying:{basis:buyingBasis,from:precision==="quarter" && !buyingFrom.includes("-Q") ? "" : buyingFrom,
        ...(precision==="range" && {through:buyingThrough})}}),
      ...(startQuarter && {trade_start:{quarter:startQuarter,basis:startBasis}}),
    })),
  });
  const sameInvitation = (a:Row,b:Row) => (["bidder","trade","round"] as const).every(k=>
    a[k].trim() && contractorNameKey(a[k])===contractorNameKey(b[k]));
  const unlink = (other:Row,prior:Row) =>
    other.replaces && other.replaces===prior.reference && sameInvitation(other,prior)
      ? {...other,replaces:""} : other;
  const update = (i:number, patch:Partial<Row>) => {
    const edited=(key:keyof Pick<Row,"bidder"|"trade"|"round"|"reference">)=>
      patch[key]!==undefined && rows[i][key]!==patch[key];
    const changedParty=edited("bidder") || edited("trade");
    const binding=changedParty || edited("round") || edited("reference");
    setRows(rows.map((r,j)=>{
      if (i!==j) return binding || patch.status==="pricing" ? unlink(r,rows[i]) : r;
      const changed={...r,...patch};
      if (binding) {
        if (changedParty) Object.assign(changed,{reference:"",round:""});
        Object.assign(changed,noDates,{status:"",day:"",outcome:"unknown",submitted_day:"",receipt_day:"",
          recheck:r.recheck || !!(r.status || r.day || r.outcome!=="unknown" || r.deadline || r.precision || r.startQuarter)});
      }
      if (changed.status && changed.day) changed.recheck=false;
      if (binding || changed.status==="pricing") changed.replaces="";
      if (changed.status==="pricing") changed.submitted_day="";
      if (changed.status!=="received") changed.receipt_day="";
      return changed;
    }));
  };
  const reviewing = show && review;
  const top=useRef<HTMLElement>(null);
  useEffect(()=>{top.current?.scrollIntoView({block:"start"})},[show]);
  return (
    <section ref={top} spellCheck={false} className="my-3 scroll-mt-20 rounded-lg border p-3 text-xs space-y-3" aria-label="Tender comparison">
      <div className="flex items-center justify-between gap-1">
        <strong className="text-sm">{reviewing ? "Award checks" : "Compare tenders"}</strong>
        <Button variant="ghost" size="xs" onClick={close}><X/> Clear and close</Button>
      </div>
      {reviewing ? (
        <>
          <div className="space-y-1 rounded-md bg-muted p-3 break-words">
            <b>Main contract</b>
            <p>Register · {review.listedAward ?? "No award recorded"}</p>
            {review.award && <p>{review.award.source==="client_notice"?"Client notice":"Unconfirmed report"} · {review.award.company} · {displayDate(review.award.day)}</p>}
            {review.main==="conflict"
              ? <p className="amber">Names conflict. Verify the main appointment and scope with the client before relying on either name.</p>
              : review.award_name
              ? <p>Verify the company and package buyer at {review.award_name}. These checks compare names only.</p>
              : <p className="amber">Main award unconfirmed. Check for a client notice or a new tender round.</p>}
          </div>
          {review.award_follow_up.length>0 && (
            <section aria-label="Award follow-up" className="space-y-2 break-words">
              <b>Before another approach</b>
              <ul className="space-y-2">
                {review.award_follow_up.map(item=><li key={item.trade}>
                  <p className="font-medium">{item.trade} · {item.label}</p>
                  <p className="muted">{item.check}</p>
                </li>)}
              </ul>
            </section>
          )}
          {review.rows.map((r,i)=>(
            <article key={i} className="border-t pt-2 space-y-1 break-words">
              <b>{r.bidder} · {r.trade}</b>
              {r.round && <p>Invitation · {r.round}</p>}
            <TimingReview row={r}/>
              <p>{r.reference} · {stages[r.status]} · Checked {displayDate(r.day)}</p>
              {r.status!=="pricing" && <p>Submitted · {r.submitted_day ? displayDate(r.submitted_day) : "Date unknown"}
                {r.status==="received" && <> · Receipt · {r.receipt_day ? displayDate(r.receipt_day) : "Date unknown"}</>}</p>}
              {r.replaces && <p>Replaces {r.replaces}</p>}
              {r.replaced_by && <p className="amber">Superseded by {r.replaced_by}. Keep this issue for history. Do not chase it.</p>}
              {r.late_receipt && <p className="amber">Receipt came after replacement. Check which issue the buyer has.</p>}
              {r.revision_state==="compare" && <p className="amber">Several issues remain. Confirm the current revision before follow-up.</p>}
              <p>Our package · {outcomes[r.outcome]}</p>
              {!r.replaced_by && r.comparison==="different" && <p className="amber">Different award name. Keep this bid private.</p>}
              {!r.replaced_by && r.comparison==="same" && <p>Same award name. Confirm the package decision separately.</p>}
              {r.check_outcome && <p className="amber">Check the package outcome with the owner. Keep all versions until the evidence agrees.</p>}
            </article>
          ))}
          <p className="muted">Internal checks only. Receipt confirms delivery. Keep each bidder’s quote separate and preserve all contact holds.</p>
          <Button variant="outline" size="sm" onClick={()=>setShow(false)}><ChevronLeft/> Edit comparison</Button>
        </>
      ) : (
        <>
          <p className="muted">Use authorised tender records only. Leave out prices, personal details and links. Entries stay in this drawer and clear when you leave.</p>
          <p className="break-words">Main award in register · {listedAward ?? "Unknown"}</p>
          <label className="grid gap-1">Additional main contract evidence
            <select aria-label="Main contract evidence" className={field} value={source}
              onChange={e=>{setSource(e.target.value);setCompany("");setDay("")}}>
              <option value="">None</option>
              <option value="report">Unconfirmed report</option>
              <option value="client_notice">Client award notice</option>
            </select>
          </label>
          {source && <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1">Company named
              <Input autoComplete="off" value={company} onChange={e=>{setCompany(e.target.value);setDay("")}}/>
            </label>
            <label className="grid min-w-0 gap-1">Evidence date
              <Input type="date" max={today} value={day} onChange={e=>setDay(e.target.value)}/>
            </label>
          </div>}
          {rows.map((r,i)=>(
            <fieldset key={i} className="min-w-0 border-t pt-2 space-y-2" aria-label={"Entry "+(i+1)}>
              <div className="flex items-center justify-between">
                <b>Entry {i+1}</b>
                {rows.length>1 && <Button size="xs" variant="ghost" aria-label={"Remove entry "+(i+1)}
                  onClick={()=>setRows(rows.filter((_,j)=>j!==i).map(other=>unlink(other,r)))}><X/> Remove</Button>}
              </div>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1">Bidder
                  <Input autoComplete="off" value={r.bidder} onChange={e=>update(i,{bidder:e.target.value})}/>
                </label>
                <label className="grid min-w-0 gap-1">Trade or scope
                  <Input autoComplete="off" value={r.trade} onChange={e=>update(i,{trade:e.target.value})}/>
                </label>
                <label className="grid min-w-0 gap-1">Invitation reference
                  <Input value={r.round} placeholder="Optional" autoComplete="off" onChange={e=>update(i,{round:e.target.value})}/>
                </label>
                <label className="grid min-w-0 gap-1">Quote ref and revision
                  <Input autoComplete="off" placeholder="e.g. Q24 R2" value={r.reference} onChange={e=>update(i,{reference:e.target.value})}/>
                </label>
                {r.recheck && <p className="amber sm:col-span-2" role="status">Entry changed. Check the references and re-enter this quote’s status, outcome and dates.</p>}
                <label className="grid min-w-0 gap-1">Quote status
                  <select className={field} value={r.status} onChange={e=>update(i,{status:e.target.value})}>
                    <option value="" disabled>Choose status</option>
                    {Object.entries(stages).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1">Our package
                  <select className={field} value={r.outcome} onChange={e=>update(i,{outcome:e.target.value})}>
                    {Object.entries(outcomes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1">Record checked
                  <Input type="date" max={today} value={r.day} onChange={e=>update(i,{day:e.target.value})}/>
                </label>
              </div>
              <details className="space-y-2">
                <summary className="cursor-pointer font-medium">Invitation, dates and revisions</summary>
                <p className="muted">Use the same invitation reference for revisions of one bid. Leave unknown dates blank. Only link a replacement confirmed by your records.</p>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {(r.status==="received" || r.status==="submitted") && <>
                    <label className="grid min-w-0 gap-1">Submitted on
                      <Input type="date" max={r.day || today} value={r.submitted_day}
                        onChange={e=>update(i,{submitted_day:e.target.value})}/>
                    </label>
                    {r.status==="received" && <label className="grid min-w-0 gap-1">Receipt confirmed on
                      <Input type="date" max={r.day || today} value={r.receipt_day}
                        onChange={e=>update(i,{receipt_day:e.target.value})}/>
                    </label>}
                    <label className="grid min-w-0 gap-1">Replaces quote
                      <select className={field} value={r.replaces} onChange={e=>update(i,{replaces:e.target.value})}>
                        <option value="">No confirmed replacement</option>
                        {rows.map((prior,j)=>i!==j && sameInvitation(r,prior) && prior.reference.trim() &&
                          (prior.status==="submitted" || prior.status==="received") &&
                          <option key={j} value={prior.reference}>{prior.reference}</option>)}
                      </select>
                    </label>
                  </>}
                </div>
              </details>
              <TimingFields row={r} change={patch=>update(i,patch)}/>
            </fieldset>
          ))}
          <p className="muted">Only use a documented outcome for a decision on our package. A main award or a receipt alone leaves it unknown.</p>
          {attempted && issue && <p role="alert" className="amber">{issue}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={()=>{setRows([...rows,blank(rows.at(-1)?.trade ?? trade)]);setAttempted(false)}}>
              <Plus/> Add bidder or revision
            </Button>
            <Button size="sm" onClick={()=>{setAttempted(true);setShow(!!review)}}>Check awards</Button>
          </div>
        </>
      )}
    </section>
  );
}

export function TenderComparison(props:Props) {
  const [open,setOpen]=useState(false);
  return open ? <Comparison {...props} close={()=>setOpen(false)}/> :
    <Button className="my-2" size="sm" variant="outline" onClick={()=>setOpen(true)}>
      <Scale/> Compare tenders
    </Button>;
}
