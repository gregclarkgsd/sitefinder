import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { correspondence, crmRecords } from "../../src/correspondence.js";
import { PreviewCall } from "./preview-call";
import type { Team } from "./projects";

const labels = { project:"CRM project", company:"CRM company", person:"CRM person",
  deal: "CRM deal", email: "Original email", folder: "Tender folder" };
type Channel = keyof typeof labels;
const fallback: Record<string, string> = {
  private: "Private to the mailbox owner",
  missing: "No verified link",
  ambiguous: "Several possible matches",
  not_configured: "Not connected",
  stale: "Check access again",
  denied: "Access withdrawn. Check with the mailbox owner.",
};

// Fictional source records, confined to the offline bundle. No URI, mail
// client, storage, contact update or cross-workspace cache.
function Example({team, role, site}: {team: string; role: string; site: string}) {
  const [opened, setOpened] = useState<Channel | null>(null);
  const alder = team === "alder";
  const provider = alder ? "Gmail" : "Outlook";
  const bidder = site === "44" ? (alder ? "Greenbank Build" : "Northern Structures")
    : alder ? "Phoenix Projects" : "Dales Build";
  const trade = alder ? "Decorating" : "Roofing";
  const [account,chooseAccount]=useState("estimating");
  const [checked]=useState(()=>Date.now());
  const expires=checked+15*60000;
  const [{selection,records}]=useState(()=>{
    const selection = {
      workspace_id:team, role, operator_id:team+"-"+role, site_id:site, task_id:null,
      provider_workspace_id:alder ? "alder-crm" : null, board_id:team+"-tenders",
      invitation_id:team+"-invitation-"+site, bidder_id:bidder.split(" ")[0], package_id:trade,
      mailbox:{provider:provider.toLowerCase(), account_id:team+"-"+role+"-mail"},
    };
    if (!alder || site!=="46") return {selection,records:null};
    const {mailbox,...task}=selection;
    const context={...task,crm_workspace_id:"alder-crm",person_id:"alder-buyer"};
    const links={
      project:{record_id:"wharf",revision_id:"one"},
      company:{record_id:"phoenix-projects",revision_id:"three"},
      person:{record_id:"alder-estimator",revision_id:"two"},
    };
    const lifetime={checked_at:new Date(checked).toISOString(),valid_until:new Date(expires).toISOString()};
    const records=crmRecords({...context,...lifetime,links},(channel:keyof typeof links)=>{
      const target={...context,channel};
      if (role!=="admin" && channel==="person") return {...target,state:"private"};
      return {...target,...lifetime,state:"checked",
        matches:[{...target,...links[channel],authorised:true,unique_scope:true}]};
    }, record=>{setOpened(record.channel);return true});
    return {selection,records};
  });
  const review=useMemo(()=>correspondence(selection,(channel:Channel)=>{
    const scope={...selection,channel};
    if (channel==="email") {
      if (role==="viewer") return {...scope,state:"private"};
      if (account==="denied") return {...scope,state:"denied"};
      if (account==="other") scope.mailbox={...selection.mailbox,account_id:team+"-different-account"};
    }
    const record={...scope,record_id:site+"-"+channel,revision_id:"one",authorised:true,unique_scope:true};
    const matches=channel==="email" && account==="missing" ? [] : site==="46" ? [record] :
      channel==="email" ? [record,{...record,record_id:"another"}] : [];
    return {...scope,state:"checked",matches,checked_at:new Date(checked).toISOString(),
      valid_until:new Date(expires).toISOString()};
  },record=>{setOpened(record.channel);return true}),[account,checked,expires,role,selection,site,team]);
  const [,refresh]=useState(0);
  const states={...review.states,...records?.states};
  useEffect(() => {
    const expire=()=>{if(Date.now()>=expires){setOpened(null);refresh(n=>n+1)}};
    const timer=setTimeout(expire,Math.max(0,expires-Date.now()));
    document.addEventListener("visibilitychange",expire);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",expire)};
  },[expires]);
  const body = {
    project: "New Wharf Studios · Greenwich · CCS 46. Check the linked tender before adding a follow-up.",
    company: "Phoenix Projects · Bidder for decorating. Confirm the main contract award separately.",
    person: "Robin Lee · Estimator at Phoenix Projects. Confirm who can appoint the decorating subcontractor.",
    deal: "Estimating is pricing the finishes package. Confirm the return date with the estimator.",
    email: alder
      ? "Please confirm which rooms are included in the decorating package before returning your price."
      : "Please confirm whether the returned roofing price includes the roof access works.",
    folder: alder ? "Invitation · Room finishes schedule · Drawing register" : "Invitation · Roof access plan · Returned quote",
  };
  return (
    <>
      <p>{bidder} · {trade} · Offline example</p>
      {role==="admin" && site==="46" && states.folder==="verified" && (
        <label className="grid gap-1">
          Fictional mailbox access · {provider}
          <select className="field min-w-0 w-full" aria-label="Fictional mailbox access" value={account}
            onChange={e=>{setOpened(null);chooseAccount(e.target.value)}}>
            <option value="estimating">Estimating inbox</option>
            <option value="other">Another signed-in account</option>
            <option value="denied">Access withdrawn</option>
            <option value="missing">Thread missing</option>
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(labels) as Channel[]).filter(channel=>Object.hasOwn(states,channel)).map(channel => states[channel] === "verified" ? (
          <Button key={channel} variant="outline" size="sm" aria-pressed={opened===channel}
            onClick={() => {
              const source=records && Object.hasOwn(records.states,channel) ? records : review;
              if (!source.open(channel)) { setOpened(null); refresh(n=>n+1) }
            }}>
            {labels[channel]}{channel==="email" && " · "+provider}
          </Button>
        ) : (
          <p key={channel} className="w-full text-sm muted">{labels[channel]} · {channel==="person" && states[channel]==="private"
            ? "Private to the record owner" : channel==="email" && account==="other" && states[channel]==="unavailable"
            ? "Wrong account. Check the estimating inbox before opening this thread." : fallback[states[channel]] ?? "Unavailable"}</p>
        ))}
      </div>
      {opened && states[opened]==="verified" && (
        <div role="status" className="rounded-md bg-muted p-3 space-y-1">
          <strong>{labels[opened]} · {opened==="email" ? provider+" · Estimating inbox" : bidder}</strong>
          <p>{body[opened]}</p>
        </div>
      )}
      {role==="admin" && site==="46" && states.folder==="verified" && (
        <PreviewCall alder={alder} expires={expires} />
      )}
      <p className="text-sm muted">Read only. Check the hold with your team before any contact. Search your own mailbox by reference and confirm the bidder and package.</p>
    </>
  );
}

export function previewCorrespondence(team:string, role:string): NonNullable<Team["previewCorrespondence"]> {
  return p => {
    if (p.Id!=="44" && p.Id!=="46") return;
    const expected = team==="alder" ? ["Greenbank Build","Phoenix Projects"] : ["Northern Structures","Dales Build"];
    if (p.MainContractor!==expected[p.Id==="44" ? 0 : 1]) return;
    return <Example key={[team,role,p.Id].join("-")} team={team} role={role} site={p.Id} />;
  };
}
