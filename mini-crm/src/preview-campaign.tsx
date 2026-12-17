import { useState } from "react";
import { reviewCampaign } from "../../mcp/campaign-review.js";
import { followUpAdvice } from "../../src/attemptReview.js";
import {channelLabels, type Channels} from "./team-focus";

const labels = ["Proposal","Creation","Audience","Enrolment","Launch"];
const stages = ["proposal","creation","audience","enrolment","launch"];
const scenarios = [
  ["pending","Follow-up still queued"],
  ["confirmed","Follow-ups stopped"],
  ["missing","Missing confirmation"],
  ["late","Message sent after a stop"],
  ["running","Campaign running despite its draft name"],
  ["revoked","Launch decision revoked"],
];

// Fixture lives entirely in the offline preview. Each selection supplies a
// fresh example to the same private reader as the agent. No provider actions.
function sample(alder:boolean,example:string,channels:Channels) {
  const now=Date.now();
  const at=(minutes:number)=>new Date(now+minutes*60000).toISOString();
  const proposal={
    workspace_id:alder?"20000000-0000-4000-8000-000000000001":"20000000-0000-4000-8000-000000000002",
    provider_workspace_id:alder?"alder-sequence":"birch-sequence",
    proposal_id:"example",proposal_revision:"one",
  };
  const audience={campaign_id:"same-local-id",audience_revision:"two"};
  const scope={...proposal,...audience,operator_id:"example-reviewer"};
  const routes=[
    {system:"campaign",account_id:proposal.provider_workspace_id},
    {system:"mail",account_id:"sample-mail"},
    ...(alder ? [{system:"crm",account_id:"sample-crm"}] : []),
  ];
  const member={...scope,recipient_id:"sample-buyer"};
  const timing={checked_at:at(-1),valid_until:at(10)};
  const expected={...scope,stop_scope:{recipients:[member.recipient_id],routes}};
  const decisions=stages.map((stage,index)=>({
    ...proposal,stage,...(index===1 && {campaign_id:audience.campaign_id}),...(index>=2 && audience),
    decision_id:stage,reviewer_id:"example-owner",reviewer_verified:true,
    verdict:example==="revoked" && stage==="launch"?"revoked":"approved",
    decided_at:at(-20),valid_until:at(10),
  }));
  const readbacks=routes.map((route,index)=>({
    ...member,...route,...timing,state:"blocked",history_complete:true,
    pending_steps:example==="pending" && index===1?1:0,last_sent_at:at(example==="late" && index===1?-3:-12),
  }));
  const events=[{...member,event_id:"signal",reason:alder?"opt_out":"reply",occurred_at:at(-5)}];
  return reviewCampaign(expected,{
    ...scope,...timing,state:"checked",manual_only:true,history_complete:true,
    owner_verified:true,sender_verified:true,stops_verified:true,decisions,holds:[],
    provider_state:example==="running"?"running":"paused",
    stop_history:{...scope,...timing,events,readbacks:example==="missing"?readbacks.slice(1):readbacks},
  },{workspace_id:proposal.workspace_id,channels});
}

export function CampaignExample({alder,channels}:{alder:boolean;channels:Channels}) {
  const [example,choose]=useState(alder?"pending":"missing");
  const result=sample(alder,example,channels);
  const stops="stops" in result ? result.stops : null;
  if (!stops || !result.decisions) return <p role="alert">Campaign checks unavailable.</p>;
  const decisions:Record<string,string>=result.decisions;
  return (
    <section aria-label="Campaign review" className="border rounded-xl p-4 space-y-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2 items-center">
        <h2 className="font-semibold">Campaign review · Offline example</h2>
        <select aria-label="Campaign example" className="field min-w-0 max-w-full"
          value={example} onChange={e=>choose(e.target.value)}>
          {scenarios.map(([key,title])=><option value={key} key={key}>{title}</option>)}
        </select>
      </div>
      <div className="space-y-2" role="status">
        <strong className="bad">Contact on hold · {result.holds.includes("opt_out")?"Opt-out recorded":"Reply received"}</strong>
        <p>Campaign named “Draft” · {result.provider_state==="running"?"Running":"Paused"}</p>
        <p>Team campaign rule · {channelLabels[channels.campaign]}</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {stages.map((stage,i)=><div key={stage} className="rounded-md bg-muted px-2 py-1">
            {labels[i]}<b className="block capitalize">{decisions[stage] ?? "Missing"}</b>
          </div>)}
        </div>
        <p>{stops.observed_readbacks} of {stops.expected_readbacks} checks returned · {alder?"Campaign, mail and CRM":"Campaign and mail"}</p>
        {result.holds.includes("pending_approach") && <p className="amber">A follow-up is still queued. Check the queue with the sender.</p>}
        {stops.issues?.includes("missing_readback") && <p className="amber">Missing campaign confirmation. Check that future steps have stopped.</p>}
        {result.holds.includes("send_after_stop") && <p className="bad">{followUpAdvice.send_after_stop}</p>}
        {result.provider_state==="running" && <p className="amber">{followUpAdvice.parallel_sequence}</p>}
        {stops.state==="checked" && result.provider_state==="paused" && <p>All follow-ups stopped for this recipient. The contact hold remains in place.</p>}
      </div>
      <p className="muted text-xs">These records are fictional. This review cannot approve an audience, enrol anyone or launch a campaign.</p>
    </section>
  );
}
