import { useMemo, useState } from "react";
import { CalendarDays, ChevronRight, Files, ListChecks, RefreshCw, Settings2, Telescope } from "lucide-react";
import { MissedCalls } from "./missed-calls";
import { TaskDates } from "./task-dates";
import { TenderIntake } from "./tender-intake";
import { TeamSettings, type AdminSetup } from "./team-settings";
import { Button } from "@/components/ui/button";
import { focusFor } from "../../src/teamFocus.js";
import { FitEvidence, TeamFocusPanel, fitLabels, type Fit, type TeamFocus } from "./team-focus";
import { changedWork, morningChecks, morningCompanies, registerCatchUp } from "../../src/morning.js";
import {
  assignmentLabels, assignmentStatus, dailyReviewRows, matchesContact, quoteTiming, needsImportCheck, tenderBidderCheck,
  quoteAward, quoteAwardLabels, rankOpportunities, registerCoverage, updatedAfter, updatedDuring, inboxRange,
} from "../../src/projectInbox.js";
import { day, displayDate, title, type Project, type Team } from "./projects";
import type { ShortlistView } from "./shortlist";

export type { TeamFocus } from "./team-focus";

type Section = "tasks" | "tenders" | "discovery";
export type MorningProfile = {
  order: Section[];
  task_source: "not_configured" | "external" | "unknown";
};
type Destination = "Daily review" | "Project task checks" | "Quotes to review" | "Shortlist" | "Needs review" | "Updated since my review" | "Updated projects" | "Since my review" | "New in last 30 days" | "Import checks";
type Props = {
  workspace: string;
  projects: Project[];
  today: string;
  profile?: MorningProfile;
  focus?: TeamFocus;
  settings?: AdminSetup;
  personal: Section[] | "date" | null;
  choose: (value: Section[] | "date" | null) => void;
  saved: ShortlistView | null;
  cutoff?: string | null;
  capture?: string;
  pending: boolean;
  reload: () => void;
  open: (project: Project) => void;
  company: (project: Project) => void;
  previewPackage?: Team["previewPackage"];
  visit: (target: Destination, period?: string) => void;
};
const names = { tasks: "Tasks", tenders: "Tenders", discovery: "New work" };
const dateNames = { tasks: "Due and overdue", tenders: "Quotes without a review date", discovery: "New work" };
const icons = { tasks: ListChecks, tenders: Files, discovery: Telescope };
const orders: Section[][] = [
  ["tasks", "tenders", "discovery"], ["tasks", "discovery", "tenders"],
  ["tenders", "tasks", "discovery"], ["tenders", "discovery", "tasks"],
  ["discovery", "tenders", "tasks"], ["discovery", "tasks", "tenders"],
];
const sources = {
  external: "Check your external task list for calls, owners and promises. It hasn't been read here.",
  not_configured: "No CRM task source configured. Check commitments in your team records.",
  unknown: "Task source unknown. Check where your team records commitments.",
};
type Row = { project: Project; evidence: string; overdue?: boolean; focusResult?: Fit };
type Due = { project: Project; review: { day: string; reasons: { day: string; label: string }[] } };

