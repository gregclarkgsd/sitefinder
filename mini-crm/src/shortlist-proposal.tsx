import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { prepareShortlistProposal, shortlistIssue } from "../../src/teamProposal.js";
import type { Project } from "./projects";
import type { TeamView } from "./shortlist";
import type { AdminSetup } from "./team-settings";

type Context = {
  admin: AdminSetup;
  current: TeamView[];
  projects: Project[];
  capture?: string;
  cutoff?: string | null;
  today: string;
};
type Draft = {action: "add" | "replace"; view: TeamView};

function Prepare({admin, current, projects, capture, cutoff, today, draft}: Context & {draft: Draft}) {
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function prepare() {
    if (busy || admin.offline || !admin.version) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const output = await prepareShortlistProposal({
        id: admin.team.id, version: admin.version, read: admin.read,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        projects, capture, cutoff, today, current, draft,
      });
      if (!controller.signal.aborted) setResult(JSON.stringify(output, null, 2));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (admin.offline) return <p>Fictional workspace. Preview only.</p>;
  if (!admin.version) return <p>Settings review unavailable on this server.</p>;
  if (failed) return <p role="alert" className="amber">Could not verify this shortlist. Refresh the workspace and review the criteria again.</p>;
  return result ? (
    <>
      <p role="status">Prepared for private operator review. Team settings are unchanged.</p>
      <textarea aria-label="Team shortlist proposal" className="field w-full font-mono text-xs" rows={8} readOnly value={result}/>
    </>
  ) : (
    <Button size="sm" variant="outline" disabled={busy} onClick={prepare}>
      {busy ? "Checking workspace…" : "Prepare shortlist proposal"}
    </Button>
  );
}

const periods: Record<string,string> = {
  review: "Since each member’s review", yesterday: "Yesterday", last_week: "Last week",
};

export function ShortlistProposal({period, rules, describe, ...context}: Context & {
  period: string;
  rules: TeamView["priorities"];
  describe: (rule: TeamView["priorities"][number]) => string;
}) {
  const {admin, current, capture, cutoff, today} = context;
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const original = current.find(v => v.name === target);
  const draft: Draft = {
    action: target ? "replace" : "add",
    view: {name: target || name.trim(), new_since: period, priorities: rules},
  };
  const issue = shortlistIssue(current, draft);
  const settings = (label: string, view: TeamView) => (
    <div className="min-w-0 space-y-1 rounded-md border p-2 break-words">
      <strong>{label} · {periods[view.new_since] ?? "Last " + view.new_since + " days"}</strong>
      <ol className="list-decimal pl-5">
        {view.priorities.map((rule,i) => <li key={i}>
          {describe(rule)}{rule.points !== undefined && <b> · {rule.points} pts</b>}
        </li>)}
      </ol>
    </div>
  );
  return (
    <details className="border-t pt-2 space-y-2">
      <summary className="cursor-pointer font-medium">Propose a team shortlist</summary>
      <p className="muted">Everyone in {admin.team.name} could use these criteria after approval.
        Keep personal details out. No projects, results or review dates are shared.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 max-w-full">Proposed change
          <select className="field min-w-0" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Add a shortlist</option>
            {current.map(v => <option key={v.name} value={v.name}>Replace · {v.name}</option>)}
          </select>
        </label>
        {!target && <label className="grid gap-1 max-w-full">New shortlist name
          <input className="field min-w-0" maxLength={60} autoComplete="off" value={name} onChange={e => setName(e.target.value)}/>
        </label>}
      </div>
      <div className={original ? "grid gap-2 md:grid-cols-2" : ""}>
        {original && settings("Current", original)}
        {settings("Proposed", draft.view)}
      </div>
      {issue ? <p role="status" className="muted">{issue}</p>
        : <Prepare key={JSON.stringify([admin.team.id, admin.version, capture, cutoff, today, current, draft])}
            {...context} draft={draft}/>}
    </details>
  );
}
