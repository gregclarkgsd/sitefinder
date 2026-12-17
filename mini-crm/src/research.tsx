import { useEffect, useMemo, useState } from "react";
import { targetTrades } from "../../src/teamFocus.js";
import type { TeamFocus } from "./team-focus";
import {
  Building2,
  UserRound,
  CalendarClock,
  ClipboardCheck,
  Search,
  BriefcaseBusiness,
  ChevronRight,
  Globe,
  CheckCircle2,
  Clock,
  Eye,
} from "lucide-react";
import { DataTable, RecordDrawer, Stats } from "sitefinder-ui";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { LookupDecision } from "./lookup-decision";
import { BuyerEvidence } from "./buyer-evidence";
import { heading } from "./project-grid";
import { companyResearch, companyTitleChecks, findingDay, researchReview, researchSignals, teamResearch } from "../../src/companyResearch.js";
import { buyerRole, londonDay, siteDate } from "../../src/projectInbox.js";
import {
  displayDate,
  type Project,
  type Read,
  type Review,
  type Decision,
  type Team,
} from "./projects";

type Candidate = {
  id: string;
  name: string;
  title: string;
  company: string;
  domain: string;
  source: string;
  kind: string;
  excerpt?: string;
  comparison: string;
  emailStatus: string;
  confidence: number;
  decision: "approved" | "pending" | "investigate" | "rejected";
  foundAt: string;
};
const labels = {
  pending: "Awaiting review",
  investigate: "Investigate",
  approved: "Approved",
  rejected: "Rejected",
};
const colors = {
  pending: "tone0",
  investigate: "tone1",
  approved: "tone2",
  rejected: "neutral",
};
function decision(c: Candidate) {
  return (
    <span className={"status " + colors[c.decision]}>{labels[c.decision]}</span>
  );
}
function source(c: Candidate) {
  try {
    const url = new URL(c.source);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.hostname === c.domain || url.hostname.endsWith("." + c.domain)) &&
      !url.hostname.endsWith(".test")
    )
      return (
        <a
          className="blue underline break-all"
          target="_blank"
          rel="noopener noreferrer"
          href={url.href}
        >
          {url.href}
        </a>
      );
  } catch {}
  return <span className="break-all">{c.source}</span>;
}
function useResearch(team: string, read: Read) {
  // Match the response to this render before displaying it. A refresh or
  // team change must invalidate the old review even for an immediate read.
  const [response, setResponse] = useState<{
    team:string; read:Read; revision:number; editable:boolean; rows:Candidate[] | null;
  } | null>(null);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const failed = () => setResponse({team, read, revision, editable:false, rows:null});
    const timeout = setTimeout(() => {
      request.abort();
      failed();
    }, 20000);
    async function fetchResults() {
      try {
        const response = await read(team, "research", request.signal);
        if (!response.ok) throw Error();
        const { results, canReview } = await response.json();
        if (!Array.isArray(results)) throw Error();
        if (!request.signal.aborted) {
          setResponse({team,read,revision,editable:canReview===true,rows:results});
        }
      } catch {
        if (!request.signal.aborted) failed();
      } finally {
        clearTimeout(timeout);
      }
    }
    void fetchResults();
    return () => {
      request.abort();
      clearTimeout(timeout);
    };
  }, [team, read, revision]);
  const current=response?.team===team && response.read===read && response.revision===revision ? response : null;
  return { rows:current?.rows ?? null, error:current?.rows===null, editable:current?.editable===true,
    refresh: () => refresh((r) => r + 1) };
}

export function Research({
  team,
  focus,
  projects,
  pendingUpdate,
  crmConfigured,
  read,
  query,
  review,
  preview,
}: {
  team: Team;
  focus?: TeamFocus;
  projects: Project[];
  pendingUpdate: boolean;
  crmConfigured?: boolean;
  read: Read;
  query: string;
  review?: Review;
  preview?: boolean;
}) {
  const { rows, error, refresh, editable } = useResearch(team.id, read);
  if (error)
    return (
      <p role="alert" className="p-5">
        Research unavailable. <Button onClick={refresh}>Try again</Button>
      </p>
    );
  if (!rows)
    return (
      <p role="status" className="p-5">
        Loading workspace research…
      </p>
    );
  return (
    <Results
      key={JSON.stringify([team.id,focus])}
      focus={focus}
      workspace={team.name}
      projects={projects}
      pendingUpdate={pendingUpdate}
      crmConfigured={crmConfigured !== false && focus?.crm !== "not_configured"}
      rows={rows}
      query={query}
      refresh={refresh}
      review={editable ? review : undefined}
      preview={preview}
    />
  );
}

