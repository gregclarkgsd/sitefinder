import { useState } from "react";
import { Button } from "@/components/ui/button";
import { focusFor } from "../../src/teamFocus.js";
import { pursuitReview, pursuitSignal } from "../../src/pursuitReview.js";
import { FitEvidence, qualificationFields, type TeamFocus } from "./team-focus";
import type { Project } from "./projects";

const initial = { stage: "unknown", scope: "unknown", owner: "unknown",
  capacity: "unknown", value: "unknown", record: "unknown" };

export function PursuitReview({ project, focus }: { project: Project; focus: TeamFocus }) {
  const [open, show] = useState(false);
  const [answers, edit] = useState(initial);
  const rule = focus.qualification;
  if (!rule) return null;
  const result = pursuitReview(focus, pursuitSignal(project, focus), answers);
  function field(key: keyof typeof initial, label: string, choices: Record<string, string>) {
    return (
      <label className="grid gap-1 min-w-0">
        {label}
        <select className="field w-full min-w-0 h-10" aria-label={label} value={answers[key]}
          onChange={e => {
            // Never carry evidence between a listing, a new invitation or a revision.
            const clear = key === "stage" || key === "scope";
            edit({ ...(clear ? initial : answers), stage: answers.stage, [key]: e.target.value });
          }}>
          <option value="unknown">Unverified</option>
          {Object.entries(choices).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
    );
  }
  return (
    <section aria-label="Opportunity fit" className="my-3 rounded-lg border p-3 text-sm space-y-3">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <strong>Opportunity fit</strong>
        <Button variant="outline" size="sm" aria-expanded={open}
          onClick={() => { edit(initial); show(!open); }}>
          {open ? "Close fit check" : "Check opportunity fit"}
        </Button>
      </div>
      {open && <>
        <div>
          <b>{qualificationFields.reviewer.options[rule.reviewer]}</b>
          {" · "}{qualificationFields.before_invitation.options[rule.before_invitation]}
          <FitEvidence result={focusFor(project, focus)} />
        </div>
        <p className="muted">Manual review only. Closing clears your answers. No record, task or contact is authorised.</p>
        {field("stage", "What did you receive?", { listing: "Project listing only", reply: "Reply or unconfirmed enquiry",
          invitation: "Confirmed invitation to price", revision: "Revision or addendum" })}
        {field("scope", "Bidder, package and invitation round", { confirmed: "Confirmed together", conflict: "Different or disputed" })}
        {field("owner", "Owner and contact restrictions", { clear: "Owner verified, no holds", hold: "Restriction or commitment" })}
        {field("capacity", "Estimating and delivery capacity", { available: "Available", full: "No capacity" })}
        {rule.value_rule === "private_minimum" && <>
          <p className="muted">Compare the package alone with the private minimum. Check currency and pricing basis. Leave unknown figures unverified.</p>
          {field("value", "Package estimate", { meets: "Meets the minimum", below: "Below the minimum" })}
        </>}
        {focus.crm === "external" ? <>
          <p className="muted">Check the exact CCS site ID and related project. Match tasks, leads and deals by bidder and scope. Preserve existing fields.</p>
          {field("record", "Current CRM match", { none: "Checked, no match", project: "Project only", task: "Linked task",
            lead: "Existing lead", deal: "Deal for this invitation", conflict: "Conflicting or partial", denied: "Access unavailable" })}
        </> : focus.crm === "not_configured" && field("record", "Team register and board", {
          none: "Checked, no match", task: "Linked task", tender: "Tender for this invitation", conflict: "Conflicting or partial",
        })}
        <div role="status" className="rounded-lg bg-muted/50 space-y-1 p-3">
          <strong>{result.heading}</strong>
          <ul className="list-disc pl-4 space-y-1">
            {result.reasons.map((reason: string) => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      </>}
    </section>
  );
}
