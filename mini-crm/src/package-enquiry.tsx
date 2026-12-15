import { useState } from "react";
import { Mail } from "lucide-react";
import { channelNeedsReview } from "../../src/teamFocus.js";
import { channelLabels, type TeamFocus } from "./team-focus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { assignmentHold, packageHold, siteCheckNeeded } from "../../src/projectInbox.js";
import {
  day,
  programme,
  type Team,
  type Detail,
  type Project,
} from "./projects";

type Context = {
  focus?: TeamFocus;
  workspace: Team;
  project: Project;
  detail: Detail | null;
  today: string;
  pendingUpdate: boolean;
  recheck: () => void;
  checking: boolean;
};

function hold({ project: p, detail, today, pendingUpdate, focus }: Context) {
  if (pendingUpdate) return "Refresh before drafting.";
  if (p.Contact?.referenceConflict || (p.Contact?.group === "none" && p.Contact.label !== "No contact logged"))
    return "Resolve the project reference and contact history first.";
  if (p.Contact?.group === "review") return "First contact on hold.";
  if (p.Contact?.group === "queued" || p.Contact?.queued)
    return "In the queue, not confirmed sent. Review the existing entry.";
  if (p.Contact?.group === "contacted")
    return "Check the last conversation before following up.";
  if (
    p.Contact?.group !== "none" ||
    p.Contact.contacted ||
    p.Contact.last ||
    p.Contact.next ||
    p.Contact.additionalAction
  )
    return "First contact on hold.";
  const reason = assignmentHold(p) || packageHold(p);
  if (reason) return reason;
  if (focus?.channels && !channelNeedsReview(focus.channels,"personal_email"))
    return focus.channels.personal_email==="disabled"
      ? "Personal email is disabled for this team." : "Check team policy before drafting an email.";
  if (focus && focus.mail!=="external")
    return focus.mail==="not_configured" ? "No team mailbox configured." : "Check the team’s mail setup.";
  if (
    !p.DiscoveredAfterBaseline ||
    !day(p.FirstSeenAt) ||
    Date.parse(p.FirstSeenAt!) > Date.now()
  )
    return "Confirm when this project was first seen.";
  if (!p.Name || !p.MainContractor || !p.LaId)
    return "Check the project, contractor and location first.";
  if (
    siteCheckNeeded(p) ||
    p.SiteClosed !== false ||
    !detail?.SiteDetailsAvailable ||
    detail.SiteClosed !== false ||
    detail.SiteDetailsCheckedAt !== p.SiteDetailsCheckedAt
  )
    return "Verify the current site details first.";
  if (
    !day(p.SiteEndDate) ||
    !["Upcoming", "In programme"].includes(programme(p, today))
  )
    return "Confirm the programme dates first.";
}

export function packageDraft(
  sender: string,
  project: Pick<Project, "Name" | "MainContractor" | "LaId">,
  scope: string,
  timing: boolean,
  includeCall = true,
) {
  return {
    subject:
      project.Name + " · " + scope + (timing ? " programme" : " enquiry"),
    body: [
      "Hello " + project.MainContractor + " team,",
      "Could you point me to the person buying the " +
        scope +
        " package at " +
        project.Name +
        " in " +
        project.LaId +
        "?",
      timing
        ? "When do you expect this work to start on site?" +
          (includeCall ? " Is there a good time to call before you choose a subcontractor?" : "")
        : "We’d like to quote. Are you still inviting prices? If so, when are they due and when do you expect the work to start on site?",
      "Many thanks,\n" + sender,
    ].join("\n\n"),
  };
}

export function PackageEnquiry(props: Context) {
  const { workspace, project } = props;
  const sample = workspace.sample;
  const [trade, setTrade] = useState(sample?.trade ?? "");
  const [timing, setTiming] = useState(false);
  const [captured, setCaptured] = useState(() => sample?.captured(project.Id));
  const [expanded, toggle] = useState(false);
  const [mail, reviewMail] = useState(false);
  if (props.checking)
    return <small role="status">Checking the project and team history…</small>;
  const reason = hold(props);
  if (reason) return <small className="muted">{reason}</small>;
  const scope = trade.trim();
  const channels=props.focus?.channels;
  const includeCall=!channels || channelNeedsReview(channels,"phone");
  const draft =
    captured ?? packageDraft(workspace.name, project, scope, timing, includeCall);
  const personal = !captured && project.Id === sample?.projectId && props.detail && sample.personalMail;
  if (!expanded)
    return (
      <Button
        size="sm"
        className="mt-3"
        variant="outline"
        onClick={() => {
          props.recheck();
          toggle(true);
        }}
      >
        <Mail /> Preview package enquiry
      </Button>
    );
  return (
    <section
      aria-label="Package enquiry"
      className="mt-3 grid gap-3 border rounded-lg p-3"
    >
      <strong>Package enquiry · Preview only</strong>
      {channels && <p>Personal email · {channelLabels[channels.personal_email]} required before any contact.</p>}
      {!mail && !captured && (
        <label className="grid gap-1">
          What do you need to know?
          <select
            className="field w-full"
            value={timing ? "timing" : "pricing"}
            onChange={(event) => setTiming(event.target.value === "timing")}
          >
            <option value="pricing">Who buys it and when to quote</option>
            <option value="timing">{includeCall ? "Start date and when to call back" : "Start date"}</option>
          </select>
        </label>
      )}
      {!captured && !sample && (
        <label>
          Trade or package
          <Input
            className="mt-1"
            maxLength={80}
            value={trade}
            onChange={(e) => setTrade(e.target.value)}
          />
        </label>
      )}
      {mail ? (personal && props.detail && personal(props.detail, draft)) : scope && (
        <>
          <b aria-live="polite">{draft.subject}</b>
          <p className="whitespace-pre-line">{draft.body}</p>
        </>
      )}
      {personal && !mail && (
        <Button size="sm" variant="outline" onClick={() => {
          props.recheck();
          reviewMail(true);
        }}>Check new email</Button>
      )}
      {mail ? null : sample && project.Id === sample.projectId ? (
        captured ? (
          <p role="status">
            Saved in the test inbox until reload. Nothing sent.
          </p>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              sample.capture(project.Id, draft);
              setCaptured(sample.captured(project.Id));
            }}
          >
            Save to test inbox
          </Button>
        )
      ) : (
        <small className="muted">
          No recipient selected. Nothing is saved or sent.
        </small>
      )}
      <Button size="sm" variant="ghost" onClick={() => { reviewMail(false); toggle(false); }}>
        Hide preview
      </Button>
    </section>
  );
}