type CompanyProps = {
  award?: boolean;
  team: string;
  read: Read;
  company: string;
  project?: Project;
  crmConfigured?: boolean;
};
export function CompanyResearch(props: CompanyProps) {
  const [expanded, toggle] = useState(false);
  return (
    <div className="mt-5">
      <Button
        variant="outline"
        aria-expanded={expanded}
        onClick={() => toggle((v) => !v)}
      >
        <Search size={15} />
        {props.award ? (expanded ? "Hide award research" : "Check buyers at award company")
          : (expanded ? "Hide company research" : "Review potential buyers")}
      </Button>
      {expanded && (
        <BuyerList
          key={JSON.stringify([props.team, props.company, props.project?.Id, props.project?.MainContractorId])}
          {...props}
        />
      )}
    </div>
  );
}

const roleLabels = {
  qs: "Quantity surveying",
  estimating: "Estimating",
  project: "Project management",
  commercial: "Commercial management",
  procurement: "Buying & procurement",
  other: "Other or unknown role",
};
function BuyerList({ team, read, company, project, crmConfigured }: CompanyProps) {
  const [domain, chooseDomain] = useState("");
  const { rows, error, refresh } = useResearch(team, read);
  if (error)
    return (
      <p role="alert">
        Research unavailable.{" "}
        <Button variant="link" onClick={refresh}>
          Try again
        </Button>
      </p>
    );
  if (!rows) return <p role="status">Loading company research…</p>;
  // A rejected finding can still show that this name refers to several domains.
  const scope = companyResearch(rows, company, domain);
  const ambiguous = scope.state === "ambiguous";
  const people = scope.rows
    .filter(c => c.decision !== "rejected")
    .sort(
      (a, b) =>
        Number(buyerRole(a.title) === "other") - Number(buyerRole(b.title) === "other") ||
        a.name.localeCompare(b.name),
    );
  return (
    <div className="pt-3">
      {(ambiguous || domain !== "") && (
        <div className="space-y-2 mb-3">
          <p className="text-sm">Records disagree on the domain for {company}. Choose a domain to review candidates.</p>
          <select className="field max-w-full" aria-label="Company domain"
            value={domain} onChange={event => chooseDomain(event.target.value)}>
            <option value="">Choose a domain…</option>
            {scope.domains.map(host => <option key={host} value={host}>{host}</option>)}
          </select>
        </div>
      )}
      {!ambiguous && (
        <>
          <b>
            {company} · {people.length}{" "}
            {people.length === 1 ? "candidate" : "candidates"}
          </b>
          <p className="text-sm muted mt-1">
            {people.length
              ? (domain ? "Name and domain match only." : "Company name matches only.") +
                " Verify the employer and who buys the package."
              : "No candidates to review for this selection. Check with the team who buys the package."}
          </p>
          {people.map(c => (
            <CandidateDetails key={JSON.stringify([domain, c.id])} candidate={c}
              project={project} crmConfigured={crmConfigured} />
          ))}
        </>
      )}
    </div>
  );
}

function findingDate(foundAt: string) {
  const now = Date.now();
  const found = findingDay(foundAt, now);
  if (!found) return "Date unknown";
  const days = (Date.parse(londonDay(now)) - Date.parse(found)) / 86400000;
  const age = days === 0 ? "today" : days === 1 ? "yesterday" : days + " days ago";
  return displayDate(found) + " · " + age;
}

function CandidateDetails({ candidate: c, project, crmConfigured = true }: {
  candidate: Candidate;
  project?: Project;
  crmConfigured?: boolean;
}) {
  const [expanded, toggle] = useState(false);
  return (
    <details className="py-3 border-b" onToggle={event => toggle(event.currentTarget.open)}>
      <summary className="cursor-pointer">
        {c.name} · {c.title || "Role unknown"}
      </summary>
      {expanded && (
        <div className="mt-2 space-y-2 text-sm">
          {decision(c)}
          <p>{c.excerpt || "No excerpt recorded."}</p>
          <p>{source(c)}</p>
          <p className="muted">
            Found {findingDate(c.foundAt)} · {c.kind} · Confidence{" "}
            {Number.isFinite(c.confidence) ? Math.round(c.confidence * 100) + "%" : "unknown"}
          </p>
          <p className="muted">Recorded CRM comparison · {c.comparison.replaceAll("_", " ")}</p>
          <BuyerEvidence key={c.id} candidate={c} projects={project ? [project] : []}
            fixedProject={!!project} crmConfigured={crmConfigured} />
        </div>
      )}
    </details>
  );
}

