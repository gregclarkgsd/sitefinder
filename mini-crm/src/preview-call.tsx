import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { reviewCallCard } from "../../src/callCard.js";
import { quoteReview } from "../../src/quoteReview.js";
import { conversationOwnership } from "../../src/conversationOwner.js";
import { buyerProjects, callSummary } from "../../src/callHistory.js";
import { dealEvidence } from "../../src/dealEvidence.js";
import { displayDate } from "./projects";

type Card = {
  number_hold?: string;
  buyer: { name: string; job_title: string; direct_number: string | null; direct_number_access?: "withheld"; company: string; verified_at: string } | null;
  valid_until: string;
  submission_dates: { submitted_at: string; acknowledged_at: string | null } | null;
  price_access?: "withheld";
  revision_check?: {state:string;hold:string|null;advice:string};
  price: { amount: string; currency: string; submitted_at: string; acknowledged_at: string | null } | null;
};

function Ownership({alder}:{alder:boolean}) {
  const review = conversationOwnership("me", alder ? "me" : null, alder ? {
    state: "checked", owner_id: "colleague", version: "one",
    handover: {from_id:"colleague", to_id:"me", base_version:"one", accepted:null},
  } : {state:"not_configured"});
  return (
    <div className="border-t pt-2 space-y-1">
      <strong>Conversation owner</strong>
      {review.handover === "pending" ? <>
        <p>The task is yours. A colleague still owns the conversation.</p>
        <p className="amber">Handover pending. Confirm acceptance and check the current owner in the CRM before following up.</p>
      </> : <p>No CRM connected. Check who owns the conversation in your team records.</p>}
    </div>
  );
}

function AwardCheck({at}:{at:string}) {
  const subject = "main_contract";
  const review = dealEvidence({
    project_stage:{subject, outcome:"won", at:"2026-12-10T09:30:00Z"},
    project_status:{subject, outcome:"expected", at:"2026-12-11T11:00:00Z"},
  }, {subject, outcome:"disputed", at});
  const sourceNames: Record<string,string> = {
    project_stage:"Project stage", project_status:"Project status", phone_call:"Latest conversation",
  };
  const outcomes: Record<string,string> = {won:"Won", expected:"Expected", disputed:"Disputed"};
  return (
    <section className="rounded-md border p-2 space-y-1" aria-label="Appointment evidence">
      <strong>To check · Main contractor appointment</strong>
      {review.evidence.map(item => (
        <p key={item.source}>{sourceNames[item.source]} · {outcomes[item.outcome]} · {displayDate(item.at)}</p>
      ))}
      {review.conflicts.length>0 && <p className="amber">
        Ask the team for the client’s appointment notice. Keep the callback and check your package separately.
      </p>}
    </section>
  );
}

function History({alder}:{alder:boolean}) {
  // Fictional, already verified task associations in this example only.
  const summary = alder ? callSummary("checked", {
    calls: [
      {at:"2026-12-14T10:05:00Z",outcome:"no_answer"},
      {at:"2026-12-14T10:05:00Z",outcome:"voicemail"},
      {at:"2026-12-11T09:12:00Z",outcome:"voicemail"},
      {at:"2026-12-08T14:20:00Z",outcome:"spoke"},
      {at:"2026-12-12T15:00:00Z",outcome:"callback_agreed"},
    ],
    imported:[{at:"2025-11-18T08:10:00Z",outcome:"no_answer"}],
  }) : callSummary("not_configured", null);
  const selected = {
    site_id:"46", person_id:"alder-buyer",
    invitation:{board_id:"alder-tenders", bidder_id:"Phoenix"},
  };
  const jobs = alder ? buyerProjects(selected,[{
    row:{...selected, site_id:"52"}, index:1,
    site:{site_id:"52", project:"Old Library", site_status:"open", site_check_needed:false, review_required:true},
  }]) : null;
  const labels: Record<string,string> = {
    spoke:"Spoke", voicemail:"Voicemail", callback_agreed:"Callback agreed", no_answer:"No answer",
  };
  return (
    <section aria-label="Buyer history" className="space-y-2 border-t pt-2">
      <strong>Previous calls</strong>
      {summary.current ? <>
        <ul>
          {summary.current.map(({at,outcome},i) => (
            <li key={i}>{displayDate(at)} · {labels[outcome]} · {new Date(at).toISOString().slice(11,16)} UTC</li>
          ))}
        </ul>
        {summary.check_call_order && <p className="amber">
          Two calls share a timestamp. Check for duplicate records with the owner before counting attempts.
          Keep the agreed callback.
        </p>}
        {summary.latest_conversation && <AwardCheck at={summary.latest_conversation.at}/>}
        <details>
          <summary className="cursor-pointer">Imported history · {summary.imported?.length}</summary>
          {summary.imported?.map(({at,outcome}) => <p key={at}>{displayDate(at)} · {labels[outcome]}</p>)}
        </details>
      </> : <p>Call history unavailable. Check the team’s last conversation and agreed date.</p>}
      <strong className="block">Other projects for this buyer</strong>
      {jobs ? jobs.map(job => (
        <div key={job.site_id}>
          <p>{job.project} · CCS {job.site_id} · {job.status === "open" ? "Open" : "Check site"}</p>
          {job.review_required && <p className="amber">Review the other task with your team before any follow-up.</p>}
        </div>
      )) : <p>No verified task list. Check who handled earlier jobs.</p>}
    </section>
  );
}

