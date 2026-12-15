import { useMemo, useState } from "react";
import {
  Building2,
  Users,
  HardHat,
  MapPin,
  Contact,
  ChevronRight,
  CalendarDays,
  BriefcaseBusiness,
  PhoneCall,
  Search,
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
import { companyBuyerChecks, companyContactCount, companyGroups, discoveryTime, missingSiteContact, portfolioActivity, projectSearchText, tenderBidderCheck } from "../../src/projectInbox.js";
import { CompanyResearch } from "./research";
import type { Read, Team } from "./projects";
import { type Project, day, displayDate, distinct, title } from "./projects";

type Entry = {
  key: string;
  name: string;
  role: string;
  projects: Project[];
  sourceId?: string;
  listedNames?: string[];
  sharedNames?: string[];
  unnamedProjects?: number;
  checkIdentity?: boolean;
};
const companyRef = (entry: Entry) =>
  entry.sourceId ? "CCS ID " + entry.sourceId : "Name match only";
function directoryLabel(entry:Entry) {
  if (!entry.checkIdentity) return companyRef(entry);
  const reason=(entry.listedNames?.length ?? 0)>1 ? entry.listedNames?.length+" names"
    : entry.sharedNames?.length ? "Shared name" : "Missing name";
  return reason+" · "+(entry.sourceId ? "CCS "+entry.sourceId : "No ID");
}
const projectListLabel=(entry:Entry)=>entry.name+" · "+companyRef(entry)+(entry.checkIdentity ? " · Check identity" : "");
type Section = "Companies" | "People";
function directory(projects: Project[], section: Section): Entry[] {
  if (section === "Companies") return companyGroups(projects);
  const rows = new Map<string, Entry>();
  for (const p of projects) {
    // A person is a project attribution, not an inferred CRM identity.
    if (p.SiteContact?.name)
      rows.set(p.Id, {
        key: p.Id,
        name: p.SiteContact.name,
        role: p.SiteContact.role,
        projects: [p],
      });
  }
  return Array.from(rows.values());
}
const locations = (entry: Entry) =>
  distinct(entry.projects.map((p) => p.LaId)).join(", ");
const newest = (entry: Entry) =>
  entry.projects.reduce<string | undefined>((value, p) => {
    const d = discoveryTime(p)===undefined?undefined:day(p.FirstSeenAt);
    return d && (!value || d > value) ? d : value;
  }, undefined);
function buyerChecks(entry: Entry) {
  return companyBuyerChecks(entry.projects);
}

function DirectoryResearch({entry,team,read,crmConfigured}:{
  entry:Entry; team:string; read:Read; crmConfigured:boolean;
}) {
  const [choice,choose]=useState("");
  const names=entry.listedNames ?? [entry.name];
  const selected=names.length===1 ? names[0] : names.includes(choice) ? choice : "";
  return <>
    {entry.checkIdentity && (
      <section aria-label="Check company identity" className="mt-4 space-y-2 rounded-md border p-3 text-sm break-words">
        <strong className="amber">Check company identity</strong>
        {names.length>1 && <>
          <p>CCS ID {entry.sourceId} has {names.length} names. Check the name on each project before matching buyers.</p>
          <label className="block">
            Name to research
            <select className="field mt-1 w-full min-w-0" value={selected} onChange={e=>choose(e.target.value)}>
              <option value="">Choose a listed name…</option>
              {names.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </>}
        {!!entry.sharedNames?.length && <p>
          {entry.sharedNames.join(", ")} also appears in another {entry.role.toLowerCase()} group.
          Confirm the source ID and employer before using a name match.
        </p>}
        {!!entry.unnamedProjects && <p>
          {entry.unnamedProjects} {entry.unnamedProjects===1?"project has":"projects have"} this ID but no listed name.
          The totals here cover named projects only.
        </p>}
        {selected && <p className="muted">Research covers {selected} by name only. The project list stays unchanged.</p>}
      </section>
    )}
    {selected && <CompanyResearch key={selected} crmConfigured={crmConfigured} team={team} read={read} company={selected} />}
  </>;
}

function Portfolio({ projects }: { projects: Project[] }) {
  const activity = portfolioActivity(projects);
  return (
    <section aria-label="Project activity" className="rounded-md border p-3 text-sm">
      <strong>On these projects</strong>
      <dl className="my-2 grid grid-cols-2 gap-2 [&>div]:grid-cols-1 [&>div]:gap-1 [&>div]:py-0 [&_dd]:font-semibold">
        <div><dt>Contact logged</dt><dd>{activity.jobs_with_contact ?? "Unknown"}</dd></div>
        <div><dt>Needs review</dt><dd>{activity.jobs_needing_review ?? "Unknown"}</dd></div>
        <div><dt>Still pricing</dt><dd>{activity.jobs_still_pricing ?? "Unknown"}</dd></div>
        <div><dt>Price returned</dt><dd>{activity.jobs_with_returned_price ?? "Unknown"}</dd></div>
      </dl>
      <p className="muted">Check each recipient and who owns the next conversation. Activity on a job may involve another company.</p>
    </section>
  );
}
export function Directory({
  team,
  crmConfigured,
  read,
  section,
  projects,
  query,
  open,
  showCompany,
  showGaps,
  checkBuyers,
  pendingUpdate,
  updateDrawer,
}: {
  pendingUpdate: boolean;
  crmConfigured: boolean;
  updateDrawer: (open: boolean) => void;
  section: Section;
  team: Team;
  read: Read;
  projects: Project[];
  query: string;
  open: (p: Project) => void;
  showCompany: (label: string, role: string, key: string) => void;
  showGaps: () => void;
  checkBuyers?: (label: string, role: string, key: string) => void;
}) {
  const people = section === "People";
  const [selectedKey, select] = useState<string | null>(null);
  const [role, choose] = useState("");
  const all = useMemo(() => directory(projects, section), [projects, section]);
  const selection = all.find(entry => entry.key === selectedKey);
  const roles = useMemo(() => distinct(all.map((r) => r.role)), [all]);
  const data = useMemo(
    () =>
      all.filter(
        (r) =>
          (!role || r.role === role) &&
          [
            r.name,
            r.role,
            ...r.projects.map(projectSearchText),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [all, query, role],
  );
  function inspect(entry: Entry) {
    if (people) open(entry.projects[0]);
    else {
      updateDrawer(true);
      select(entry.key);
    }
  }
  function closeCompany() {
    select(null);
    updateDrawer(false);
  }
  const columns: ColumnDef<Entry>[] = [
    {
      id: "icon",
      size: 46,
      header: "",
      cell: ({ row }) => (
        <span
          className={
            "avatar " + (people ? "" : "square ") + "tone" + (row.index % 6)
          }
        >
          {row.original.name[0]}
        </span>
      ),
    },
    {
      accessorKey: "name",
      size: 220,
      header: heading<Entry>(
        people ? "Contact" : "Company",
        people ? Users : Building2,
      ),
      cell: ({ row }) => (
        <button
          className="name"
          title={row.original.name}
          onClick={() => inspect(row.original)}
        >
          <span>
            {row.original.name}
            {!people && <small className={row.original.checkIdentity ? "block truncate amber" : "block muted"}>
              {directoryLabel(row.original)}
            </small>}
          </span>
        </button>
      ),
    },
    {
      accessorKey: "role",
      size: 187,
      header: heading<Entry>(
        people ? "Job title" : "Project role",
        BriefcaseBusiness,
      ),
    },
    {
      id: "jobs",
      header: heading<Entry>(people ? "Project" : "Projects", HardHat),
      accessorFn: (r) => (people ? title(r.projects[0]) : r.projects.length),
    },
    {
      id: "relation",
      size: 185,
      header: heading<Entry>(
        people ? "Main contractor" : "Named contacts",
        Contact,
      ),
      accessorFn: (r) =>
        people
          ? r.projects[0].MainContractor || "—"
          : r.projects.filter((p) => p.SiteContact).length,
    },
    {
      id: "area",
      header: heading<Entry>("Location", MapPin),
      accessorFn: (r) => locations(r) || "—",
      cell: ({ row }) => (
        <span
          title={locations(row.original)}
          className="block max-w-48 truncate"
        >
          {locations(row.original) || "—"}
        </span>
      ),
    },
    {
      id: "activity",
      size: 180,
      header: heading<Entry>(
        people ? "Project outreach" : "Jobs contacted",
        PhoneCall,
      ),
      accessorFn: (r) =>
        people ? r.projects[0].Contact?.label || "Unknown" : companyContactCount(r.projects),
      cell: ({ getValue }) => String(getValue() ?? "Unknown"),
      sortUndefined: "last",
    },
    {
      id: "recent",
      header: heading<Entry>("Latest project", CalendarDays),
      accessorFn: newest,
      sortUndefined: "last",
      cell: ({ row }) => displayDate(newest(row.original)),
    },
    {
      id: "open",
      size: 46,
      header: "",
      cell: () => <ChevronRight className="mx-auto muted" size={15} />,
    },
  ];
  if (!people) columns.splice(-2, 0, {
    id: "buyers",
    header: heading<Entry>("Buyer checks", Search),
    accessorFn: (r) => checkBuyers ? buyerChecks(r) : undefined,
    cell: ({getValue}) => String(getValue() ?? "—"),
    sortUndefined: "last",
  });
  const table = useReactTable({
    data,
    columns,
    getRowId: (r) => r.key,
    enableColumnResizing: false,
    initialState: {
      sorting: [{ id: people ? "recent" : "jobs", desc: true }],
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const withNames = projects.filter((p) => p.SiteContact?.name);
  const gaps = projects.filter(missingSiteContact);
  return (
    <>
      <div className="toolbar">
        <h1>
          {people ? <Users size={16} /> : <Building2 size={16} />}
          {section}
          <span>· {data.length}</span>
        </h1>
        <div className="actions">
          <select
            className="field"
            aria-label="Role"
            value={role}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All roles</option>
            {roles.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <Button
            disabled={!gaps.length}
            onClick={showGaps}
          >
            <Search />
            Find contact gaps · {gaps.length}
          </Button>
        </div>
      </div>
      <Stats
        hasHydrated
        stats={[
          {
            label: people ? "Project contacts" : "Company groups",
            value: String(all.length),
            icon: people ? Users : Building2,
          },
          {
            label: "Total projects",
            value: String(projects.length),
            icon: HardHat,
          },
          {
            label: "With a named contact",
            value: String(withNames.length),
            icon: Contact,
          },
          {
            label: "Missing site contact",
            value: String(gaps.length),
            icon: Search,
          },
        ]}
      />
      <p className="muted mb-3">
        {people
          ? "One row per project contact. Outreach refers to the project, not necessarily this person."
          : "Grouped by project role and source ID, or by name when no reliable ID exists. Contact counts refer to jobs, not confirmed conversations with this company."}
      </p>
      {!people && !checkBuyers && <p role="status" className="mb-3 muted">
        Buyer checks paused. Refresh the project register to confirm contact and package history.
      </p>}
      <div className="register">
        <DataTable
          table={table}
          label={section}
          onRowClick={inspect}
          emptyState={
            <p className="p-8 text-center">
              {!all.length && people
                ? "No named site contacts yet. Open the contact gaps to see which jobs need research."
                : "No matching records."}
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
      {selection && (
        <RecordDrawer
          open
          onOpenChange={(v) => {
            if (!v) closeCompany();
          }}
          title={selection.name}
          subtitle={
            team.name +
            " · " +
            selection.role +
            " · " +
            companyRef(selection)
          }
        >
          {pendingUpdate ? (
            <div role="status">
              <p>Company activity may have changed. Refresh before reviewing buyers or project details.</p>
              <Button className="mt-3" onClick={closeCompany}>Close and refresh</Button>
            </div>
          ) : <div>
            <Portfolio projects={selection.projects} />
            {checkBuyers && (
              <Button
                className="w-full mt-4"
                disabled={!buyerChecks(selection)}
                onClick={() => {
                  closeCompany();
                  checkBuyers(projectListLabel(selection), selection.role, selection.key);
                }}
              >
                Check project buyers · {buyerChecks(selection)}
              </Button>
            )}
            <DirectoryResearch key={JSON.stringify([team.id,selection.key,selection.listedNames,selection.sharedNames])}
              entry={selection} team={team.id} read={read} crmConfigured={crmConfigured} />
            <h3>Projects and contacts</h3>
            {selection.projects.map((p) => (
              <button
                className="w-full flex items-center justify-between gap-4 border-b text-left py-3"
                key={p.Id}
                onClick={() => {
                  select(null);
                  open(p);
                }}
              >
                <div>
                  <b>{title(p)}</b>
                  {selection.checkIdentity && <small className="block break-words">
                    {selection.role} · {selection.role==="Client" ? p.Client : p.MainContractor}
                  </small>}
                  <small>
                    {p.LaId} · {p.Contact?.label || "History unavailable"}
                  </small>
                  <div className="mt-1">
                    {p.SiteClosed ? "Site closed" : p.SiteContact?.name || "Contact needed"}
                  </div>
                  <small>{p.SiteContact?.role}</small>
                  {p.Package?.quote_status && <small className="block">
                    {p.Package.quote_status === "Returned" ? "Price returned to" : "Pricing for"} {p.Package.priced_for}
                    <span className="block amber">{tenderBidderCheck(p)?.label}</span>
                  </small>}
                  {p.Package?.awarded_to && <small className="block">
                    Main award: {p.Package.awarded_to}{p.Package.check_contractor && " · Check contractor"}
                  </small>}
                </div>
                <ChevronRight size={16} />
              </button>
            ))}
            <Button
              className="w-full mt-5"
              onClick={() => {
                closeCompany();
                showCompany(projectListLabel(selection), selection.role, selection.key);
              }}
            >
              Show in project table
            </Button>
          </div>}
        </RecordDrawer>
      )}
    </>
  );
}
