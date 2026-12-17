import { useEffect, useState } from "react";
import { londonDay } from "../../src/projectInbox.js";
import { Truck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supplyPlan, supplySteps } from "../../src/supplyPlan.js";
import { displayDate } from "./projects";

const blank={
  material:"", designer:"", installer:"", route:"unknown", purchaser:"", authority:false,
  precision:"unknown", from:"", through:"", basis:"estimate", lead:"",
  checked:"", valid:"", state:"current",
};
const orderLabels:Record<string,string>={
  passed:"All calculated dates have passed. Check the order and revised delivery urgently.",
  at_risk:"Earliest delivery at risk. Check what can still be supplied.",
  today:"Review today for the earliest delivery.",
  upcoming:"Allow time for internal approval before this window.",
};
const pair="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr))]";
const field="grid gap-1 min-w-0 content-start";
const range=(a:string,b:string)=>displayDate(a)+(b && b!==a?" – "+displayDate(b):"");

function SupplyForm({close}:{close:()=>void}) {
  const [today,setToday]=useState(()=>londonDay(Date.now()));
  useEffect(()=>{
    // UK calendar days switch at midnight UTC or one hour earlier in summer.
    const next=Date.parse(today)+86400000;
    const midnight=londonDay(next-3600000)===today?next:next-3600000;
    const update=()=>setToday(londonDay(Date.now()));
    const timer=window.setTimeout(update,Math.max(0,midnight-Date.now()+10));
    document.addEventListener("visibilitychange",update);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",update)};
  },[today]);
  const [data,set]=useState(blank);
  const [error,warn]=useState("");
  const [review,show]=useState<{day:string;plan:ReturnType<typeof supplyPlan>}|null>(null);
  const result=review?.day===today?review.plan:null;
  const {material,designer,installer,route,purchaser,authority,precision,from,through,basis,lead,checked,valid,state}=data;
  const company=route==="installer"?installer:route==="direct"?purchaser:"";
  function change(key:keyof typeof blank,value:string|boolean) {
    warn("");show(null);
    if (key==="material" && material && material!==value) {
      set({...blank,material:String(value)});
      return;
    }
    const next={...data,[key]:value};
    if (["route","installer","designer"].includes(key)) {
      next.authority=false;
      next.purchaser="";
    }
    if (key==="purchaser") next.authority=false;
    if (["basis","from","through","installer","purchaser","route"].includes(key)) next.lead="";
    if (key==="precision") Object.assign(next,{from:"",through:"",lead:"",basis:"estimate"});
    if (key==="checked") next.valid="";
    if (key==="state") next.authority=false;
    set(next);
  }
  function input(key:keyof typeof blank,title:string,type="text",max?:string) {
    return <label className={field}>{title}
      <Input type={type} max={max} maxLength={100} autoComplete="off" value={String(data[key])}
        onChange={e=>change(key,e.target.value)}/>
    </label>;
  }
  function choice(key:keyof typeof blank,title:string,options:Record<string,string>) {
    return <label className={field}>{title}
      <select className="field min-w-0 w-full h-9" aria-label={title} value={String(data[key])}
        onChange={e=>change(key,e.target.value)}>
        {Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </label>;
  }
  function compare() {
    if(!material.trim() || !checked) return warn("Enter the supply package and the day you checked the records.");
    if(precision==="range" && (!through || through<from))
      return warn("Enter both delivery dates in order.");
    if(lead && !/^\d+$/.test(lead)) return warn("Use whole calendar days or leave lead time blank.");
    try {
      const day=londonDay(Date.now());
      setToday(day);
      show({day,plan:supplyPlan({
        checked,valid_through:valid || null,state,
        designer:designer.trim() || null,installer:installer.trim() || null,route,
        purchaser:company.trim() || null,
        delivery:precision==="unknown"?null:{from,through:through || null,basis,lead_days:lead?Number(lead):null},
      },authority,day)});
    } catch {
      warn("Check company labels, dates, validity and lead time. Use 2027-Q2 for a quarter.");
    }
  }
  const order=result?.order_review;
  return <section aria-label="Supply enquiry" className="my-3 grid gap-3 p-3 border rounded-lg text-sm">
    <div className="flex items-center justify-between gap-2">
      <strong>Supply enquiry</strong>
      <Button size="xs" variant="outline" onClick={close}>Close supply review</Button>
    </div>
    {result ? <>
      <div className="grid gap-1 break-words">
        <strong>{material}</strong>
        <p>Designer referral · {designer.trim() || "Unknown"}</p>
        <p>Appointed installer · {installer.trim() || "Unknown"}</p>
        <p>Purchaser · {company.trim() || "Unknown"} · {result.buyer_verified?"Authority checked manually":"Verify authority"}</p>
        <p>Delivery · {precision==="unknown"?"Unknown":(precision==="quarter"?from:range(from,through))+
          (basis==="written"?" · In writing":" · Estimate")}</p>
        <p className="muted">Checked {displayDate(checked)} · {valid?"Valid through "+displayDate(valid):"Validity unknown"}</p>
      </div>
      <div role="status" className="rounded-md bg-muted p-3 grid gap-1">
        <strong>Next internal check</strong>
        <p>{result.action}</p>
        {result.next!==result.timing && !order && <p>{supplySteps[result.timing as keyof typeof supplySteps]}</p>}
        {order && <>
          <strong className="mt-1">Order planning · {range(order.from,order.through)}</strong>
          <p>Delivery less {Number(lead)} calendar {Number(lead)===1?"day":"days"}. Each date assumes the corresponding delivery date.</p>
          <p className={order.state==="upcoming"?"":"amber"}>{orderLabels[order.state]}</p>
        </>}
      </div>
      <Button size="sm" variant="outline" onClick={()=>show(null)}>Edit supply details</Button>
    </> : <>
      <p className="muted">Use company labels from the current specification and supply records. Leave unknowns blank.</p>
      {review && <p role="status">The day changed. Check the dates again.</p>}
      {input("material","Supply package")}
      {material.trim() && <>
        <p className="muted text-xs">Changing the supply package clears the details below.</p>
        <div className={pair}>
          {input("designer","Designer or referrer")}
          {input("installer","Appointed installer")}
        </div>
        {choice("route","Who places the order?",{
          unknown:"Still to confirm",installer:"Appointed installer",direct:"Separate purchaser",
        })}
        {route==="direct" && input("purchaser","Purchasing company")}
        {company.trim() && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={authority} onChange={e=>change("authority",e.target.checked)}/>
          I checked the buyer’s employment at {company}, role on this job and authority to buy this package.
        </label>}
        {choice("precision","Required delivery",{
          unknown:"Unknown",quarter:"Quarter",day:"One day",range:"Date range",
        })}
        {precision!=="unknown" && <>
          <div className={pair}>
            {precision==="quarter"?input("from","Delivery quarter (2027-Q2)"):
              input("from",precision==="day"?"Delivery date":"Earliest delivery","date")}
            {precision==="range" && input("through","Latest delivery","date")}
          </div>
          {choice("basis","Delivery evidence",{estimate:"Estimate or report",written:"Written delivery requirement"})}
          {precision!=="quarter" && basis==="written" && <>
            {input("lead","Order to delivery (calendar days)")}
            <p className="muted text-xs">Include approvals and closures. Leave blank if only working days are known.</p>
          </>}
        </>}
        <div className={pair}>
          {input("checked","Records checked","date",today)}
          {input("valid","Evidence valid through","date")}
        </div>
        {choice("state","Source agreement",{current:"Records agree",disputed:"Conflict to resolve"})}
        {error && <p role="alert" className="amber">{error}</p>}
        <Button size="sm" onClick={compare}>Review supply plan</Button>
      </>}
    </>}
    <small className="muted">Private planning only. Keep the enquiry in the original system. Closing clears this review. No contact or order is authorised.</small>
  </section>;
}

export function SupplyReview() {
  const [open,toggle]=useState(false);
  return open?<SupplyForm close={()=>toggle(false)}/>:
    <Button size="sm" className="my-2" variant="outline" onClick={()=>toggle(true)}>
      <Truck/> Review supply enquiry
    </Button>;
}
