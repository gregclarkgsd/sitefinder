import { useEffect, useState } from "react";
import { RecordDrawer } from "sitefinder-ui";
import { Button } from "@/components/ui/button";
import { CompanyResearch } from "./research";
import {
  displayDate,
  programme,
  title,
  type Project,
  type Detail,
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
  const [failed, fail] = useState(false);
  useEffect(() => {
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
        const { note } = await response.json();
        if (note !== null && typeof note !== "string") throw Error();
        if (!request.signal.aborted) setNote(note);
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
  }, [team, project, read]);
  return (
    <>
      <h3>Team note</h3>
      {failed ? (
        <p role="alert">Team note unavailable.</p>
      ) : note === undefined ? (
        <p role="status">Loading note…</p>
      ) : (
        <p className="whitespace-pre-wrap rounded-md bg-muted p-3">
          {note || "No note recorded."}
        </p>
      )}
    </>
  );
}

export function ProjectDrawer({
  project: p,
  team,
  read,
  today,
  close,
  company,
}: {
  project: Project;
  team: string;
  read: Read;
  today: string;
  close: () => void;
  company: (s: string) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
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
  const manager = [detail?.SiteManagerFirstName, detail?.SiteManagerLastName]
    .filter(Boolean)
    .join(" ");
  return (
    <RecordDrawer
      title={title(p)}
      subtitle={
        "CCS " + p.Id.replace(/^site/, "") + " · " + programme(p, today)
      }
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <div className="break-words">
        <h3>Project</h3>
        <dl>
          <div>
            <dt>Main contractor</dt>
            <dd>{p.MainContractor || "—"}</dd>
          </div>
          <div>
            <dt>Client</dt>
            <dd>{p.Client || "—"}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>
              {detail?.Address || detail?.LocalAuthority || p.LaId || "—"}
            </dd>
          </div>
          <div>
            <dt>First seen</dt>
            <dd>{displayDate(p.FirstSeenAt)}</dd>
          </div>
          <div>
            <dt>Site start</dt>
            <dd>{displayDate(p.SiteStartDate)}</dd>
          </div>
          <div>
            <dt>Site finish</dt>
            <dd>{displayDate(p.SiteEndDate)}</dd>
          </div>
        </dl>
        {failed ? (
          <p role="alert">Additional site details unavailable.</p>
        ) : !detail ? (
          <p role="status">Loading site details…</p>
        ) : (
          <>
            <p>{detail.Summary || detail.ContractorText}</p>
            <h3>Site contact</h3>
            <div>
              {manager || "Name not published"}
              <small>{detail.SiteManagerJobTitle}</small>
            </div>
            <p>{detail.SiteManagerPhone || "Phone not published"}</p>
          </>
        )}
        <TeamNote team={team} project={p.Id} read={read} />
        {p.MainContractor && (
          <CompanyResearch team={team} read={read} company={p.MainContractor} />
        )}
        <h3>Outreach</h3>
        <p>{p.Contact?.label || "Contact history unavailable"}</p>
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
        <p className="muted">
          {p.Contact?.group === "queued"
            ? "In the queue, not confirmed sent."
            : p.Contact?.group === "contacted"
              ? "Activity recorded for this project."
              : p.Contact?.group === "review"
                ? "Hold outreach. Review the project history."
                : "Check the CRM before making contact."}
        </p>
        {p.MainContractor && (
          <Button
            className="mt-6 w-full"
            onClick={() => company(p.MainContractor!)}
          >
            View all projects for this contractor
          </Button>
        )}
      </div>
    </RecordDrawer>
  );
}
