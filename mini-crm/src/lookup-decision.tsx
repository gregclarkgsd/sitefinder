import { useState } from "react";
import { BuyerScope } from "./buyer-evidence";
import type { Project } from "./projects";
import { lookupWithBuyer } from "../../src/buyerEvidence.js";
import { lookupDecision } from "../../src/lookupDecision.js";
import { researchSignals } from "../../src/companyResearch.js";
import { Button } from "@/components/ui/button";
import { displayDate } from "./projects";

type Finding = {
  id:string; name:string; title:string; foundAt:string; decision:string;
  company:string; domain:string; comparison:string; emailStatus:string; kind:string;
};
type Plan = {provider:string; maxCredits:number|null; projects:Project[]; crmConfigured:boolean};
const reasons: Record<string,string> = {
  buyer_hold:"Resolve the buyer restrictions before continuing.",
  investigation_open:"Resolve the open investigation.",
  check_employment:"Check dated evidence of current employment.",
  check_involvement:"Check this person’s involvement in the selected project.",
  check_authority:"Check buying authority for this trade package.",
  check_target:"Choose the provider and field.",
  check_identity:"Verify the person and current employer. Resolve any open investigation first.",
  contact_hold:"Resolve the exclusion or ownership hold. Do not try another provider.",
  crm_conflict:"Reconcile the conflicting CRM records with their owner.",
  pending:"Check the unfinished lookup before retrying.",
  check_restrictions:"Check the owner, exclusions and pending approaches.",
  protected:"Keep the verified CRM value. Do not overwrite it.",
  known:"Review the existing CRM field before paying again.",
  previous_result:"Check the existing result and its date first.",
  check_crm:"Check CRM access and current field history.",
  crm_denied:"CRM access denied. Ask the account owner to check the field.",
  crm_stale:"The CRM record is out of date. Check the current value.",
  check_team:"Check your team’s spreadsheet, contact list or other records for this field.",
  team_protected:"Keep the verified value in your team records. Do not overwrite it.",
  team_known:"Review the value already in your team records before paying again.",
  team_conflict:"Resolve conflicting team records with their owner.",
  team_denied:"Access to team records denied. Ask the owner to check this field.",
  team_stale:"Your team records are out of date. Check the current value.",
  previous_attempt:"Reconcile earlier attempts and charges for this field.",
  check_recorded:"Check the recorded email evidence first. A finding alone cannot establish a paid lookup.",
  check_history:"Check previous attempts across all provider accounts.",
  overlap:"Check the result of the Lusha search through Lemlist.",
  check_cost:"Confirm the cost of one lookup.",
  check_limit:"Set a proposed credit limit.",
  over_limit:"The expected cost exceeds your proposed limit.",
  check_balance:"Check the account’s remaining credits.",
  over_balance:"The account has too few credits.",
};
const labels: Record<string,string> = {
  hold:"Pause this lookup",reuse:"Review existing evidence",check:"Checks outstanding",
  approval_required:"Separate approval required",
};
const credits=(value:string)=>/^\d+$/.test(value) ? Number(value) : null;
const fieldClass="field min-w-0 w-full";
function Checks({person,provider,maxCredits,field,projects,crmConfigured}:Plan & {person:Finding;field:string}) {
  const [identity,setIdentity]=useState("uncertain");
  const [record,setRecord]=useState("unknown");
  const [restrictions,setRestrictions]=useState("unknown");
  const [history,setHistory]=useState("unknown");
  const [cost,setCost]=useState("");
  const [balance,setBalance]=useState("");
  const prior=researchSignals(person.comparison,person.emailStatus,person.kind);
  const priorEmail=field==="email" && prior.email_evidence;
  const overlap=history==="overlap";
  const lookup=lookupDecision({provider,maxCredits,field,identity,restrictions,
    ...(crmConfigured ? {crm:record} : {crm:"not_configured",team:record}),
    history:overlap ? "attempted" : history==="clear" && priorEmail ? "recorded" : history,
    overlap,credits:credits(cost),remaining:credits(balance)});
  if (person.decision==="rejected" || person.decision==="investigate")
    return <p role="status" className="amber">{person.decision==="rejected"
      ? "Rejected finding. Keep this person excluded from the lookup."
      : "Investigation open. Resolve the finding before considering a lookup."}</p>;
  return (
    <>
      <p className="break-words"><b>{person.name} · {person.title}</b><br/>
        Recorded {displayDate(person.foundAt)} · Prior CRM comparison · {person.comparison.replaceAll("_"," ")}
        {priorEmail && " · Email evidence on file"}</p>
      {!crmConfigured && <p className="muted">No CRM configured. Check your own contact list or spreadsheet for this {field==="phone" ? "phone number" : "email address"}.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <label className="grid gap-1 min-w-0">Person and employer
          <select className={fieldClass} value={identity} onChange={e=>setIdentity(e.target.value)}>
            <option value="uncertain">Unverified</option><option value="confirmed">Both checked</option>
          </select>
        </label>
        <label className="grid gap-1 min-w-0">Owner and exclusions
          <select className={fieldClass} value={restrictions} onChange={e=>setRestrictions(e.target.value)}>
            <option value="unknown">Unchecked</option><option value="held">Hold or disputed owner</option>
            <option value="checked">Owner checked, no holds</option>
          </select>
        </label>
        <label className="grid gap-1 min-w-0">{crmConfigured ? "Current CRM field" : "Field in team records"}
          <select className={fieldClass} value={record} onChange={e=>setRecord(e.target.value)}>
            <option value="unknown">Unknown</option>
            <option value="verified">Verified value</option>
            <option value="known">Value recorded</option><option value="missing">Checked and missing</option>
            <option value="conflict">Conflicting records</option><option value="denied">Access denied</option>
            <option value="stale">Out of date</option>
            {!crmConfigured && <option value="not_configured">Team keeps no contact records</option>}
          </select>
        </label>
        <label className="grid gap-1 min-w-0">Lookup history for this field
          <select className={fieldClass} value={history} onChange={e=>setHistory(e.target.value)}>
            <option value="unknown">Incomplete or unknown</option><option value="available">Existing result</option>
            <option value="attempted">Previously attempted</option><option value="pending">In progress or uncertain</option>
            <option value="overlap">Lemlist tried Lusha</option><option value="clear">All routes checked, no attempt</option>
          </select>
        </label>
        <label className="grid gap-1 min-w-0">Expected cost in credits
          <input className={fieldClass} autoComplete="off" inputMode="numeric" value={cost}
            onChange={e=>setCost(e.target.value)} placeholder="Unknown" />
        </label>
        <label className="grid gap-1 min-w-0">Account credits remaining
          <input className={fieldClass} autoComplete="off" inputMode="numeric" value={balance}
            onChange={e=>setBalance(e.target.value)} placeholder="Unknown" />
        </label>
      </div>
      <div className="rounded-md border p-3 min-w-0">
        <b>Buyer evidence for this lookup</b>
        <p>Enter the evidence here. Earlier drawer checks are private and temporary.</p>
        <BuyerScope candidate={person} projects={projects} crmConfigured={crmConfigured} summary={buyer=>{
          const result=lookupWithBuyer(buyer,lookup);
          return (
            <div role="status" className="rounded-md border bg-background p-3 space-y-1 break-words">
              <p className="text-xs muted">{person.name} · {field==="phone" ? "Direct phone" : "Work email"} · {provider==="lemlist"?"Lemlist":provider==="lusha"?"Lusha":"Apollo"}</p>
              <b className={result.state==="hold"?"amber":undefined}>{labels[result.state]}</b>
              {result.reasons.map(reason=><p key={reason}>{reasons[reason]}</p>)}
              {result.state==="approval_required" && <p>Verify these manual entries against the source records before requesting approval.</p>}
            </div>
          );
        }}/>
      </div>
    </>
  );
}

export function LookupDecision({rows,provider,maxCredits,projects,crmConfigured}:Plan & {rows:Finding[]}) {
  const [selected,choose]=useState("");
  const [field,setField]=useState("");
  const person=rows.find(r=>r.id===selected);
  if (!rows.length) return <p>Verify a person at this company before assessing a specific lookup.</p>;
  return (
    <section aria-label="Individual lookup check" className="grid gap-2 border-t pt-2">
      <b>Check one person · Manual review</b>
      <p className="muted">Use current records for one account. Includes findings hidden by filters. No provider is queried.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 min-w-0 flex-1 basis-52">Recorded finding
          <select className={fieldClass} value={selected} onChange={e=>{choose(e.target.value);setField("")}}>
            <option value="">Choose a person</option>
            {rows.map((r,i)=><option key={r.id} value={r.id}>{i+1}. {r.name} · {r.title} · {displayDate(r.foundAt)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 min-w-0">Requested field
          <select className={fieldClass} value={field} disabled={!person} onChange={e=>setField(e.target.value)}>
            <option value="">Choose a field</option><option value="email">Work email</option><option value="phone">Direct phone</option>
          </select>
        </label>
        {person && <Button size="sm" variant="outline" onClick={()=>{choose("");setField("")}}>Clear person</Button>}
      </div>
      {person && field && <Checks key={JSON.stringify([person.id,field,crmConfigured])} {...{person,field,provider,maxCredits,projects,crmConfigured}}/>}
    </section>
  );
}