type Target = { company: string; domain: string };

type LookupContext = { projects:Project[]; crmConfigured:boolean; pendingUpdate:boolean };

function LookupReview({ scope, role, context }: {
  context: LookupContext;
  scope: ReturnType<typeof companyResearch<Candidate>>;
  role: string;
}) {
  const [provider, choose] = useState("");
  const [limit, setLimit] = useState("");
  const plan = researchReview({
    ...scope,
    rows: scope.rows.map(r => ({
      role: buyerRole(r.title), decision: r.decision, foundAt: r.foundAt,
      signals: researchSignals(r.comparison, r.emailStatus, r.kind),
    })),
  }, role, provider, /^\d+$/.test(limit) ? Number(limit) : null);
  const prior = plan.company;
  return (
    <div className="space-y-2 border-t pt-3">
      {plan.other_domains && <p className="font-medium">Other records use this name. Check the domain before relying on a match.</p>}
      {prior && (
        <p>
          <b>All findings for this match · {prior.findings}</b>
          {role && " · " + prior.in_role + " in this role"}
          {" · " + prior.undecided + " to review · " + prior.excluded + " rejected"}
          {prior.latest_age_days != null && " · Latest " + (prior.latest_age_days === 0 ? "today" : prior.latest_age_days === 1 ? "yesterday" : prior.latest_age_days + " days ago")}
          {prior.undated > 0 && " · " + prior.undated + (prior.undated === 1 ? " date to check" : " dates to check")}
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Before a paid lookup</summary>
        <div className="grid gap-2 pt-2">
          {prior && (
            <div>
              <p>CRM matches recorded · {prior.crm_match} · Unresolved comparisons · {prior.crm_unresolved}</p>
              <p>Email evidence · {prior.email_evidence} · Licensed · {prior.licensed} · Apollo findings · {prior.apollo}</p>
              <p className="muted">Counts include hidden rows and can overlap. Check these findings for the same person before paying again.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1">
              Proposed provider
              <select className="field" value={provider} onChange={e => { choose(e.target.value); setLimit(""); }}>
                <option value="">Choose a provider</option>
                <option value="apollo">Apollo</option>
                <option value="lusha">Lusha</option>
                <option value="lemlist">Lemlist</option>
              </select>
            </label>
            <label className="grid gap-1">
              Proposed maximum credits
              <input className="field w-40" inputMode="numeric" disabled={!provider} value={limit}
                autoComplete="off" onChange={e => setLimit(e.target.value)} placeholder="Unknown" />
            </label>
          </div>
          <div role="status">
            {plan.check_provider_overlap && <p>Check whether Lemlist already tried Lusha for this person.</p>}
            {provider === "apollo" && !!prior?.apollo && <p>Review the previous Apollo findings before repeating this search.</p>}
            <p>{plan.proposed_max_credits == null ? "No valid credit limit proposed." : "Proposed limit · " + plan.proposed_max_credits + " credits."} Actual cost and previous charges are unknown.</p>
          </div>
          {provider && context.pendingUpdate && <p>Refresh projects before checking a buyer.</p>}
          {provider && !context.pendingUpdate && <LookupDecision key={provider} provider={provider} rows={scope.rows}
            projects={context.projects} crmConfigured={context.crmConfigured}
            maxCredits={plan.proposed_max_credits}/>}
          <p className="muted">Check {context.crmConfigured ? "current CRM records" : "your team records"}, exclusions and provider history first. Protect verified fields. This draft cannot run a lookup, approve spend or change any record.</p>
        </div>
      </details>
    </div>
  );
}

function TitleChecks({scope,pack,open,since}:{
  since?:string;
  scope:ReturnType<typeof companyResearch<Candidate>>;
  pack:TeamFocus["packages"][number];
  open:(candidate:Candidate)=>void;
}) {
  const checks=companyTitleChecks(scope,pack.roles);
  if (!checks) return null;
  return (
    <section aria-label="Company target titles" className="border-t pt-3 space-y-2 text-xs">
      <strong className="break-words">{pack.trade} · Target titles</strong>
      <p className="muted">Includes findings hidden by table filters. Check current employment and buying authority separately.</p>
      {since && <p>Comparing findings against {displayDate(since)}. Open a title to check individual dates.</p>}
      <ul className="divide-y">
        {checks.map(check=>{
          const matches=scope.rows.filter(row=>row.decision!=="rejected" &&
            row.title?.trim().toLowerCase()===check.title.toLowerCase());
          const available=check.approved+check.to_review;
          return <li key={check.title} className="py-2 space-y-1 break-words">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <b>{check.title}</b>
              <span className={available ? "muted" : "amber"}>
                {check.state==="no_finding" ? "No exact title recorded" :
                  check.state==="rejected_only" ? check.rejected+" rejected · No other findings" :
                  check.approved+" approved · "+check.to_review+" to review"}
                {available>0 && check.rejected>0 && " · "+check.rejected+" rejected"}
              </span>
            </div>
            {!!available && <details>
              <summary className="cursor-pointer">
                Review findings{check.latest_found_day && " · Latest "+displayDate(check.latest_found_day)}
                {!!check.undated && " · "+check.undated+" with dates to check"}
              </summary>
              <div className="mt-1 max-h-44 overflow-auto">
                {matches.map(row=>{
                  const day=findingDay(row.foundAt);
                  const older=day && since && day<since;
                  return <Button key={row.id} variant="ghost" size="sm"
                  aria-label={"Review finding for "+row.name}
                  className="flex w-full h-auto justify-between whitespace-normal text-left"
                  onClick={()=>open(row)}>
                  <span className="min-w-0 break-words">{row.name}
                    <span className={"block text-xs "+(!day || older?"amber":"muted")}>
                      {day ? (older?"Earlier · ":"Found ")+displayDate(day) : "Check finding date"}
                    </span>
                  </span>{decision(row)}
                </Button>})}
              </div>
            </details>}
          </li>;
        })}
      </ul>
    </section>
  );
}

function CompanyCheck({
  target, change, rows, scope, visible, role, initialTrade, context, packages, open, since,
}: {
  since?:string;
  packages:TeamFocus["packages"];
  open:(candidate:Candidate)=>void;
  context: LookupContext;
  target: Target;
  change: (target: Target) => void;
  rows: Candidate[];
  scope: ReturnType<typeof companyResearch<Candidate>>;
  visible: Candidate[];
  role: string;
  initialTrade: string;
}) {
  const [trade, setTrade] = useState(initialTrade);
  const selectedPackage=packages.find(pack=>pack.trade.toLowerCase()===trade.trim().toLowerCase());
  const [relationship, setRelationship] = useState("unknown");
  function changeDomain(domain: string) {
    setRelationship("unknown");
    change({ ...target, domain });
  }
  const names = useMemo(
    () => [...new Set(rows.map((r) => r.company).filter(Boolean))].sort(),
    [rows],
  );
  const latest = visible.reduce((last, row) => {
    const date = findingDay(row.foundAt);
    return date && date > last ? date : last;
  }, "");
  return (
    <section aria-label="Company check" className="mt-3 rounded-xl border bg-muted/30 p-3 space-y-3 text-sm">
      <div className="flex flex-wrap gap-x-3 items-center">
        <b className="flex items-center gap-2"><Building2 size={16} className="blue" />Company check</b>
        <span className="muted text-xs">No project needed. Uses recorded results only. Draft clears when you leave.</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="grid gap-1 min-w-0">
          Exact company name
          <input className="field min-w-0 w-full" value={target.company}
            autoComplete="off" maxLength={240} list="research-companies"
            placeholder="Choose or enter a name"
            onChange={(e) => {
              setRelationship("unknown");
              change({ company: e.target.value, domain: "" });
            }} />
          <datalist id="research-companies">
            {names.map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
        <label className="grid gap-1 min-w-0">
          Domain
          <input className="field min-w-0 w-full" value={target.domain}
            disabled={!target.company.trim()} autoComplete="off" spellCheck={false}
            maxLength={253} placeholder={scope.state === "ambiguous" ? "Choose below" : "Optional"}
            onChange={(e) => changeDomain(e.target.value)} />
        </label>
        <label className="grid gap-1 min-w-0">
          Trade package
          <input className="field min-w-0 w-full" value={trade} placeholder="Choose or enter a trade"
            list={packages.length ? "research-packages" : undefined}
            autoComplete="off" maxLength={100} onChange={(e) => setTrade(e.target.value)} />
          {packages.length>0 && <datalist id="research-packages">
            {packages.map(pack=><option key={pack.trade} value={pack.trade}/>)}
          </datalist>}
        </label>
        <label className="grid gap-1 min-w-0">
          Our relationship
          <select className="field min-w-0 w-full" value={relationship}
            onChange={(e) => setRelationship(e.target.value)}>
            <option value="unknown">Unknown</option>
            <option value="existing">Working together</option>
            <option value="past">Worked together</option>
            <option value="target">New target</option>
          </select>
        </label>
      </div>
      <div role="status" className="space-y-2">
        {scope.state === "empty" ? (
          <p>Enter a company to check recorded candidates. Use Buying role to narrow titles.</p>
        ) : scope.state === "ambiguous" ? (
          <div className="flex flex-wrap items-center gap-2">
            <b>Records disagree on the domain. Choose one to narrow the list.</b>
            {scope.domains.map((domain) => (
              <Button variant="outline" size="sm" className="max-w-full whitespace-normal break-all h-auto"
                key={domain} onClick={() => changeDomain(domain)}>{domain}</Button>
            ))}
          </div>
        ) : (
          <>
            <p className="font-semibold">
              {scope.state === "unmatched"
                ? "No recorded candidates match those details. Prior research is unknown."
                : !visible.length
                  ? "The current filters hide all matching candidates from the table."
                  : (target.domain.trim() ? "Name and domain match only." : "Name match only.") +
                    (latest ? " Latest matching record from " + displayDate(latest) + "." : "")}
            </p>
            <p className="border-l-2 border-primary pl-3 break-words">
              {relationship === "existing" ? "Who manages this account?"
                : relationship === "past" ? "Who handled the last job?"
                : relationship === "target" ? "Which team handles new suppliers?"
                : "Who already knows this company?"}{" "}
              Which upcoming jobs need {trade.trim() || "this package"}, and who chooses the supplier?
            </p>
          </>
        )}
      </div>
      {!["empty","ambiguous"].includes(scope.state) && !context.pendingUpdate && (
        selectedPackage ? <TitleChecks key={JSON.stringify([target,selectedPackage.trade])}
          scope={scope} pack={selectedPackage} open={open} since={since}/> :
        !trade.trim() && packages.length>0 && <div className="flex flex-wrap gap-2 items-center text-xs">
          <span>Check the team’s target titles</span>
          {packages.map(pack=><Button key={pack.trade} variant="outline" size="sm"
            className="max-w-full whitespace-normal h-auto break-words"
            onClick={()=>setTrade(pack.trade)}>{pack.trade}</Button>)}
        </div>
      )}
      {!["empty","ambiguous"].includes(scope.state) && (
        <LookupReview key={JSON.stringify([target.company,target.domain,role,trade])}
          scope={scope} role={role} context={context} />
      )}
    </section>
  );
}

const researchStates:Record<string,string>={
  review_required:"To review",check_date:"Check date",rejected_only:"Rejected only",
  no_finding:"No exact title",reviewed:"Reviewed",
};

type DateCheck={before:number;since:number;undated:number};
function TeamResearch({focus,rows,select,date,setDate,since}:{
  date:string;setDate:(date:string)=>void;since?:string;
  focus:TeamFocus;rows:Candidate[];select:(company:string,trade:string)=>void;
}) {
  const [expanded,toggle]=useState(false);
  const [trade,choose]=useState("");
  const pack=focus.packages.find(p=>p.trade===trade) ?? focus.packages[0];
  const names=focus.research_companies;
  const today=londonDay(Date.now());
  const overview=useMemo(()=>expanded && names?.length && pack ? teamResearch(rows,names,pack,Date.now(),since) : null,
    [expanded,rows,names,pack,since,today]);
  if(!names?.length || !pack) return null;
  return <section className="rounded-lg border my-3 text-sm">
    <button type="button" className="flex w-full gap-2 items-center text-left p-3 font-semibold"
      aria-expanded={expanded} onClick={()=>toggle(!expanded)}>
      <Building2 size={16} className="blue"/>Buyer research by company · {names.length}
      <ChevronRight aria-hidden size={16} className={"ml-auto "+(expanded?"rotate-90":"")}/>
    </button>
    {overview && <div role="region" aria-label="Team buyer research" className="px-3 pb-2 space-y-2">
      {focus.packages.length===1 ? <b className="break-words">{pack.trade}</b> :
        <label className="flex items-center gap-2 flex-wrap">Compare trade
          <select className="field min-w-0 max-w-full" value={pack.trade} onChange={e=>choose(e.target.value)}>
            {focus.packages.map(p=><option key={p.trade}>{p.trade}</option>)}
          </select>
        </label>}
      <p className="muted text-xs break-words">Target titles · {pack.roles.join(" · ")}</p>
      <p className="muted text-xs">Includes findings hidden by table filters. Check the company, current employer
        and buying authority before acting. A missing title doesn’t rule out earlier research.</p>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="grid gap-1 text-xs min-w-0">Compare findings since
          <input type="date" className="field min-w-0" value={date} max={today}
            onChange={event=>setDate(event.target.value)}/>
        </label>
        {date && <Button size="sm" variant="ghost" onClick={()=>setDate("")}>Clear comparison</Button>}
      </div>
      {date && !since && <p role="alert" className="amber text-xs">Choose a date up to today in London to compare findings.</p>}
      {since && <p className="text-xs muted">“Since” includes {displayDate(since)}. Counts exclude rejected findings.
        Each date tells you when a record was found. It can’t confirm a person’s current role.</p>}
      <ul className="divide-y max-h-96 overflow-auto">
        {overview.companies.map(({company,state,title_states,date_checks}:{
          company:string;state:string;title_states:string[]|null;date_checks?:(DateCheck|null)[]|null;
        })=><li key={company}>
          <button type="button" aria-label={"Check research for "+company}
            className="w-full text-left py-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center hover:bg-muted"
            onClick={()=>{select(company,pack.trade);toggle(false)}}>
            <span className="grid gap-1 break-words">
              <b className="blue">{company}</b>
              {state==="ambiguous" ? <span className="text-xs amber">Check company domain before comparing titles</span>
                : state==="unmatched" ? <span className="text-xs muted">No findings for this company name</span>
                : Object.entries(researchStates).map(([code,label])=>{
                  const titles=pack.roles.filter((_,i)=>title_states?.[i]===code);
                  return titles.length>0 && <span key={code}
                    className={"text-xs "+(code==="rejected_only" || code==="check_date"?"amber":"muted")}>
                    <b>{label}</b> · {titles.join(" · ")}</span>;
                })}
              {date_checks?.map((counts,i)=>counts && <span key={i} className="text-xs">
                <b>{pack.roles[i]}</b> · {counts.since} since
                <span className={counts.before || counts.undated?"amber":"muted"}>
                  {" · "}{counts.before} earlier · {counts.undated} undated
                </span>
              </span>)}
            </span>
            <ChevronRight size={16} aria-hidden className="muted"/>
          </button>
        </li>)}
      </ul>
    </div>}
  </section>;
}

function Results({
  workspace,
  focus,
  projects,
  pendingUpdate,
  crmConfigured,
  rows,
  query,
  refresh,
  review,
  preview,
}: {
  workspace: string;
  focus?: TeamFocus;
  projects: Project[];
  pendingUpdate: boolean;
  crmConfigured: boolean;
  rows: Candidate[];
  query: string;
  refresh: () => void;
  review?: Review;
  preview?: boolean;
}) {
  const [status, filter] = useState("");
  const [role, setRole] = useState("");
  const [trade, setTrade] = useState("");
  const pack=focus?.packages.find(p=>p.trade===trade);
  const [selected, open] = useState<Candidate | null>(null);
  const [target, check] = useState<Target | null>(null);
  const [targetRevision,resetTarget]=useState(0);
  const [companyTrade,setCompanyTrade]=useState("");
  const [comparisonDate,setComparisonDate]=useState("");
  const since=siteDate(comparisonDate) && comparisonDate<=londonDay(Date.now()) ? comparisonDate : undefined;
  const scope = useMemo(
    () => target && companyResearch(rows, target.company, target.domain),
    [rows, target],
  );
  const blocked = scope?.state === "ambiguous" || scope?.state === "empty";
  const data = useMemo(
    () =>
      (scope?.rows ?? rows).filter(
        (r) =>
          (!status || r.decision === status) &&
          (!role || buyerRole(r.title) === role) &&
          (!trade || (focus && targetTrades(r.title,focus).includes(trade))) &&
          [r.name, r.title, r.company, r.domain]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [status, role, query, rows, scope, trade, focus],
  );
  const columns: ColumnDef<Candidate>[] = [
    {
      id: "initial",
      size: 46,
      header: "",
      cell: ({ row }) => (
        <span className="avatar tone0">{row.original.name[0]}</span>
      ),
    },
    {
      accessorKey: "name",
      header: heading<Candidate>("Candidate", UserRound),
      cell: ({ row }) => (
        <button className="name" onClick={() => open(row.original)}>
          {row.original.name}
        </button>
      ),
    },
    {
      accessorKey: "decision",
      header: heading<Candidate>("Decision", ClipboardCheck),
      cell: ({ row }) => decision(row.original),
    },
    {
      accessorKey: "title",
      header: heading<Candidate>("Job title", BriefcaseBusiness),
    },
    {
      accessorKey: "company",
      header: heading<Candidate>("Company", Building2),
    },
    { accessorKey: "domain", header: heading<Candidate>("Domain", Globe) },
    {
      id: "foundAt",
      accessorFn: row => findingDay(row.foundAt) ? Date.parse(row.foundAt) : undefined,
      sortUndefined: "last",
      header: heading<Candidate>("Found", CalendarClock),
      cell: ({ row }) => displayDate(findingDay(row.original.foundAt) ?? undefined),
    },
    {
      id: "open",
      size: 46,
      header: "",
      cell: () => <ChevronRight className="mx-auto muted" size={15} />,
    },
  ];
  const table = useReactTable({
    data,
    columns,
    getRowId: (r) => r.id,
    enableColumnResizing: false,
    initialState: {
      sorting: [{ id: "foundAt", desc: true }],
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const count = (s: string) =>
    String(data.filter((r) => r.decision === s).length);
  return (
    <>
      <div className="toolbar">
        <h1>
          <Search size={16} />
          Research results{!blocked && <span>· {data.length}</span>}
        </h1>
        <div className="actions">
          {!pendingUpdate && !!focus?.research_companies?.length && (
            <select className="field max-w-48" aria-label="Companies to research" value=""
              onChange={e=>{
                setCompanyTrade("");
                check({company:e.target.value,domain:""});
                resetTarget(n=>n+1);
              }}>
              <option value="" disabled>Team companies…</option>
              {focus.research_companies.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
          )}
          {!!focus?.packages.length && (
            <select className="field max-w-48" aria-label="Target titles by trade"
              value={trade} onChange={event=>{setCompanyTrade("");setTrade(event.target.value)}}>
              <option value="">All trade targets</option>
              {focus.packages.map(p=><option key={p.trade} value={p.trade}>{p.trade}</option>)}
            </select>
          )}
          <select
            className="field"
            aria-label="Buying role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="">All roles</option>
            {Object.entries(roleLabels).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <select
            className="field"
            aria-label="Review status"
            value={status}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All decisions</option>
            {Object.entries(labels).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
          <Button variant="outline" aria-expanded={!!target}
            onClick={() => {setCompanyTrade("");check(target ? null : { company: "", domain: "" })}}>
            <Building2 />{target ? "Clear company check" : "Check a company"}
          </Button>
          <Button onClick={refresh}>Refresh</Button>
        </div>
      </div>
      {pack && (
        <p className="text-xs muted px-4 py-2 break-words">Target titles · {pack.roles.join(", ")}. Verify employment and purchasing authority separately. Company checks include findings across all trades.</p>
      )}
      {!pendingUpdate && focus && <TeamResearch focus={focus} rows={rows}
        date={comparisonDate} setDate={setComparisonDate} since={since} select={(company,trade)=>{
        setCompanyTrade(trade);
        check({company,domain:""});
        resetTarget(n=>n+1);
      }}/>}
      {target && scope && (
        <CompanyCheck key={JSON.stringify([trade,targetRevision])} target={target} change={check} rows={rows} scope={scope} visible={data}
          role={role} initialTrade={companyTrade || trade} packages={focus?.packages ?? []} open={open} since={since} context={{projects,crmConfigured,pendingUpdate}} />
      )}
      {scope?.state==="matched" && data.length<scope.rows.length && (
        <p className="mb-2 text-sm font-medium" role="status">
          Filtered table · Showing {data.length} of {scope.rows.length}
        </p>
      )}
      {!blocked && <Stats
        hasHydrated
        stats={[
          { label: scope ? "In table" : "Candidates", value: String(data.length), icon: UserRound },
          { label: "Awaiting review", value: count("pending"), icon: Clock },
          { label: "Investigate", value: count("investigate"), icon: Eye },
          { label: "Approved", value: count("approved"), icon: CheckCircle2 },
        ]}
      />}
      <p className="muted my-3">
        Confirm current employment, project involvement and buying authority separately.
        Research approval does not authorise outreach.
      </p>
      {!blocked && <div className="register">
        <DataTable
          table={table}
          label="Research"
          onRowClick={open}
          emptyState={
            <p className="p-8 text-center">
              {rows.length
                ? "No matching results."
                : "No research results recorded in this workspace."}
            </p>
          }
        />
      </div>}
      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-end gap-3 mt-3 text-xs">
          <Button
            variant="outline"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            Previous
          </Button>
          Page {table.getState().pagination.pageIndex + 1} of{" "}
          {table.getPageCount()}
          <Button
            variant="outline"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next
          </Button>
        </div>
      )}
      {selected && (
        <RecordDrawer
          open
          onOpenChange={(v) => {
            if (!v) open(null);
          }}
          title={selected.name}
          subtitle={
            workspace + " · " + selected.title + " · " + selected.company
          }
        >
          <div>
            {decision(selected)}
            <h3>Source evidence</h3>
            <p className="mb-3">{selected.excerpt || "No excerpt recorded."}</p>
            {source(selected)}
            <dl>
              <div>
                <dt>Source type</dt>
                <dd>{selected.kind}</dd>
              </div>
              <div>
                <dt>Found</dt>
                <dd>{findingDate(selected.foundAt)}</dd>
              </div>
              <div>
                <dt>CRM comparison</dt>
                <dd>{selected.comparison.replaceAll("_", " ")}</dd>
              </div>
              <div>
                <dt>Email evidence</dt>
                <dd>{selected.emailStatus.replaceAll("_", " ")}</dd>
              </div>
              <div>
                <dt>Confidence</dt>
                <dd>
                  {Number.isFinite(selected.confidence)
                    ? Math.round(selected.confidence * 100) + "%"
                    : "Unknown"}
                </dd>
              </div>
            </dl>
            {!pendingUpdate && (
              <BuyerEvidence key={selected.id} candidate={selected} projects={projects}
                crmConfigured={crmConfigured} />
            )}
            <h3>Original research decision</h3>
            <p className="muted">
              This decision covers the recorded source only. Buying authority,
              contact restrictions and CRM records stay unchanged.
            </p>
            {["pending", "investigate"].includes(selected.decision) &&
              (review ? (
                <ReviewActions
                  key={"review-" + selected.id}
                  person={selected}
                  review={review}
                  preview={preview}
                  refresh={refresh}
                />
              ) : (
                <p className="mt-3">Review is read-only in this session.</p>
              ))}
          </div>
        </RecordDrawer>
      )}
    </>
  );
}

function ReviewActions({
  person,
  review,
  refresh,
  preview,
}: {
  person: Candidate;
  review: Review;
  refresh: () => void;
  preview?: boolean;
}) {
  const [saving, save] = useState(false);
  const [error, fail] = useState(false);
  const [selection, choose] = useState<Decision>();
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  const reasons = [
    !["missing_from_both", "pipedrive_only"].includes(person.comparison) &&
      "CRM comparison unresolved or already in the destination CRM",
    person.emailStatus !== "public_email_found" &&
      "No public work email confirmed",
    !(person.confidence >= 0.65) && "Confidence below 65% or unavailable",
  ].filter(Boolean);
  async function commit() {
    if (!selection || saving || (selection === "approved" && reasons.length))
      return;
    save(true);
    try {
      const res = await review(
        person.id,
        selection,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      );
      if (!res.ok) throw Error();
      const receipt = await res.json();
      if (
        receipt.accepted !== true ||
        receipt.decision !== selection ||
        receipt.crmWritebackAuthorized !== false
      )
        throw Error();
      if (!controller.signal.aborted) refresh();
    } catch {
      if (!controller.signal.aborted) fail(true);
    }
  }
  if (error)
    return (
      <p className="mt-4" role="alert">
        Decision unconfirmed.{" "}
        <Button variant="outline" onClick={refresh}>
          Reload research
        </Button>
      </p>
    );
  return (
    <div className="mt-5 space-y-3">
      {preview && (
        <p className="text-sm muted">
          Preview only. Decisions reset on page reload.
        </p>
      )}
      {!!reasons.length && (
        <p className="text-sm">Approval unavailable: {reasons.join(". ")}.</p>
      )}
      {selection ? (
        <>
          <p>
            Original finding for {person.name} · {labels[selection]}
          </p>
          <Button disabled={saving} onClick={commit}>
            {saving ? "Saving…" : "Confirm decision"}
          </Button>
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => choose(undefined)}
          >
            Cancel
          </Button>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!!reasons.length}
            onClick={() => choose("approved")}
          >
            Approve finding
          </Button>
          {person.decision !== "investigate" && (
            <Button variant="outline" onClick={() => choose("investigate")}>
              Investigate
            </Button>
          )}
          <Button variant="outline" onClick={() => choose("rejected")}>
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}
