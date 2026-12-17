import { useEffect, useMemo, useRef, useState } from "react";
import { RecordDrawer } from "sitefinder-ui";
import { Button } from "@/components/ui/button";
import { CompanyResearch } from "./research";
import { PackageEnquiry } from "./package-enquiry";
import { recordedPackage } from "./package-review";
import { QuoteCommitments } from "./quote-commitments";
import { TenderComparison } from "./tender-comparison";
import { SupplyReview } from "./supply-review";
import { PursuitReview } from "./pursuit-review";
import { ChannelReview, type TeamFocus } from "./team-focus";
import { sameSettings } from "../../src/teamProposal.js";
import { correspondencePractice } from "../../src/teamFocus.js";
import { manualSearch } from "../../src/morning.js";
import {
  assignmentLabels, assignmentStatus, awardResearch, buyerResearch, callPreparation, changeReview, checkedConversationReference, contractorChangeAt, tenderBidderCheck, projectTaskHold,
  companyContactCount, contractorId, contractorProjects, discoveryTime, changeTime, compareStamp, importChecks, importLabels, matchesContact, projectActions, projectChanges, siteCheckNeeded, siteDate,
} from "../../src/projectInbox.js";
import {
  buyerActions,
  displayDate,
  finishLabel,
  programme,
  title,
  type Project,
  type RelatedActivity,
  type Detail,
  type Team,
  type Read,
} from "./projects";

function contactCheck(project: Project, changed: boolean, ready: boolean) {
  const activity = project.Contact;
  if (activity?.label === "Do not contact") return "Do not contact";
  if (changed) return "Refresh required";
  if (!ready) return "Check site details";
  if (!activity || activity.referenceConflict || activity.label === "History unavailable") return "Check history";
  if (project.SiteClosed) return "Site closed";
  if (siteCheckNeeded(project)) return "Check site details";
  if (assignmentStatus(project) === "other") return "Assigned elsewhere";
  if (activity.label === "Check other job") return "Check other job";
  if (activity.bounceReview) return "Check bounce";
  if (activity.label === "Reply received" || activity.last?.label === "Reply received") return "Review reply";
  if (activity.group === "review") return "Contact on hold";
  if (matchesContact(project, "queued")) return "Check queue";
  if (assignmentStatus(project) === "verify") return "Check assignment";
  if (tenderBidderCheck(project)) return "Check bidder";
  if (project.Package?.check_contractor) return "Check award";
  if (activity.quoteReview || project.Package?.quote_status) return "Check quote";
  return "Check owner";
}

function ConversationLookup({ reference, focus, children }: {
  reference: string; focus?: TeamFocus; children?: React.ReactNode;
}) {
  const [message, setMessage] = useState("");
  const steps=manualSearch(focus);
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setMessage("Reference copied.");
    } catch {
      setMessage("Select and copy the reference above.");
    }
  }
  return (
    <section className="my-3 rounded-lg border p-3 space-y-2 text-sm" aria-label="Find correspondence">
      <strong>Find correspondence</strong>
      {children ?? <>
        <p>No verified email link. {steps.search}</p>
        <p className="muted">{steps.crm_step}</p>
        <p className="muted">{steps.mail_step}</p>
      </>}
      <div className="flex flex-wrap items-center gap-2">
        <code className="select-all">{reference}</code>
        <Button size="sm" variant="outline" onClick={copy}>Copy project reference</Button>
      </div>
      <small role="status">{message}</small>
      <small className="muted">A missing thread does not mean nobody has been in touch.</small>
    </section>
  );
}

