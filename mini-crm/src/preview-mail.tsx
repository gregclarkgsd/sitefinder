import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { personalEnquiry } from "../../src/personalEnquiry.js";
import { demoRegister } from "../../src/demoRegister.js";
import type { Detail, Enquiry } from "./projects";

const options = {
  reviewed: "Manager reviewed",
  needs_review: "Waiting for the manager",
  wrong_account: "Different mailbox selected",
  denied: "Mailbox access withdrawn",
  held: "Buyer opted out",
  stale: "Review expired",
};
type Scenario = keyof typeof options;

const blocked: Record<string,string> = {
  held: "Do not contact. The buyer opted out. Keep the block on every job.",
  needs_review: "The manager must review this recipient and draft first.",
  wrong_account: "Wrong mailbox. Check the sender account before preparing a new email.",
  denied: "Mailbox access withdrawn. Check with the account owner.",
  stale: "Review expired. Check the project and request a fresh review.",
  unavailable: "The current project, contact or account could not be verified.",
};

// Fictional approval for one package only. No address comes from a site
// manager, a search result, user input or an MCP response.
function example(project: Detail, draft: Enquiry, scenario: Scenario) {
  const current = demoRegister("alder","admin");
  const scope = { workspace_id:"alder", operator_id:"alder-admin", role:"admin",
    provider:"gmail", account_id:"alder-demo-inbox" };
  const expected = { ...scope, site_id:"42", contractor_id:"100", package_id:"finishes",
    trade:"Decorating", project_name:"Alder Mill", contractor_name:"Greenbank Build",
    site_checked_at:project.SiteDetailsCheckedAt, person_id:"buyer-42", review:"manager_review",
    from:"estimating@alder.example.test", to:"buying@greenbank.example.test", ...draft };
  const start=Date.now();
  const review=personalEnquiry(expected,
    ()=>({...scope,project,focus:current.shortlistProfile.focus}),
    ()=>scenario!=="reviewed" ? {...expected,state:scenario} : ({
      ...expected,state:"reviewed",revision:"demo-v1",owner_id:scope.operator_id,reviewer_id:"alder-manager",
      checked_at:new Date(start).toISOString(),valid_until:new Date(start+15*60000).toISOString(),
      sender_authorised:true,recipient_verified:true,history:"checked",campaign:"clear",contact_holds:[],
    }));
  return {review,from:expected.from,to:expected.to};
}

function CheckedMail({project,draft,scenario}:{project:Detail;draft:Enquiry;scenario:Scenario}) {
  const [{review,from,to}]=useState(()=>example(project,draft,scenario));
  const [confirmed,confirm]=useState(false);
  const [notice,report]=useState("");
  const [busy,copying]=useState(false);
  const [,refresh]=useState(0);
  useEffect(()=>{
    const until=review.expires;
    if(!until) return;
    function check(){
      if(review.state!=="ready"){confirm(false);refresh(n=>n+1)}
    }
    const timer=setTimeout(check,Math.max(0,until-Date.now()));
    document.addEventListener("visibilitychange",check);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",check)};
  },[review]);
  if(review.state!=="ready")return <p role="status">{blocked[review.state]}</p>;
  async function copy(kind:"address"|"draft"){
    if(!confirmed || busy)return;
    copying(true);
    try {
      const result=await review.copy(kind,from,async(value:string)=>{
        await navigator.clipboard.writeText(value);
        return true;
      });
      if(result)report((kind==="address"?"Address":"Subject and draft")+" copied. Nothing sent.");
    } catch {
      report("Clipboard unavailable. Select and copy the text here.");
    } finally {copying(false)}
  }
  return <>
    <dl className="text-sm grid gap-1 my-0">
      <dt>Expected sender</dt>
      <dd className="break-all">{from}</dd>
      <dt className="mt-1">To</dt>
      <dd className="break-all select-all">{to}</dd>
    </dl>
    <div className="rounded-md bg-muted p-3 space-y-2 text-sm">
      <strong>{draft.subject}</strong>
      <p className="whitespace-pre-line">{draft.body}</p>
    </div>
    <label className="flex gap-2 items-start text-sm">
      <input type="checkbox" className="mt-1" checked={confirmed}
        onChange={event=>{confirm(event.target.checked);report("")}} />
      I checked the From account against the expected sender.
    </label>
    <div className="flex gap-2 flex-wrap">
      <Button variant="outline" size="sm" disabled={!confirmed||busy} onClick={()=>copy("address")}>
        <Copy /> Copy address
      </Button>
      <Button variant="outline" size="sm" disabled={!confirmed||busy} onClick={()=>copy("draft")}>
        <Copy /> Copy draft
      </Button>
    </div>
    <small role="status">{notice||"Copying does not send an email or record contact."}</small>
  </>;
}

export function PreviewMail({project,draft}:{project:Detail;draft:Enquiry}) {
  const [scenario,select]=useState<Scenario>("reviewed");
  return <section aria-label="New email" className="grid gap-3 min-w-0">
    <strong>New email · Fictional example</strong>
    <p className="text-sm muted">For a reply, open the original thread in your mailbox instead.</p>
    <label className="grid gap-1 text-sm">
      Example review
      <select className="field min-w-0 w-full" value={scenario} onChange={e=>select(e.target.value as Scenario)}>
        {Object.entries(options).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <CheckedMail key={scenario} project={project} draft={draft} scenario={scenario} />
  </section>;
}