function BriefRows({ rows, open, today, previewPackage, sample }: Pick<Props,"open"|"today"|"previewPackage"> & {rows:Row[]; sample?:boolean}) {
  const [more, expand] = useState(false);
  return (
    <>
      {rows.slice(0, more ? rows.length : 5).map(({project:p, evidence, overdue, focusResult}) => {
        const held = matchesContact(p, "review");
        const bidder = tenderBidderCheck(p);
        const assigned = assignmentStatus(p);
        const comparison = p.Contact?.quoteReview && (p.Package ? quoteAward(p.Package) : previewPackage?.(p)?.comparison);
        return (
          <button key={p.Id} type="button" disabled={sample} onClick={() => open(p)}
            className="w-full text-left grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t px-3 py-2 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
            <span className="min-w-0 break-words">
              <b className="font-semibold">{title(p)}</b>
              <span className="block text-xs muted">{[p.MainContractor, p.LaId].filter(Boolean).join(" · ")}</span>
              {focusResult && <FitEvidence result={focusResult} />}
            </span>
            <span className={"col-start-1 md:col-start-auto text-xs break-words " + (overdue ? "amber" : "")}>
              {overdue && <b>Overdue · </b>}{evidence}
              {comparison && <span className={"block " + (comparison==="different" ? "amber font-semibold" : "muted")}>
                {comparison==="pricing" ? "Still pricing" : (p.Package?.quote_status==="Returned" || ["different","same","pending"].includes(comparison) ? "Price returned · " : "") + quoteAwardLabels[comparison]}
              </span>}
              {bidder && <b className="block amber">{bidder.label}</b>}
              {quoteTiming(p, today) === "No date" && <b className="block">Quote review date missing</b>}
            </span>
            <span className="col-start-1 md:col-start-auto text-xs">
              <span className={held ? "bad font-semibold" : ""}>{p.Contact?.label}</span>
              {p.Contact?.queued && p.Contact.group !== "queued" && " · In queue"}
              <span className={"block " + (["other","verify"].includes(assigned) ? "amber" : "muted")}>{assignmentLabels[assigned]}</span>
              {p.Contact?.projectTasks && <span className="block amber">
                {p.Contact.projectTasks==="open" ? "Open project task" : "Check task status"}
              </span>}
            </span>
            {!sample && <ChevronRight aria-hidden size={15} className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto muted" />}
          </button>
        );
      })}
      {rows.length > 5 && (
        <Button size="sm" variant="ghost" className="m-1 blue" onClick={() => expand(!more)}>
          {more ? "Show first five" : "Show all " + rows.length}
        </Button>
      )}
    </>
  );
}

function Firms({ group, company }: {group:NonNullable<ReturnType<typeof morningCompanies>>; company:Props["company"]}) {
  if (!group.companies.length && !group.unresolved) return null;
  return (
    <details className="border-t text-xs px-3 py-2">
      <summary className="font-semibold cursor-pointer">Contractors to check · {group.companies.length}
        {group.unresolved > 0 && " · Missing verified details on " + group.unresolved + " sites"}
      </summary>
      <p className="muted my-2">Based on the matching projects above. Activity on a job may involve another company. Verify the conversation owner and quote recipient.</p>
      {group.companies.map(({project,facts:f}) => {
        const line = <span className="break-words">
          <b>{f.contractor || "Check contractor identity"}</b> · CCS {f.main_contractor_id} · {f.matched_projects} matching of {f.active_projects} listed
          {!f.check_identity && (
            <span className="block muted">Contact logged on {f.jobs_with_contact} · Needs review on {f.jobs_needing_review}
              {f.jobs_with_returned_price == null ? " · Pricing unknown" : " · Price returned on " + f.jobs_with_returned_price + " · Pricing " + f.jobs_still_pricing}
            </span>
          )}
        </span>;
        return f.check_identity
          ? <p className="py-2 amber" key={f.main_contractor_id}>{line}</p>
          : <button className="w-full text-left flex items-center justify-between border-t py-2 hover:bg-muted/60"
              key={f.main_contractor_id} onClick={()=>company(project)}>{line}<ChevronRight size={15}/></button>;
      })}
    </details>
  );
}

export function MorningBrief(props: Props) {
  const {settings,projects,focus,profile,saved,cutoff,today,capture,pending}=props;
  const [editing,edit]=useState(false);
  const period=saved?.period ?? (cutoff ? "review" : "7");
  const eligible=useMemo(()=>editing && settings && !pending
    ? rankOpportunities(projects,saved?.rules ?? [],period,cutoff,today)?.map(row=>row.project) ?? null
    : null,[editing,settings,projects,saved,period,cutoff,today,pending]);
  if (settings && editing && !pending) {
    return <TeamSettings settings={settings} current={{focus:focus ?? null,morning:profile ?? null}}
      {...{projects,eligible,cutoff,today,capture}} close={()=>edit(false)}
      period={(saved?"Saved shortlist · ":"") + periodName(period)}>
      {draft=><Brief {...props} sample personal={null} focus={draft.focus ?? undefined} profile={draft.morning ?? undefined}/>}
    </TeamSettings>;
  }
  return <Brief {...props} setup={settings && !pending ? ()=>edit(true) : undefined}/>;
}

function periodName(period:string) {
  return period==="review" ? "Since my review" : period==="last_week" ? "Last week"
    : period==="yesterday" ? "Yesterday" : "Last " + period + " days";
}

function Brief({ workspace, projects, today, profile, focus, personal, choose, saved, cutoff, capture, pending, reload, open, company, previewPackage, visit, setup, sample }: Props & {setup?:()=>void; sample?:boolean}) {
  const [selection, selectFit] = useState("all");
  const [temporaryOrder, tryOrder] = useState<Section[]|"date"|null>(null);
  const selected = focus ? selection : "all";
  const order = (sample ? temporaryOrder : personal) ?? profile?.order;
  const byDate = !order || order==="date";
  const headings = byDate ? dateNames : names;
  const sections:Section[] = byDate ? ["tasks","tenders","discovery"] : order;
  const period = saved?.period ?? (cutoff ? "review" : "7");
  const summary = useMemo(() => {
    const daily = dailyReviewRows(projects,today);
    const checks = morningChecks(projects,today,daily);
    const coverage = registerCoverage(projects);
    const [start,end] = inboxRange({period,since:"",until:""},today);
    const ranked = rankOpportunities(projects, saved?.rules ?? [], period, cutoff, today);
    const due = ({ project, review }: Due): Row => ({
      project, overdue: review.day < today,
      evidence: review.reasons.map(r => r.label + " · " + displayDate(r.day)).join(" / "),
    });
    const rows: Record<Section, Row[] | null> = {
      tasks: checks ? (byDate ? daily : checks.tasks).map(due) : null,
      tenders: checks ? [...(byDate ? [] : checks.tenders.map(due)), ...checks.undated.map((project: Project) => ({
        project, evidence: "Confirm the next review with estimating",
      }))] : null,
      discovery: ranked ? ranked.map(match => {
        const {project,rule,matched_on}=match;
        return {
        project,
        focusResult: focus ? focusFor(project, focus) : undefined,
        evidence: "score" in match && match.contributions ?
          match.score+" pts · "+match.contributions.map(c=>
            "+"+c.points+" "+Object.entries(c.matched_on).map(([k,v])=>k.replaceAll("_"," ")+" "+v).join(", ")).join(" · ")
          : rule ? "Priority " + rule + " · " + Object.entries(matched_on).map(([field,value]) =>
          field.replaceAll("_", " ") + " " + value).join(" · ") : "First seen " + displayDate(project.FirstSeenAt),
        };
      }) : null,
    };
    const catchUp=registerCatchUp(projects,today,cutoff,coverage);
    const changed=changedWork(projects,today,cutoff,catchUp);
    const changedRows:Row[]=changed?.rows.map(({project,review,day,reason})=>({
      project,overdue:!!day && day<today,
      evidence:[reason,day && displayDate(day),review?.labels.join(" · ") ?? "Change details unavailable"].filter(Boolean).join(" · "),
    })) ?? [];
    return { rows, coverage, catchUp, changedRows, identified:changed?.identified,
      importChecks: coverage.missingDiscovery || coverage.missingChanges ?
        projects.filter(p=>needsImportCheck(p,"any")).length : 0,
      holds: projects.filter(p => matchesContact(p,"review")).length,
      taskChecks: projects.filter(p => matchesContact(p,"project_tasks")).length,
      changes: (period !== "review" || cutoff) && !coverage.missingDiscovery && !coverage.missingChanges
        ? projects.filter(p => period === "review" ? updatedAfter(p,cutoff) : updatedDuring(p,start,end)).length : null,
      packages: projects.every(p => p.Package !== undefined),
    };
  }, [projects, today, saved, period, cutoff, focus, byDate]);
  // Narrow the already ranked list without changing its rules or order.
  const discovery = summary.rows.discovery;
  const { matches, firms } = useMemo(() => {
    const matches = selected === "all" || !discovery
      ? discovery : discovery.filter(row => row.focusResult?.fit === selected);
    return { matches, firms: morningCompanies(projects, matches?.map(row => row.project)) };
  }, [projects, discovery, selected]);
  const periodLabel = periodName(period);
  const links = { tasks: "Daily review", tenders: "Quotes to review", discovery: "Shortlist" } as const;
  const intros = {
    tasks: (byDate ? "Project actions and quotes, earliest deadline first. " : "") + sources[profile?.task_source ?? "unknown"],
    tenders: (byDate ? "Quotes with another action due are already shown above. " : "") + "Check the tender board for submissions and agreed dates. " +
      (summary.packages ? "Pricing and submitted quotes are separate." : "Only tracked reviews are available."),
    discovery: periodLabel + (saved ? " · Your saved shortlist." : " · Newest first.") + " Check team activity before any approach.",
  };
  return (
    <>
      <div className="toolbar">
        <h1><CalendarDays size={16} />{displayDate(today)}</h1>
        <div className="actions">
          <select className="field min-w-0 max-w-full" aria-label="Morning order" value={byDate ? "date" : order.join(",")}
            disabled={sample && !!profile}
            onChange={e => (sample ? tryOrder : choose)(e.target.value==="date"
              ? (profile ? "date" : null) : orders.find(o => o.join(",") === e.target.value) ?? null)}>
            <option value="date">By date</option>
            {orders.map(o => <option key={o.join(",")} value={o.join(",")}>{o.map(k=>names[k]).join(" → ")}</option>)}
          </select>
          {setup && <Button variant="outline" onClick={setup}><Settings2/> Team settings</Button>}
          {!sample && <Button onClick={reload}><RefreshCw /> Refresh</Button>}
        </div>
      </div>
      <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 text-xs muted">
        {sample ? (profile ? "Proposed order · Preview only" : "Preview by date. Choose an order to try it.") :
          personal ? <>Personal order until refresh <Button size="xs" variant="outline" onClick={()=>choose(null)}>{profile ? "Use team order" : "Clear order"}</Button></>
          : profile ? "Team order" : "No team order yet. Choose a personal order or keep this date view."}
        <span className={day(capture)!==today ? "amber" : ""}>{day(capture) ? "Source captured " + displayDate(capture) : "No confirmed import"}</span>
      </div>
      {!pending && <>
        <section aria-label="Register catch-up" className="mb-3 flex flex-wrap items-center gap-2 border-y py-3 text-sm">
          <div className="mr-auto">
            <h2 className="font-semibold">Register catch-up</h2>
            <p className="text-xs muted">{!summary.catchUp ? "Check discovery history before comparing projects." :
              cutoff ? "All projects since your review on " + displayDate(cutoff) :
              "No saved review. Showing the last 30 days."}</p>
          </div>
          {summary.importChecks>0 && <Button size="sm" variant="outline" disabled={sample}
            onClick={()=>visit("Import checks")}>Check import history · {summary.importChecks}</Button>}
          {summary.catchUp && <>
            <Button disabled={sample} size="sm" variant="outline"
              onClick={()=>visit(cutoff ? "Since my review" : "New in last 30 days")}>
              {cutoff ? "New since review" : "New in 30 days"} · {summary.catchUp.arrivals}</Button>
            {summary.catchUp.changes===null ? <span className="text-xs amber">Change history incomplete</span> :
              <Button disabled={sample} size="sm" variant="outline"
                onClick={()=>visit(cutoff ? "Updated since my review" : "Updated projects",summary.catchUp?.period)}>
                {cutoff ? "Changed since review" : "Updated in 30 days"} · {summary.catchUp.changes}</Button>}
          </>}
          {summary.changedRows.length>0 &&
            <details className="basis-full min-w-0">
              <summary className="cursor-pointer text-sm font-medium">Which changes to check first</summary>
              <p className="muted text-xs py-2">Latest change known for {summary.identified} of {summary.catchUp?.changes} jobs.
                Showing up to five, with due reviews first, then quotes. Check existing holds before following up.</p>
              <BriefRows rows={summary.changedRows} {...{open,today,previewPackage,sample}} />
            </details>}
        </section>
        {focus && <TeamFocusPanel focus={focus} />}
        <div className="flex flex-wrap gap-2 items-center pb-3">
          <Button disabled={sample} size="sm" variant="outline" onClick={()=>visit("Needs review")}>Contact checks · {summary.holds}</Button>
          {!!summary.taskChecks && !summary.coverage.missingHistory &&
            <Button disabled={sample} size="sm" variant="outline" onClick={()=>visit("Project task checks")}>
              Project task checks · {summary.taskChecks}
            </Button>}
          {summary.catchUp && period!==summary.catchUp.period && period!=="review" && summary.changes!==null &&
            <Button disabled={sample} size="sm" variant="outline" onClick={()=>visit("Updated projects",period)}>
              Updated · {periodLabel} · {summary.changes}</Button>}
          <span className="muted text-xs">{byDate
            ? "Internal review only. Check the owner and contact history before following up."
            : "Internal review only. When a quote is due, all checks for that project appear together under Tenders."}</span>
        </div>
        {sections.map((key,index) => {
          const rows = key === "discovery" ? matches : summary.rows[key];
          const Icon = icons[key];
          return (
            <section key={key} aria-label={headings[key]} className="border rounded-lg mb-3 text-sm overflow-hidden">
              <div className="px-3 py-2 bg-muted/40">
                <div className="flex flex-wrap items-center gap-2">
                  <Icon size={16} className="blue" />
                  <h2 className="font-semibold">{!byDate && (index+1)+". "}{headings[key]}</h2>
                  <span className="text-xs muted">{rows ? rows.length + (rows.length===1 ? " site" : " sites") : "Unavailable"}</span>
                  {!sample && <Button variant="link" size="xs" className="ml-auto" onClick={() => visit(links[key])}>{links[key]} <ChevronRight /></Button>}
                </div>
                <p className="text-xs muted mt-1">{intros[key]}</p>
                {key === "discovery" && focus && discovery && (
                  <label className="flex flex-wrap gap-2 items-center mt-2 text-xs">
                    New work fit
                    <select aria-label="New work fit" className="field min-w-0 max-w-full"
                      value={selected} onChange={event => selectFit(event.target.value)}>
                      <option value="all">All eligible sites · {discovery.length}</option>
                      {Object.entries(fitLabels).map(([value,label]) => (
                        <option key={value} value={value}>
                          {label} · {discovery.filter(row => row.focusResult?.fit === value).length}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {!rows ? <p className="border-t p-3 text-xs amber">{summary.coverage.missingHistory ? "Team history unavailable. Refresh to recheck." : "Check discovery dates and package coverage before ranking."}</p>
                : !rows.length ? <p className="border-t p-3 text-xs muted">
                  {key==="tasks" ? (byDate ? "No dated project reviews due." : "No separate SiteFinder actions due.") :
                   key==="tenders" ? (byDate ? "No further undated quotes in the available records." : "No due or undated reviews in the available records.")
                    : selected !== "all" ? "No projects in this group. Select all eligible sites to see the full list."
                    : "No eligible projects in this window."}
                </p> : <BriefRows key={key === "discovery" ? selected : key} rows={rows} open={open} today={today} previewPackage={previewPackage} sample={sample} />}
              {!sample && key==="tasks" && <TaskDates key={JSON.stringify([workspace,focus?.time_zone,profile?.task_source])}
                zone={focus?.time_zone} projects={projects} openProject={open}/>}
              {!sample && key==="tasks" && focus && <MissedCalls key={JSON.stringify([workspace,focus])} workspace={workspace} focus={focus}/>}
              {!sample && key==="tenders" && (
                <TenderIntake key={JSON.stringify([workspace,focus,profile])} crm={focus?.crm} zone={focus?.time_zone} />
              )}
              {!sample && key==="discovery" && firms && <Firms key={"firms-" + selected} group={firms} company={company} />}
            </section>
          );
        })}
      </>}
    </>
  );
}