function TeamNote({
  team,
  project,
  read,
}: {
  team: string;
  project: string;
  read: Read;
}) {
  const [note, setNote] = useState<string | null>();
  const [draft, edit] = useState<string | null>(null);
  const [canEdit, allow] = useState(false);
  const [saving, busy] = useState(false);
  const [message, notify] = useState("");
  const [revision, reload] = useState(0);
  const [lifetime] = useState(() => new AbortController());
  useEffect(() => () => lifetime.abort(), [lifetime]);
  const path = "notes/" + encodeURIComponent(project);
  const [failed, fail] = useState(false);
  useEffect(() => {
    allow(false);
    fail(false);
    setNote(undefined);
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      fail(true);
    }, 15000);
    async function load() {
      try {
        const response = await read(
          team,
          "notes/" + encodeURIComponent(project),
          request.signal,
        );
        if (!response.ok) throw Error();
        const { note, canEdit } = await response.json();
        if (note !== null && typeof note !== "string") throw Error();
        if (!request.signal.aborted) {
          setNote(note);
          allow(canEdit === true);
        }
      } catch {
        if (!request.signal.aborted) fail(true);
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [team, project, read, revision]);
  async function save() {
    if (saving || !canEdit || note === undefined || !draft?.trim()) return;
    busy(true);
    notify("");
    try {
      const result = await read(
        team,
        path,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)]),
        { previous: note, note: draft },
      );
      if (result.status === 409) {
        notify(
          "The note changed. Compare the latest note with your draft before saving.",
        );
        reload((n) => n + 1);
      } else if (result.status === 204) {
        setNote(draft);
        edit(null);
        notify("Note saved.");
      } else throw Error();
    } catch {
      notify("Save not confirmed. Check the latest note before retrying.");
      reload((n) => n + 1);
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <h3>Team note</h3>
      {failed ? (
        <p role="alert">
          Team note unavailable.{" "}
          <Button
            variant="outline"
            size="sm"
            onClick={() => reload((n) => n + 1)}
          >
            Reload note
          </Button>
        </p>
      ) : note === undefined ? (
        <p role="status">Loading note…</p>
      ) : (
        <p className="whitespace-pre-wrap rounded-md bg-muted p-3">
          {note || "No note recorded."}
        </p>
      )}
      {message && (
        <p className="my-2" role="status">
          {message}
        </p>
      )}
      {draft !== null ? (
        <div className="grid gap-2 mt-3">
          <label>
            Your draft
            <textarea
              autoFocus
              className="block w-full mt-1 p-3 border rounded-md bg-background"
              rows={4}
              maxLength={5000}
              disabled={saving}
              value={draft}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <small>
            Shared with this team only. Save before leaving this page.
          </small>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!canEdit || saving || !draft.trim() || draft === note}
              onClick={save}
            >
              {saving ? "Saving…" : "Save note"}
            </Button>
            <Button
              size="sm"
              disabled={saving}
              variant="ghost"
              onClick={() => {
                edit(null);
                notify("");
              }}
            >
              Discard draft
            </Button>
          </div>
        </div>
      ) : (
        canEdit &&
        note !== undefined && (
          <Button
            className="mt-2"
            size="sm"
            variant="outline"
            onClick={() => {
              notify("");
              edit(note ?? "");
            }}
          >
            {note ? "Edit note" : "Add note"}
          </Button>
        )
      )}
    </>
  );
}

