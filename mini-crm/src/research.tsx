import { useEffect, useMemo, useState } from "react";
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
import { heading } from "./project-grid";
import { buyerRole } from "../../src/projectInbox.js";
import {
  displayDate,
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
  const [editable, allow] = useState(false);
  const [rows, setRows] = useState<Candidate[] | null>(null);
  const [error, fail] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      fail(true);
    }, 20000);
    fail(false);
    setRows(null);
    async function fetchResults() {
      try {
        const response = await read(team, "research", request.signal);
        if (!response.ok) throw Error();
        const { results, canReview } = await response.json();
        if (!Array.isArray(results)) throw Error();
        if (!request.signal.aborted) {
          allow(canReview === true);
          setRows(results);
        }
      } catch {
        if (!request.signal.aborted) fail(true);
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
  return { rows, error, editable, refresh: () => refresh((r) => r + 1) };
}

export function Research({
  team,
  read,
  query,
  review,
  preview,
}: {
  team: Team;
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
      workspace={team.name}
      rows={rows}
      query={query}
      refresh={refresh}
      review={editable ? review : undefined}
      preview={preview}
    />
  );
}

type CompanyProps = { team: string; read: Read; company: string };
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
        {expanded ? "Hide company research" : "Review potential buyers"}
      </Button>
      {expanded && <BuyerList {...props} />}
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
function BuyerList({ team, read, company }: CompanyProps) {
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
  const normal = (s: string) => s.trim().toLowerCase();
  const people = rows
    .filter(
      (c) => c.decision !== "rejected" && normal(c.company) === normal(company),
    )
    .sort(
      (a, b) =>
        Number(buyerRole(a.title) === "other") - Number(buyerRole(b.title) === "other") ||
        a.name.localeCompare(b.name),
    );
  return (
    <div className="pt-3">
      <b>
        {company} · {people.length}{" "}
        {people.length === 1 ? "candidate" : "candidates"}
      </b>
      <p className="text-sm muted mt-1">
        {people.length
          ? "Company name matches only. Confirm who buys the package on this job before calling."
          : "No candidates to review for this name. Ask the site team who buys the package."}
      </p>
      {people.map((c) => (
        <details className="py-3 border-b" key={c.id}>
          <summary className="cursor-pointer">
            {c.name} · {c.title || "Role unknown"}
          </summary>
          <div className="mt-2 space-y-2 text-sm">
            {decision(c)}
            <p>{c.excerpt || "No excerpt recorded."}</p>
            <p>{source(c)}</p>
            <p className="muted">
              Found {displayDate(c.foundAt)} · CRM:{" "}
              {c.comparison.replaceAll("_", " ")}
            </p>
          </div>
        </details>
      ))}
    </div>
  );
}

function Results({
  workspace,
  rows,
  query,
  refresh,
  review,
  preview,
}: {
  workspace: string;
  rows: Candidate[];
  query: string;
  refresh: () => void;
  review?: Review;
  preview?: boolean;
}) {
  const [status, filter] = useState("");
  const [role, setRole] = useState("");
  const [selected, open] = useState<Candidate | null>(null);
  const data = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!status || r.decision === status) &&
          (!role || buyerRole(r.title) === role) &&
          [r.name, r.title, r.company, r.domain]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [status, role, query, rows],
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
      accessorKey: "foundAt",
      header: heading<Candidate>("Found", CalendarClock),
      cell: ({ row }) => displayDate(row.original.foundAt),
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
    String(rows.filter((r) => r.decision === s).length);
  return (
    <>
      <div className="toolbar">
        <h1>
          <Search size={16} />
          Research results<span>· {data.length}</span>
        </h1>
        <div className="actions">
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
          <Button onClick={refresh}>Refresh</Button>
        </div>
      </div>
      <Stats
        hasHydrated
        stats={[
          { label: "Candidates", value: String(rows.length), icon: UserRound },
          { label: "Awaiting review", value: count("pending"), icon: Clock },
          { label: "Investigate", value: count("investigate"), icon: Eye },
          { label: "Approved", value: count("approved"), icon: CheckCircle2 },
        ]}
      />
      <p className="muted mb-3">
        Company research only. Approval does not confirm a project assignment or
        authorise outreach.
      </p>
      <div className="register">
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
      </div>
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
                <dd>{displayDate(selected.foundAt)}</dd>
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
            <p className="muted">
              Check the employer and buying role. This decision does not link a
              project, update a CRM or send an email.
            </p>
            {["pending", "investigate"].includes(selected.decision) &&
              (review ? (
                <ReviewActions
                  key={selected.id}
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
            {person.name} · {labels[selection]}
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
            Approve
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
