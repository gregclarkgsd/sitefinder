import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsFields } from "./settings-fields";
import { fitLabels, type TeamFocus } from "./team-focus";
import { title, type Team, type Project, type Read } from "./projects";
import type { MorningProfile } from "./morning-brief";
import { fitImpact, prepareTeamProposal, sameSettings, teamIssues } from "../../src/teamProposal.js";

export type TeamDraft = { focus: TeamFocus | null; morning: MorningProfile | null };
type EditableFocus = Omit<TeamFocus, "qualification"> & {
  qualification?: Partial<NonNullable<TeamFocus["qualification"]>>;
};
export type EditableDraft = { focus: EditableFocus | null; morning: MorningProfile | null };
export type AdminSetup = { team: Team; read: Read; version?: string; offline: boolean };

type Props = {
  settings: AdminSetup;
  current: TeamDraft;
  projects: Project[];
  eligible: Project[] | null;
  period: string;
  capture?: string;
  cutoff?: string | null;
  today: string;
  close: () => void;
  children: (draft: TeamDraft) => ReactNode;
};

function Impact({eligible,period,current,draft}: Pick<Props,"eligible"|"period"|"current"> & {draft:TeamDraft}) {
  const impact=useMemo(()=>fitImpact(eligible,current.focus,draft.focus),[eligible,current.focus,draft.focus]);
  if (!impact || !eligible) return <p className="amber">New work comparison unavailable. Check project coverage and the selected period.</p>;
  const {before,after,changes}=impact;
  return (
    <section aria-label="Impact on new work" className="rounded-lg border bg-muted/30 p-3 text-xs space-y-2">
      <strong>New work · {eligible.length} eligible · {period}</strong>
      <div className="grid grid-cols-[1fr_repeat(3,minmax(0,1fr))] gap-y-1 text-center items-end">
        <span/><span>In focus</span><span>Check fit</span><span>Outside</span>
        {([["Current",before],["Proposed",after]] as const).map(([label,row])=>(
          <div key={label} className="contents">
            <b className="text-left">{label}</b>
            {row ? <><span>{row.match}</span><span>{row.check}</span><span>{row.outside}</span></>
              : <span className="col-span-3 muted">No team focus</span>}
          </div>
        ))}
      </div>
      {changes.length>0 && (
        <details>
          <summary className="cursor-pointer font-medium">{changes.length} {changes.length===1?"project changes":"projects change"} group</summary>
          <ul className="mt-2 divide-y max-h-56 overflow-auto">
            {changes.map(({project,from,to})=>(
              <li className="py-1 break-words" key={project.Id}>
                {title(project)} · {from ? fitLabels[from] : "Unclassified"} → {to ? fitLabels[to] : "Unclassified"}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="muted">Your current window and shortlist apply here. Existing actions, tender reviews and contact holds stay in place.</p>
    </section>
  );
}

export function TeamSettings({settings,current,projects,eligible,period,capture,cutoff,today,close,children}:Props) {
  const [draft,change]=useState<EditableDraft>(current);
  const [preview,show]=useState(false);
  const [handoff,setHandoff]=useState("");
  const [busy,setBusy]=useState(false);
  const [failed,fail]=useState(false);
  const request=useRef<AbortController|null>(null);
  const top=useRef<HTMLElement>(null);
  const issues=teamIssues(draft);
  // Only a complete, validated draft can reach the brief or proposal.
  const proposal=issues.length ? null : draft as TeamDraft;
  const changed=!sameSettings(current,draft);

  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{top.current?.scrollIntoView({block:"start"})},[preview]);

  function back() {
    request.current?.abort();
    setBusy(false);
    setHandoff("");
    fail(false);
    show(false);
  }
  async function prepare() {
    if (busy || settings.offline || !settings.version || !preview || !proposal || !changed) return;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);
    try {
      const output=await prepareTeamProposal({
        id:settings.team.id, version:settings.version, read:settings.read,
        signal:AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        projects, capture, cutoff, today, current, draft:proposal,
      });
      if (!controller.signal.aborted) setHandoff(JSON.stringify(output,null,2));
    } catch {
      if (!controller.signal.aborted) fail(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section ref={top} aria-label="Team settings" className="space-y-3 py-3 text-sm">
      <div className="flex flex-wrap gap-2 items-center">
        <h1 className="font-semibold break-words">{settings.team.name} · {preview?"Proposed brief":"Team settings"}</h1>
        <Button className="ml-auto" size="sm" variant="outline" onClick={close}>
          {changed?"Discard changes":"Close settings"}
        </Button>
      </div>
      <p className="muted text-xs">Administrator preview only. Leaving this page clears the draft. Use team criteria only and keep personal details and account keys out.</p>
      {!preview && <SettingsFields value={draft} change={change} projects={projects} retainChannels={!!current.focus?.channels}/>}
      {!proposal ? <ul role="alert" className="amber text-xs list-disc pl-5">
        {issues.map(issue=><li key={issue}>{issue}</li>)}
      </ul> : <Impact {...{eligible,period,current}} draft={proposal} />}
      {!preview ? (
        <Button size="sm" disabled={!changed || issues.length>0} onClick={()=>show(true)}>Preview team brief</Button>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={back}><ChevronLeft/> Edit settings</Button>
            {settings.offline ? <small>Fictional workspace. No shared settings will change.</small>
              : !settings.version ? <small>Settings review unavailable on this server.</small>
              : !failed && !handoff && <Button size="sm" disabled={busy} onClick={prepare}>
                  <FileCheck2/>{busy?"Checking workspace…":"Prepare proposal"}
                </Button>}
          </div>
          {failed && <p role="alert" className="amber">Could not confirm your administrator access, settings or register. Refresh the workspace before preparing a proposal.</p>}
          {handoff && (
            <div className="space-y-2">
              <p role="status">Ready for operator review. Nothing applied. Share only with your authorised operator.</p>
              <textarea readOnly aria-label="Settings proposal" className="w-full rounded-md border p-2 text-xs font-mono" rows={6}
                onFocus={event=>event.currentTarget.select()} value={handoff} />
              <Button size="sm" variant="outline" onClick={()=>setHandoff("")}>Hide proposal</Button>
            </div>
          )}
          {proposal && children(proposal)}
        </>
      )}
    </section>
  );
}
