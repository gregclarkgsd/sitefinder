import { useEffect, useState } from "react";
import { RecordDrawer } from "sitefinder-ui";
import { Button } from "@/components/ui/button";
import { CompanyResearch } from "./research";
import { PackageEnquiry } from "./package-enquiry";
import { recordedPackage } from "./package-review";
import { buyerResearch, contractorId, siteDate } from "../../src/projectInbox.js";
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

export function ProjectDrawer({
  project: listed,
  related,
  pendingUpdate,
  workspace,
  read,
  today,
  close,
  company,
}: {
  project: Project;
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
    ...listed, Contact: detail.Contact, Package: detail.Package,
    SiteContact: manager ? { name: manager, role: detail.SiteManagerJobTitle || "Site contact" } : undefined,
  } : listed;
  const contractorChanged = detail !== null && (
    listed.MainContractor !== detail.MainContractor ||
    contractorId(listed) !== contractorId(detail)
  );
  const packageChanged = detail !== null &&
    JSON.stringify(listed.Package) !== JSON.stringify(detail.Package);
  const historyChanged = detail !== null && (
    listed.Contact?.label !== detail.Contact?.label ||
    listed.Contact?.group !== detail.Contact?.group ||
    listed.Contact?.contacted !== detail.Contact?.contacted ||
    listed.Contact?.queued !== detail.Contact?.queued ||
    JSON.stringify(listed.Contact?.quoteReview) !== JSON.stringify(detail.Contact?.quoteReview)
  );
  const [failed, setFailed] = useState(false);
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
        if (data?.Id !== listed.Id) throw Error();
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
  }, [team, p.Id, read]);
  const category = contractorChanged ? null : buyerResearch(p);
  const finish = !pendingUpdate && finishLabel(p);
  const buyer = category && buyerActions[category];
  const packageReview = pendingUpdate || !detail || contractorChanged ? undefined
    : workspace.previewPackage?.(p) ?? recordedPackage(p);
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
      <div className="break-words">
        {pendingUpdate && (
          <p role="status" className="text-sm rounded-md bg-muted p-3">
            Workspace updates available. Save any draft before closing this
            project. The list will refresh when you close it.
          </p>
        )}
        {contractorChanged || packageChanged ? (
          <p role="status">Contractor or package details changed. Refresh the register before drafting.</p>
        ) : historyChanged && (
          <p role="status">Contact history changed. Refresh the register before drafting.</p>
        )}
        {p.Contact?.label === "Do not contact" && (
          <p className="bad font-semibold">Do not contact</p>
        )}
        {packageReview?.panel}
        <h3>Project</h3>
        <dl>
          <div>
            <dt>{packageReview ? "CCS contractor" : "Main contractor"}</dt>
            <dd>{contractorChanged ? "Changed · refresh to confirm" : p.MainContractor || "—"}</dd>
          </div>
          <div>
            <dt>Client</dt>
            <dd>{p.Client || "—"}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>
              {(!pendingUpdate &&
                detail?.SiteDetailsCheckedAt === p.SiteDetailsCheckedAt &&
                (detail?.Address || detail?.LocalAuthority)) ||
                p.LaId || "—"}
            </dd>
          </div>
          <div>
            <dt>First seen</dt>
            <dd>{displayDate(p.FirstSeenAt)}</dd>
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
        {pendingUpdate || contractorChanged ? (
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
        ) : detail.SiteDetailsCheckedAt !== p.SiteDetailsCheckedAt ? (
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
        <TeamNote team={team} project={p.Id} read={read} />
        {p.MainContractor && !contractorChanged && (
          <CompanyResearch team={team} read={read} company={p.MainContractor} />
        )}
        {p.Contact?.quoteReview && (
          <div className="my-3 rounded-lg border p-3 text-sm">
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
          </div>
        )}
        <h3>Outreach</h3>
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
            The same email address has recent activity, a draft, queued email,
            follow-up or unresolved history on another job. Check with the team
            before making contact. A draft or queue entry is not a sent email.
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
            {p.Contact.next && (
              <div>
                <dt>Next action</dt>
                <dd>
                  {p.Contact.next.label} · {displayDate(p.Contact.next.at)}
                </dd>
              </div>
            )}
          </dl>
        )}
        {related && !contractorChanged && (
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
        {p.Contact?.group === "none" && !contractorChanged && !packageChanged && (
          <p className="muted">Check the CRM before making contact.</p>
        )}
        <PackageEnquiry
          workspace={workspace}
          project={p}
          detail={detail}
          today={today}
          pendingUpdate={pendingUpdate || historyChanged || contractorChanged || packageChanged || !detail}
        />
        {p.MainContractor && !contractorChanged && (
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