function Timing({alder,card}:{alder:boolean;card:Card}) {
  // Separate examples from the fictional CRM and the contractor's own
  // tender notes. Neither schedule is a product default.
  const workspace=alder?"alder":"birch";
  const callback=alder?{window:"Late January"}:{day:"2027-01-27"};
  const due=alder?"2026-12-17":null;
  const policy={workspace_id:workspace,calendar_days:alder?14:7};
  const timing=quoteReview({workspace,policy,callback,due,held:true,submittedAt:card.submission_dates?.submitted_at});
  return (
    <div className="border-t pt-2 space-y-1">
      <strong>Agreed callback · {timing.day ? displayDate(timing.day) : callback.window}</strong>
      {due && <p>CRM task · {displayDate(due)} · Internal review only</p>}
      {card.number_hold ? <p>Keep this date on record. The contact restriction takes priority over the callback and the usual review interval.</p> : <>
      <p>{timing.basis==="confirm_window"
        ? "Confirm the date with the owner. Keep the existing task and leave the callback window open."
        : "The buyer asked to wait. Keep the promised date and check the contact hold with the owner."}</p>
      <p className="muted">{card.revision_check?.hold
        ? "The usual quote review interval is on hold. Keep the existing callback."
        : "Team rule · Review submitted quotes after "+policy.calendar_days+" calendar days. The callback takes priority."}</p>
      </>}
    </div>
  );
}

