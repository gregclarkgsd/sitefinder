import { useState } from "react";
import { Button } from "@/components/ui/button";
import { disputedPackAdvice, intakeAdvice } from "../../src/intakeAdvice.js";
import type { TeamFocus } from "./team-focus";
import { ClientBid } from "./client-bid";

const choices = {
  route: {
    unknown: "Route unconfirmed", mailbox: "Mailbox", alias: "Alias", group: "Group",
    shared: "Shared mailbox", forwarded: "Forwarded copy", portal: "Portal", referral: "Referral",
  },
  owner: {
    unknown: "Owner unconfirmed", confirmed: "Current intake owner verified",
    changed: "Owner changed or disputed",
  },
  kind: {
    unknown: "Kind unconfirmed", invitation: "Invitation", revision: "Revised pack", addendum: "Addendum",
  },
  version: {
    unknown: "Version unconfirmed", confirmed: "Pack and earlier versions checked",
    conflict: "Conflicting versions", earlier: "Earlier pack disputed",
  },
  scope: {
    unknown: "Match unconfirmed", matched: "All four match", different: "One or more differ",
  },
  board: {
    unknown: "Incomplete or unchecked", recorded: "This pack is recorded", absent: "Checked, this pack is absent",
  },
  crm: {
    unknown: "CRM use unknown", external: "CRM in use", not_configured: "Team works without a CRM",
  },
  links: {
    unknown: "Links unconfirmed", confirmed: "All verified and unchanged",
    missing: "Missing record or link", changed: "Changed, shared or disputed link",
  },
  history: {
    unknown: "History missing or incomplete", recorded: "Owner recorded this exact pack",
    seen: "Seen or forwarded only", none: "Checked, no earlier copy", conflict: "Conflicting records",
  },
};

type Field = keyof typeof choices;
type Answers = { [K in Field]: keyof typeof choices[K] };
const fields = Object.keys(choices) as Field[];
const initial: Answers = {
  route: "unknown", owner: "unknown", kind: "unknown", version: "unknown",
  scope: "unknown", board: "unknown", crm: "unknown", links: "unknown", history: "unknown",
};

function IntakeCheck({ crm }: { crm: TeamFocus["crm"] }) {
  const [answers, setAnswers] = useState(initial);
  const { route, owner, kind, version, scope, board, links, history } = answers;
  const practice = crm === "unknown" ? answers.crm : crm;

  function choose(field: Field, value: string) {
    // Each answer applies only to the route, pack and records checked above it.
    const next = { ...answers, [field]: value };
    for (const key of fields.slice(fields.indexOf(field) + 1)) next[key] = "unknown";
    setAnswers(next);
  }

  function question(field: Field, label: string) {
    return (
      <label className="grid content-end gap-1 min-w-0">
        {label}
        <select className="field w-full min-w-0" autoComplete="off" aria-label={label} value={answers[field]}
          onChange={e => choose(field, e.target.value)}>
          {Object.entries(choices[field]).map(([value, text]) =>
            <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
    );
  }

  const missing = route === "unknown" ? "Verify how the enquiry reached this team."
    : owner !== "confirmed" ? "Confirm the current intake owner before relying on this route."
    : version === "conflict" ? "Ask the intake owner to reconcile the conflicting pack versions."
    : version === "earlier" ? disputedPackAdvice
    : version !== "confirmed" ? "Check the exact pack version against the original invitation."
    : practice === "unknown" ? "Confirm whether this team uses a CRM before checking the links."
    : null;
  const advice = missing ? { state: "hold", heading: "Check with the intake owner", detail: missing }
    : intakeAdvice({ kind, scope, board, links, history });

  return (
    <div className="grid gap-3 pt-3">
      <p>Manual check for one enquiry. Keep names, references, links and prices in the original systems.</p>
      <fieldset className="min-w-0 grid gap-2">
        <legend className="font-semibold mb-1">1. Confirm the route and owner</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {question("route", "Intake route")}
          {question("owner", "Intake owner")}
        </div>
        <p className="muted">Confirm the team and current route. Trace forwarded copies to their source. Check sending authority separately.</p>
      </fieldset>
      <fieldset className="min-w-0 grid gap-2 border-t">
        <legend className="font-semibold mb-1 pr-2">2. Match the invitation</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {question("kind", "Pack kind")}
          {question("version", "Pack version")}
          {question("scope", "Project, bidder, trade and invitation round")}
        </div>
        <p className="muted">Use the original references, even without a CCS site. A subject or sender alone cannot establish a match.</p>
      </fieldset>
      <fieldset className="min-w-0 grid gap-2 border-t">
        <legend className="font-semibold mb-1 pr-2">3. Check the board and pack history</legend>
        <p className="muted">
          Check this exact pack on the complete, current board. Verify the same tender and folder
          {practice === "external" ? " and the linked CRM deal."
            : practice === "not_configured" ? ". No CRM deal is required."
            : " and check whether a CRM deal is required."}
        </p>
        <div className={"grid gap-2 sm:grid-cols-2 " + (crm === "unknown" ? "" : "lg:grid-cols-3")}>
          {question("board", "Tender board")}
          {crm === "unknown" && question("crm", "CRM use")}
          {question("links", "Record links")}
          {question("history", "Pack history")}
        </div>
      </fieldset>
      <div role="status" className="rounded-md bg-muted p-3 space-y-1">
        <b className={advice.state === "hold" ? "amber" : ""}>{advice.heading}</b>
        <p>{advice.detail}</p>
      </div>
      <p className="muted">Closing clears your answers. This check reads no mail, forwards nothing and creates or updates no records.</p>
    </div>
  );
}

export function TenderIntake({ crm = "unknown",zone }: { crm?: TeamFocus["crm"]; zone?:string }) {
  const [open, toggle] = useState<"intake"|"bid"|null>(null);
  return (
    <div className="border-t px-3 py-2 text-xs">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" aria-expanded={open==="bid"} onClick={() => toggle(open==="bid"?null:"bid")}>
          {open==="bid" ? "Close bid review" : "Review client invitation"}
        </Button>
        <Button type="button" variant="outline" size="sm" aria-expanded={open==="intake"} onClick={() => toggle(open==="intake"?null:"intake")}>
          {open==="intake" ? "Close intake check" : "Check tender intake"}
        </Button>
      </div>
      {open==="intake" && <IntakeCheck crm={crm} />}
      {open==="bid" && <ClientBid zone={zone}/>}
    </div>
  );
}