function OtherProjects({ rows }: { rows: Project[] }) {
  return (
    <details className="my-3 rounded-lg border p-3 text-sm">
      <summary className="font-semibold cursor-pointer">Other contractor projects · {rows.length}</summary>
      <p className="muted my-2">
        {rows.length > 3 && "Showing the three newest. "}
        Same CCS contractor ID. Site activity may involve a different person or company.
      </p>
      <ul>
        {rows.slice(0, 3).map(project => {
          const contact = project.Contact;
          const review = matchesContact(project, "review");
          const reference = checkedConversationReference(project);
          return (
            <li key={project.Id} className="border-t py-2 last:pb-0 space-y-1">
              <b>{project.Name || "Unnamed project"}</b>
              <p className="muted">{reference}
                {discoveryTime(project) !== undefined && " · First seen " + displayDate(project.FirstSeenAt)}
              </p>
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {review && <span className="status tone4">Needs review</span>}
                <span className={review ? "bad font-semibold" : ""}>{contact?.label}</span>
                {matchesContact(project, "queued") && contact?.label !== "In queue" &&
                  <span className="status tone0">In queue</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function ProjectDrawer({
  project: listed,
  focus,
  projects,
  related,
  pendingUpdate,
  workspace,
  read,
  today,
  close,
  company,
}: {
  project: Project;
  projects: Project[];
  focus?: TeamFocus;
  pendingUpdate: boolean;
  workspace: Team;
  read: Read;
  today: string;
  close: () => void;
  company: (p: Project) => void;
  related?: RelatedActivity;
}) {
  const team = workspace.id;
  const [detail, setDetail] = useState<Detail | null>(null);
  // A reply, opt-out or review hold may arrive between listing and opening.
  // Never use an older “no contact” row to offer a draft after a failed read.
  const manager = [detail?.SiteManagerFirstName, detail?.SiteManagerLastName]
    .filter(Boolean).join(" ").trim();
  const p: Project = detail ? {
    ...detail, Name: detail.Name ?? "",
    SiteContact: manager ? { name: manager, role: detail.SiteManagerJobTitle || "Site contact" } : undefined,
  } : listed;
  const changes = projectChanges(listed, detail);
  const gaps=importChecks(p);
  const sourceChanged = detail !== null && (listed.PublicationDate !== detail.PublicationDate ||
    listed.ProjectType !== detail.ProjectType);
  const identityChanged = changes.contractor || changes.client || changes.site || sourceChanged;
  const checkChanged = detail !== null && detail.SiteDetailsCheckedAt !== listed.SiteDetailsCheckedAt;
  const refresh = pendingUpdate || identityChanged || checkChanged || changes.history || changes.package;
  const latestChange=detail && !refresh ? changeReview(p) : null;
  const contractorChange=detail && !refresh ? contractorChangeAt(p) : undefined;
  const reference = detail && !refresh && checkedConversationReference(p);
  const prep = detail && !refresh && callPreparation(p);
  const [failed, setFailed] = useState(false);
  const [previewRequest, setPreviewRequest] = useState(0);
  function recheckForPreview() {
    setDetail(null);
    setFailed(false);
    setPreviewRequest(value => value + 1);
  }
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      setFailed(true);
    }, 15000);
    async function load() {
      try {
        const response = await read(
          team,
          "projects/" + encodeURIComponent(p.Id),
          request.signal,
        );
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data?.Id !== listed.Id || !sameSettings(data.contactChannels,focus?.channels) ||
            !sameSettings(data.correspondencePractice,correspondencePractice(focus))) throw Error();
        if (!request.signal.aborted) setDetail(data);
      } catch {
        if (!request.signal.aborted) setFailed(true);
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [team, p.Id, read, previewRequest, focus]);
  const otherProjects = useMemo<Project[] | null>(() => reference && !failed
    ? contractorProjects(projects, listed) : null, [reference, failed, projects, listed]);
  // The register's aggregate can also include a disputed project reference.
  const relatedVerified = otherProjects && related && related.count === companyContactCount(otherProjects)
    && (!related.latest || checkedConversationReference(related.latest));
  const category = identityChanged ? null : buyerResearch(p);
  const finish = !pendingUpdate && detail?.SiteDetailsAvailable && !checkChanged && finishLabel(p);
  const buyer = category && buyerActions[category];
  const packageReview = pendingUpdate || !detail || identityChanged ? undefined
    : workspace.previewPackage?.(p) ?? recordedPackage(p);
  const contents = useRef<HTMLDivElement>(null);
  const [section, selectSection] = useState("");
  const alert = contactCheck(p, !!refresh, !!detail && !failed);
  const canReview = !!reference && !failed && !!focus?.qualification;
  const canCompareDates = !!reference && !failed;
  const actions = projectActions(p);
  const awardTarget = reference && !failed ? awardResearch(p) : null;
  const canResearch = (!!p.MainContractor || !!awardTarget) && !!detail && !refresh && !failed;
  // Keep the sections mounted so a jump never drops an unsaved note or a
  // private comparison. Focus stays inside this drawer, even on mobile.
  function jump() {
    const target = contents.current?.querySelector<HTMLElement>(`[data-part="${section}"]`);
    selectSection("");
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }
  return (
    <RecordDrawer
      title={title(p)}
      subtitle={
        workspace.name +
        " · CCS " +
        p.Id.replace(/^site/, "") +
        " · " +
        programme(p, today)
      }
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <div ref={contents} className="break-words [&_:focus]:scroll-mt-20">
        <div role="navigation" className="sticky top-0 z-10 flex items-center gap-2 border-y bg-background py-2 mb-3"
          aria-label="Project sections">
          <select className="field min-w-0 h-10 flex-1" aria-label="Jump to section" value={section}
            onChange={e => selectSection(e.target.value)}>
            <option disabled value="">Jump to section…</option>
            <option value="summary">Overview</option>
            {packageReview && <option value="package">Package and tenders</option>}
            {reference && !failed && <option value="supply">Supply enquiry</option>}
            <option value="project">Project and site</option>
            <option value="notes">Team note</option>
            {canResearch && <option value="buyers">Buyer research</option>}
            {canReview && <option value="fit">Opportunity fit</option>}
            {canCompareDates && <option value="dates">{p.Contact?.quoteReview ? "Quote follow-up" : "Project follow-up"}</option>}
            {prep && <option value="call">Call preparation</option>}
            <option value="outreach">Contact history</option>
            {otherProjects && otherProjects.length > 0 && <option value="related">Other projects</option>}
          </select>
          <Button size="sm" type="button" variant="outline" disabled={!section} onClick={jump}>Go</Button>
          <span aria-live="polite" className={"max-w-[36%] text-xs font-semibold " +
            (alert === "Do not contact" ? "bad" : alert === "Check owner" ? "muted" : "amber")}>{alert}</span>
        </div>
        <div data-part="summary" tabIndex={-1} className="scroll-mt-20">
        {pendingUpdate && (
          <p role="status" className="text-sm rounded-md bg-muted p-3">
            Workspace updates available. Save any draft before closing this
            project. The list will refresh when you close it.
          </p>
        )}
        {sourceChanged ? (
          <p role="status">Source details changed. Refresh the register to confirm the project type and publication date.</p>
        ) : changes.client || changes.site ? (
          <p role="status">Client, site or programme changed. Refresh the register before drafting.</p>
        ) : changes.contractor || changes.package ? (
          <p role="status">Contractor or package details changed. Refresh the register before drafting.</p>
        ) : changes.history && assignmentStatus(listed) !== assignmentStatus(p) ? (
          <p role="status">Project assignment changed. Refresh the register before drafting.</p>
        ) : changes.history && (
          <p role="status">Contact history changed. Refresh the register before drafting.</p>
        )}
        {detail && !refresh && !failed && <div className="mb-3 grid gap-1 text-xs">
          <p className="font-semibold">{assignmentLabels[assignmentStatus(p)]} · SiteFinder</p>
          <p>{!p.Contact || p.Contact.referenceConflict ? "Check project history" :
            p.Contact.label === "Do not contact" ? "Keep the contact block in place." : p.Contact.label}</p>
          {p.Contact?.projectTasks && <p className="amber">{projectTaskHold(p)}</p>}
          {p.Contact?.projectTaskDay && <p>Earliest open task · {displayDate(p.Contact.projectTaskDay)}</p>}
          {p.Contact?.bounceReview && <p role="status" className="amber">
            Check the bounce with the mailbox owner. An earlier send does not confirm delivery. Pause follow-up and do not try another channel.
          </p>}
          {projectActions(p).map(action=>
            <p key={action.label}>{action.label} · {displayDate(action.at)}</p>)}
        </div>}
        </div>
        {packageReview && <div data-part="package" tabIndex={-1} className="scroll-mt-20">{packageReview.panel}</div>}
        {detail && !refresh && <TenderComparison key={JSON.stringify([team,p.Id])}
          listedAward={packageReview?.award} trade={p.Package?.trade} today={today}/>}
        {reference && !failed && <div data-part="supply" tabIndex={-1} className="scroll-mt-20">
          <SupplyReview key={JSON.stringify([team,p.Id])}/>
        </div>}
        <h3 data-part="project" tabIndex={-1} className="scroll-mt-20">Project</h3>
        <dl className="[&_dt]:pr-3">
          <div>
            <dt>{packageReview ? "CCS contractor" : "Main contractor"}</dt>
            <dd>{changes.contractor ? "Changed · refresh to confirm" : p.MainContractor || "—"}</dd>
          </div>
          <div>
            <dt>Client</dt>
            <dd>{changes.client ? "Changed · refresh to confirm" : p.Client || "—"}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>
              {(!pendingUpdate &&
                detail && !checkChanged &&
                (detail?.Address || detail?.LocalAuthority)) ||
                p.LaId || "—"}
            </dd>
          </div>
          <div>
            <dt>First seen</dt>
            <dd>{discoveryTime(p)===undefined?"Unconfirmed":displayDate(p.FirstSeenAt)}</dd>
          </div>
          <div>
            <dt>Last update or return</dt>
            <dd>{changeTime(p)===undefined?"Unconfirmed":
              compareStamp(p.LastChangedAt,p.FirstSeenAt)===0?"No later update recorded":displayDate(p.LastChangedAt)}</dd>
          </div>
          {latestChange && <div className="col-span-full">
            <dt>Latest listing change</dt>
            <dd>{latestChange.labels.join(" · ")}<small className="block muted">{latestChange.check}</small></dd>
          </div>}
          {contractorChange && <div>
            <dt>Contractor listing last changed</dt>
            <dd>{displayDate(contractorChange)}<small className="block muted">Observed at import. Check the appointment separately.</small></dd>
          </div>}
          {gaps.length>0 && <div>
            <dt>Import checks</dt>
            <dd className="amber">{gaps.map((code:string)=>importLabels[code as keyof typeof importLabels]).join(" · ")}</dd>
          </div>}
          <div>
            <dt>Source publication</dt>
            <dd>{pendingUpdate || identityChanged ? "Refresh to confirm" :
              p.PublicationDate ? displayDate(p.PublicationDate) : "Unknown"}</dd>
          </div>
          <div>
            <dt>Project type</dt>
            <dd>{pendingUpdate || identityChanged ? "Refresh to confirm" : p.ProjectType ?? "Unknown"}</dd>
          </div>
          <div>
            <dt>Site start</dt>
            <dd>{displayDate(siteDate(p.SiteStartDate) ?? undefined)}</dd>
          </div>
          <div>
            <dt>Site finish</dt>
            <dd>{displayDate(siteDate(p.SiteEndDate) ?? undefined)}{finish && " · " + finish}</dd>
          </div>
        </dl>
        {!p.SiteClosed && !pendingUpdate && (
          <p className="muted">
            {finish ? "Site completion only." : "Site finish unverified."} Confirm the package start, buying deadline and award with the contractor before planning a follow-up.
          </p>
        )}
        {pendingUpdate || identityChanged ? (
          <p className="muted">
            Site contact hidden until the project list refreshes.
          </p>
        ) : failed ? (
          <p role="alert">Additional site details unavailable.</p>
        ) : !detail ? (
          <p role="status">Loading site details…</p>
        ) : p.SiteClosed || detail.SiteClosed ? (
          <p className="muted">Site closed. Contact details withheld.</p>
        ) : detail.PreviousSiteCheckAt ? (
          <p className="muted">
            Last checked {displayDate(detail.PreviousSiteCheckAt)}. The latest
            import didn’t confirm this site. Check the project and buyer before
            contacting anyone.
          </p>
        ) : detail.SiteDetailsAvailable === false ||
          !detail.SiteDetailsCheckedAt ? (
          <p className="muted">
            Site details not checked. Confirm the programme and site contact
            before outreach.
          </p>
        ) : checkChanged ? (
          <p role="status">
            Site details changed. Close and refresh before using the contact.
          </p>
        ) : (
          <>
            {detail.SiteDetailsCheckedAt && (
              <p className="muted">
                Site details checked {displayDate(detail.SiteDetailsCheckedAt)}
              </p>
            )}
            <p>{detail.Summary || detail.ContractorText}</p>
            <h3>Site contact</h3>
            <div>
              {manager || "Name not published"}
              <small>{detail.SiteManagerJobTitle}</small>
            </div>
            <p>{detail.SiteManagerPhone || "Phone not published"}</p>
            {buyer ? (
              <div className="my-3 rounded-lg border p-3 text-sm">
                <strong>Buyer research · {buyer.label}</strong>
                <p>{buyer.action}</p>
              </div>
            ) : (
              <small className="muted">
                A named site contact may not be the buyer for this package.
              </small>
            )}
          </>
        )}
        <div data-part="notes" tabIndex={-1} className="scroll-mt-20">
          <TeamNote team={team} project={p.Id} read={read} />
        </div>
        {canResearch && (
          <div data-part="buyers" tabIndex={-1} className="scroll-mt-20">
            {awardTarget && <section aria-label="Main award research" className="mt-4 rounded-lg border p-3 text-sm">
              <b className="break-words">Main award · {awardTarget.company_check.company}</b>
              <p className="muted break-words">{p.Package?.stage_source}</p>
              <p className="mt-2">Confirm the main award and who buys this package. The package outcome needs separate evidence.</p>
              {awardTarget.pricing_company==="different_name" &&
                <p className="mt-1 amber break-words">Keep the original {p.Package?.quote_status==="Returned"?"quote":"pricing"} with {p.Package?.priced_for}.
                  Keep each bidder’s details confidential.</p>}
              <CompanyResearch key={awardTarget.company_check.company} team={team} read={read}
                company={awardTarget.company_check.company} project={p} award crmConfigured={focus?.crm !== "not_configured"} />
            </section>}
            {p.MainContractor && awardTarget?.listed_contractor!=="same_name" && <>
              {awardTarget && <p className="mt-4 break-words text-sm">CCS listing · {p.MainContractor}</p>}
              <CompanyResearch team={team} read={read} company={p.MainContractor}
                project={p} crmConfigured={focus?.crm !== "not_configured"} />
            </>}
          </div>
        )}
        {canReview && focus && (
          <div data-part="fit" tabIndex={-1} className="scroll-mt-20">
            <PursuitReview key={JSON.stringify([team,p.Id,focus])} project={p} focus={focus} />
          </div>
        )}
        {(p.Contact?.quoteReview || canCompareDates) && (
          <div data-part="dates" tabIndex={-1} className="my-3 rounded-lg border p-3 text-sm">
            {p.Contact?.quoteReview ? <>
              <strong>{p.Contact.quoteReview.source === "package"
                ? "Package quote · internal review"
                : "Quoting · internal review"}</strong>
              <p>
                {p.Contact.quoteReview.at
                  ? "Review date: " + displayDate(p.Contact.quoteReview.at)
                  : "No review date recorded."}
              </p>
              <p className="muted">
                Check the tender board for the return date, buyer and award.
                A team action or trade start is not a quote deadline.
              </p>
            </> : <strong className="block">Project follow-up</strong>}
            {canCompareDates && <QuoteCommitments key={JSON.stringify([team,p.Id,p.Contact?.quoteReview,actions,focus?.time_zone,
              p.Contact?.assignment,p.Contact?.projectTasks,p.Contact?.projectTaskDay])}
              assignment={assignmentStatus(p)} taskWarning={projectTaskHold(p)} taskDay={p.Contact?.projectTaskDay}
              recorded={p.Contact?.quoteReview?.at} zone={focus?.time_zone} actions={actions}/>}
          </div>
        )}
        {prep && (
          <section data-part="call" tabIndex={-1} aria-label="Call preparation" className="scroll-mt-20 my-3 rounded-lg border p-3 text-sm space-y-2">
            <strong>Before a call · Team history not checked</strong>
            <p>
              SiteFinder · {assignmentLabels[assignmentStatus(p)]}
              {["mine","other"].includes(assignmentStatus(p)) && p.Contact?.assignment?.trackingUpdatedAt &&
                " · Tracking updated " + displayDate(p.Contact.assignment.trackingUpdatedAt)}
            </p>
            <ul className="list-disc pl-4 space-y-1">
              {prep.checks.map(check => <li key={check}>{check}</li>)}
              <li>{prep.handover}</li>
              {prep.award_check && <li>{prep.award_check}</li>}
            </ul>
            <details>
              <summary className="cursor-pointer font-medium">Questions for your team</summary>
              <ul className="list-disc pl-4 mt-2 space-y-1">
                {prep.team_questions.map(question => <li key={question}>{question}</li>)}
              </ul>
            </details>
          </section>
        )}
        <h3 data-part="outreach" tabIndex={-1} className="scroll-mt-20">Outreach</h3>
        {focus?.channels && <div className="rounded-lg border p-3 my-2"><ChannelReview channels={focus.channels} /></div>}
        {p.Contact?.referenceConflict && (
          <p role="alert">
            Two project references may point to this site. Check the original
            records with your team before linking a task or contacting anyone.
          </p>
        )}
        {reference && (
          <ConversationLookup key={team + reference} reference={reference} focus={focus}>
            {workspace.previewCorrespondence?.(p)}
          </ConversationLookup>
        )}
        {detail && !refresh && !reference && !p.Contact?.referenceConflict && (
          <p className="text-sm muted">Mailbox reference unavailable. Refresh the project history before linking correspondence.</p>
        )}
        {p.Contact?.label !== "Do not contact" && (
          <p>{p.Contact?.label || "Contact history unavailable"}</p>
        )}
        {p.Contact?.queued && (
          <p className="text-sm muted">
            In queue · Review the pending outreach before any further action.
            This is not confirmation of a send.
          </p>
        )}
        {p.Contact?.label === "Check other job" && (
          <p className="text-sm muted">
            The same address appears on another job. Check recent calls, emails,
            pending work and who owns the conversation. Confirm who was reached
            and any promised callback before following up.
          </p>
        )}
        {(p.Contact?.last || p.Contact?.next) && (
          <dl>
            {p.Contact.last && (
              <div>
                <dt>Last contact</dt>
                <dd>
                  {p.Contact.last.label} · {displayDate(p.Contact.last.at)}
                </dd>
              </div>
            )}
            {projectActions(p).map((action,index)=>(
              <div key={action.label}>
                <dt>{index===0 ? "Next action" : "Also scheduled"}</dt>
                <dd>
                  {action.label} · {displayDate(action.at)}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {related && relatedVerified && (
          <div className="my-3 rounded-lg border p-3 text-sm">
            <strong>
              {packageReview ? "Same CCS contractor" : "Same main contractor"} · {related.count} other{" "}
              {related.count === 1 ? "job" : "jobs"} with contact
            </strong>
            {related.latest && (
              <p>
                Latest dated activity: {title(related.latest)} ·{" "}
                {related.latest.Contact?.last?.label} ·{" "}
                {displayDate(related.latest.Contact?.last?.at)}
              </p>
            )}
            <small>
              Check who your team spoke to. The contact may be a different
              person or company.
            </small>
          </div>
        )}
        {otherProjects && otherProjects.length > 0 && (
          <div data-part="related" tabIndex={-1} className="scroll-mt-20"><OtherProjects rows={otherProjects} /></div>
        )}
        {p.Contact?.group === "none" && detail && !refresh && (
          <p className="muted">Check {focus?.crm === "external" ? "the CRM" : "your team records"} for the owner, previous contact and agreed callbacks.</p>
        )}
        <PackageEnquiry
          focus={focus}
          recheck={recheckForPreview}
          checking={previewRequest > 0 && !detail && !failed}
          workspace={workspace}
          project={p}
          detail={detail}
          today={today}
          pendingUpdate={refresh || !detail}
        />
        {p.MainContractor && detail && !identityChanged && !pendingUpdate && (
          <Button className="mt-6 w-full" onClick={() => company(p)}>
            {packageReview?.checkContractor
              ? "View CCS projects for " + p.MainContractor
              : contractorId(p)
              ? "View all projects for this contractor"
              : "View projects matching this name"}
          </Button>
        )}
      </div>
    </RecordDrawer>
  );
}
