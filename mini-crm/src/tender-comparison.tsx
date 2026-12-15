import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Plus, Scale, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayDate } from "./projects";
import { tenderComparison } from "../../src/tenderReview.js";

const stages = { pricing:"Pricing", submitted:"Submitted", received:"Receipt confirmed" };
const outcomes = {
  unknown:"Unknown", reported:"Reported only", disputed:"Disputed",
  confirmed_won:"Documented win", confirmed_lost:"Documented loss",
};
const field = "field w-full min-w-0 h-9";
const blank = (trade:string) => ({
  bidder:"", trade, reference:"", status:"", outcome:"unknown", day:"",
});
type Row = ReturnType<typeof blank>;
type Props = { today:string; listedAward?:string; trade?:string };

function Comparison({ today, listedAward, trade="", close }: Props & {close:()=>void}) {
  const [rows, setRows] = useState([blank(trade)]);
  const [source, setSource] = useState("");
  const [company, setCompany] = useState("");
  const [day, setDay] = useState("");
  const [show, setShow] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const {issue,review} = tenderComparison({
    listedAward:listedAward ?? null, today, rows, award:source ? {company,source,day} : null,
  });
  const update = (i:number, patch:Partial<Row>) =>
    setRows(rows.map((r,j)=>i===j ? {...r,...patch} : r));
  const reviewing = show && review;
  const top=useRef<HTMLElement>(null);
  useEffect(()=>{top.current?.scrollIntoView({block:"start"})},[show]);
  return (
    <section ref={top} spellCheck={false} className="my-3 rounded-lg border p-3 text-xs space-y-3" aria-label="Tender comparison">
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
              ? <p>Check the package buyer and buying deadline at {review.award_name}. A matching name still needs an identity check.</p>
              : <p className="amber">Main award unconfirmed. Check for a client notice or a new tender round.</p>}
          </div>
          {review.rows.map((r,i)=>(
            <article key={i} className="border-t pt-2 space-y-1 break-words">
              <b>{r.bidder} · {r.trade}</b>
              <p>{r.reference} · {stages[r.status]} · Checked {displayDate(r.day)}</p>
              <p>Our package · {outcomes[r.outcome]}</p>
              {r.comparison==="different" && <p className="amber">Different award name. Keep this bid private. Verify whether the appointed contractor still needs this trade.</p>}
              {r.comparison==="same" && <p>Same award name. Confirm the package decision separately.</p>}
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
              <Input autoComplete="off" value={company} onChange={e=>setCompany(e.target.value)}/>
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
                  onClick={()=>setRows(rows.filter((_,j)=>j!==i))}><X/> Remove</Button>}
              </div>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1">Bidder
                  <Input autoComplete="off" value={r.bidder} onChange={e=>update(i,{bidder:e.target.value})}/>
                </label>
                <label className="grid min-w-0 gap-1">Trade or scope
                  <Input autoComplete="off" value={r.trade} onChange={e=>update(i,{trade:e.target.value})}/>
                </label>
                <label className="grid min-w-0 gap-1">Quote ref and revision
                  <Input autoComplete="off" placeholder="e.g. Q24 R2" value={r.reference} onChange={e=>update(i,{reference:e.target.value})}/>
                </label>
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
