import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { correspondence } from "../../src/correspondence.js";
import { PreviewCall } from "./preview-call";
import type { Team } from "./projects";

const labels = { deal: "CRM deal", email: "Original email", folder: "Tender folder" };
type Channel = keyof typeof labels;
const fallback: Record<string, string> = {
  private: "Private to the mailbox owner",
  missing: "No verified link",
  ambiguous: "Several possible matches",
  not_configured: "Not connected",
  stale: "Check access again",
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
  const [{review,expires}] = useState(() => {
    const selection = {
      workspace_id:team, role, operator_id:team+"-"+role, site_id:site, task_id:null,
      provider_workspace_id:alder ? "alder-crm" : null, board_id:team+"-tenders",
      invitation_id:team+"-invitation-"+site, bidder_id:bidder.split(" ")[0], package_id:trade,
      mailbox:{provider:provider.toLowerCase(), account_id:team+"-"+role+"-mail"},
    };
    const checked = Date.now();
    const expires = checked+15*60000;
    const review = correspondence(selection, (channel: Channel) => {
      const scope = {...selection,channel};
      if (channel === "email" && role === "viewer") return {...scope,state:"private"};
      const record = {...scope,record_id:site+"-"+channel, revision_id:"one",authorised:true,unique_scope:true};
      const matches = site === "46" ? [record] : channel === "email"
        ? [record,{...record,record_id:"another"}] : [];
      return {...scope,state:"checked",matches,checked_at:new Date(checked).toISOString(),
        valid_until:new Date(expires).toISOString()};
    }, record => {
      setOpened(record.channel);
      return true;
    });
    return {review,expires};
  });
  const [states, setStates] = useState(() => review.states);
  useEffect(() => {
    const expire = () => { setOpened(null); setStates(review.states) };
    const timer = setTimeout(expire, Math.max(0,expires-Date.now()));
    return () => clearTimeout(timer);
  }, [review,expires]);
  const body = {
    deal: "Estimating is pricing the finishes package. Confirm the return date with the estimator.",
    email: alder
      ? "Please confirm which rooms are included in the decorating package before returning your price."
      : "Please confirm whether the returned roofing price includes the roof access works.",
    folder: alder ? "Invitation · Room finishes schedule · Drawing register" : "Invitation · Roof access plan · Returned quote",
  };
  return (
    <>
      <p>{bidder} · {trade} · Offline example</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(labels) as Channel[]).map(channel => states[channel] === "verified" ? (
          <Button key={channel} variant="outline" size="sm" aria-pressed={opened===channel}
            onClick={() => { if (!review.open(channel)) { setOpened(null); setStates(review.states) } }}>
            {labels[channel]}{channel==="email" && " · "+provider}
          </Button>
        ) : (
          <p key={channel} className="w-full text-sm muted">{labels[channel]} · {fallback[states[channel]] ?? "Unavailable"}</p>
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