// Two independent examples from the fictional tender files. Access to the
// project or its site telephone number alone grants no access to this panel.
export function PreviewCall({alder, expires}: {alder:boolean; expires:number}) {
  const [card,setCard] = useState<Card | null>(null);
  const [failed,setFailed] = useState(false);
  const [example,setExample] = useState("full");
  // The fictional field permission ends before the folder example.
  const [until] = useState(()=>Math.min(expires,Date.now()+5*60000));
  useEffect(()=>{
    if (!card) return;
    const end=Date.parse(card.valid_until);
    const clear=()=>{setCard(null);setFailed(true)};
    const check=()=>{if (Date.now()>=end) clear()};
    const timer=window.setTimeout(clear,Math.max(0,end-Date.now()));
    document.addEventListener("visibilitychange",check);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",check);
    };
  },[card]);
  function show() {
    const team = alder ? "alder" : "birch";
    const scope = {
      workspace_id:team, provider_workspace_id:alder?"alder-crm":null, board_id:team+"-tenders",
      role:"admin", operator_id:team+"-admin", person_id:team+"-buyer", task_id:null,
      site_id:"46", bidder_id:alder?"Phoenix":"Dales", package_id:alder?"Decorating":"Roofing",
      invitation_id:team+"-invitation-46",
    };
    const version = {quote_id:"birch-return",revision_id:"two"};
    const grant = {...scope,authorised:true,checked_at:new Date().toISOString(),valid_until:new Date(expires).toISOString()};
    const number_hold=example==="optout" ? "opt_out" : example==="leaver" ? "leaver" : undefined;
    const full=example==="full" || !!number_hold;
    const call_fields={
      person:full ? "with_number" : "identity",
      submission:alder || example==="buyer" ? "none" : full ? "with_price" : "dates",
    };
    const result = reviewCallCard({...scope,submission:alder?null:version,call_fields,number_hold}, (kind:string,fields:string) =>
      kind==="person" ? {
        ...grant, valid_until:new Date(until).toISOString(),
        name:alder?"Robin Lee":"Alex Bell", job_title:alder?"Estimator":"Project QS",
        company:alder?"Phoenix Projects":"Dales Build", verified_at:"2026-12-09T12:00:00Z",
        ...(fields==="with_number" ? {direct_number:alder?null:"+442079460103"} : {direct_number_access:"withheld"}),
      } : {
        ...grant,...version,
        revision_state:example==="older" ? "superseded" : example==="limited" ? "unknown" : "current",
        ...(fields==="with_price" ? {amount:"18450.00", currency:"GBP"} : {price_access:"withheld"}),
        submitted_at:"2026-12-08T09:20:00Z", acknowledged_at:"2026-12-10T14:00:00Z",
      }, (details:Card) => { setCard(details); return true },()=>Date.now()<until);
    setFailed(result.state!=="review");
  }
  return (
    <div className="space-y-2">
      {!alder && <label className="grid gap-1">
        Fictional call card access
        <select className="field w-full min-w-0" value={example}
          onChange={e=>{setCard(null);setFailed(false);setExample(e.target.value)}}>
          <option value="full">Buyer and full quote</option>
          <option value="optout">Buyer opted out</option>
          <option value="leaver">Buyer reported to have left</option>
          <option value="limited">Buyer and submission dates</option>
          <option value="older">Superseded quote · dates only</option>
          <option value="buyer">Buyer details only</option>
        </select>
      </label>}
      <Button variant="outline" size="sm" aria-expanded={!!card}
        onClick={() => card ? setCard(null) : show()}>
        {card?"Hide call card":"Review call card"}
      </Button>
      {failed && <p role="alert">Reopen the project to check access.</p>}
      {card && (
        <section aria-label="Private call card" className="scroll-mt-24 space-y-2 rounded-md bg-muted p-3">
          <strong>Internal review · Contact on hold</strong>
          {card.number_hold && <p className="amber font-medium">
            {card.number_hold==="leaver"
              ? "Buyer reported to have left. Do not contact them. Check the new buyer with the team."
              : "Buyer opted out. Do not call or message them. Confirm the opt-out across all channels with the owner."}
          </p>}
          <Ownership alder={alder}/>
          {card.buyer && (
            <div>
              <p>{card.buyer.name} · {card.buyer.job_title} · {card.buyer.company}</p>
              <p>Direct number · {card.buyer.direct_number_access ? "Private" : card.buyer.direct_number ?? "Unverified"}</p>
              <small>Buyer record checked {displayDate(card.buyer.verified_at)}</small>
            </div>
          )}
          {card.submission_dates ? (
            <>
              {card.revision_check && <p className={card.revision_check.hold ? "amber font-medium" : "muted"}>
                {card.revision_check.advice}
              </p>}
              <p>Revision 2 · {card.price ? card.price.currency+" "+card.price.amount : "Price private"} · Submitted {displayDate(card.submission_dates.submitted_at)}</p>
              {card.submission_dates.acknowledged_at && <p>Receipt confirmed {displayDate(card.submission_dates.acknowledged_at)} · Package outcome unknown</p>}
              {!card.number_hold && <p>Check which email was received and reconcile the uncertain send before any follow-up.</p>}
            </>
          ) : <p>{alder ? "No verified submission. Check the reply and the estimator’s return deadline."
            : "Submission details unavailable. Confirm the return and receipt with estimating."}</p>}
          <Timing alder={alder} card={card}/>
          {card.buyer && <History alder={alder}/>}
        </section>
      )}
    </div>
  );
}
