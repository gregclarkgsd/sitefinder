import { useState } from "react";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { contactIndex } from "../../src/projectInbox.js";
import { testEmail } from "../../src/attioComparison.js";
import type { Team } from "./projects";
import { packageDraft } from "./package-enquiry";

type Stage = "draft" | "saved" | "queued" | "reply" | "call" | "stop" | "stopAfterReply" | "stopAfterCall";

// Run the same contact classification as the register, with no actual project,
// recipient, provider or persistence. Both jobs share one fictional buyer.
function exampleHistory(stage: Stage) {
  const replied = stage === "reply" || stage === "stopAfterReply";
  const called = stage === "call" || stage === "stopAfterCall";
  const jobs = ["first", "other"];
  return contactIndex({
    projects: jobs.map((Id) => ({ Id, SiteClosed: false })),
    history: Object.fromEntries(
      jobs.map((id) => [id, { marker_email: testEmail }]),
    ),
    tracking: {},
    leads: stage === "queued"
      ? [{ project_id: "first", status: "queued", recipient_email: testEmail }]
      : [],
    communications: called
      ? [{
          project_id: "first",
          channel: "phone",
          direction: "outbound",
          status: "logged",
          occurred_at: new Date().toISOString(),
          recipient_email: testEmail,
        }]
      : replied
      ? [
          {
            project_id: "first",
            channel: "email",
            direction: "inbound",
            status: "received",
            occurred_at: new Date().toISOString(),
            sender_email: testEmail,
          },
        ]
      : [],
    suppressions:
      stage.startsWith("stop")
        ? [{ email: testEmail }]
        : [],
    ready: true,
  });
}

export function TestInbox({ team }: { team: Team }) {
  const [stage, setStage] = useState<Stage>("draft");
  const [timing, setTiming] = useState(false);
  const alder =
    team.id === "alder" || team.id === "20000000-0000-4000-8000-000000000001";
  if (
    !alder &&
    team.id !== "birch" &&
    team.id !== "20000000-0000-4000-8000-000000000002"
  )
    return null;
  const project = {
    Name: alder ? "Sample Wharf" : "Sample Court",
    MainContractor: "Sample Build",
    LaId: alder ? "London" : "Leeds",
  };
  const draft = packageDraft(
    team.name,
    project,
    alder ? "painting and decorating" : "roofing",
    timing,
  );
  const history: Map<string, { label: string; contacted?: boolean }> =
    exampleHistory(stage);
  const captured = stage !== "draft";
  return (
    <section
      aria-label="Test inbox"
      className="border rounded-xl p-5 grid gap-4"
    >
      <h2 className="font-semibold flex items-center gap-2">
        <Inbox size={18} className="blue" /> Test inbox · {team.name}
      </h2>
      <p className="muted text-sm">
        Fictional jobs with the same buyer. Nothing goes to Gmail, Attio or your
        register. Leaving Connections clears the exercise.
      </p>
      {!captured && (
        <label className="grid gap-1">
          Package enquiry
          <select
            className="field w-full"
            value={timing ? "timing" : "pricing"}
            onChange={(e) => setTiming(e.target.value === "timing")}
          >
            <option value="pricing">Who buys it and when to quote</option>
            <option value="timing">Start date and when to call back</option>
          </select>
        </label>
      )}
      <div className="bg-muted rounded-lg p-4 text-sm space-y-3">
        <strong>{draft.subject}</strong>
        <p className="whitespace-pre-line">{draft.body}</p>
      </div>
      <div role="status" className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <span>{project.Name}</span>
          <strong>{history.get("first")?.label}</strong>
        </div>
        <div className="flex justify-between gap-3">
          <span>Sample Yard · same buyer</span>
          <strong>{history.get("other")?.label}</strong>
        </div>
        <p>
          {stage === "draft"
            ? "Preview only. No recipient."
            : stage === "saved"
              ? "One draft saved locally. A draft is not contact."
              : stage === "queued"
                ? "Nothing sent. Check the existing queue before approaching this buyer about Sample Yard."
              : stage === "reply"
                ? "The buyer asked for a call about this job. The same address is on Sample Yard, so check the reply before approaching them there."
                : stage === "call"
                  ? "A colleague logged a call today. Before following up on Sample Yard, check who answered and whether a callback was agreed."
                  : "The buyer opted out. Both jobs are blocked for this address." +
                    (stage === "stopAfterCall" ? " The original call stays on " + project.Name + "."
                      : history.get("first")?.contacted ? " The earlier reply still counts as contact." : "")}
        </p>
      </div>
      <div className="flex gap-2 flex-wrap">
        {!captured && (
          <Button size="sm" onClick={() => setStage("saved")}>
            Save to test inbox
          </Button>
        )}
        {stage === "saved" && (
          <Button size="sm" onClick={() => setStage("queued")}>
            Simulate queue
          </Button>
        )}
        {stage === "queued" && (
          <Button size="sm" onClick={() => setStage("reply")}>
            Simulate buyer reply
          </Button>
        )}
        {stage === "saved" && (
          <Button size="sm" variant="outline" onClick={() => setStage("call")}>
            Simulate colleague call
          </Button>
        )}
        {captured && !stage.startsWith("stop") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setStage(stage === "call" ? "stopAfterCall" : stage === "reply" ? "stopAfterReply" : "stop")
            }
          >
            Simulate opt-out
          </Button>
        )}
        {captured && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setStage("draft");
              setTiming(false);
            }}
          >
            Reset exercise
          </Button>
        )}
      </div>
    </section>
  );
}
