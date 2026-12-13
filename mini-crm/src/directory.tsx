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
import { missingSiteContact } from "../../src/projectInbox.js";
import { CompanyResearch } from "./research";
import type { Read, Team } from "./projects";
import { type Project, day, displayDate, distinct, title } from "./projects";

type Entry = {
  key: string;
  name: string;
  role: string;
  projects: Project[];
  confirmedId: boolean;
};
type Section = "Companies" | "People";
function directory(projects: Project[], section: Section) {
  const rows = new Map<string, Entry>();
  for (const p of projects) {
    if (section === "People") {
      // A person is a project attribution, not an inferred CRM identity.
      if (p.SiteContact?.name)
        rows.set(p.Id, {
          key: p.Id,
          name: p.SiteContact.name,
          role: p.SiteContact.role,
          projects: [p],
          confirmedId: false,
        });
      continue;
    }
    for (const [role, name, id] of [
      ["Main contractor", p.MainContractor, p.MainContractorId],
      ["Client", p.Client, p.ClientId],
    ] as const) {
      if (!name?.trim()) continue;
      const confirmedId =
        id != null && String(id).trim() !== "" && String(id) !== "0";
      const key = JSON.stringify([
        role,
        confirmedId ? "id" : "name",
        confirmedId ? String(id) : name.trim().toLowerCase(),
      ]);
      let entry = rows.get(key);
      if (!entry) {
        entry = { key, name, role, confirmedId, projects: [] };
        rows.set(key, entry);
      }
      entry.projects.push(p);
    }
  }
  return Array.from(rows.values());
}
const locations = (entry: Entry) =>
  distinct(entry.projects.map((p) => p.LaId)).join(", ");
const newest = (entry: Entry) =>
  entry.projects.reduce<string | undefined>((value, p) => {
    const d = day(p.FirstSeenAt);
    return d && (!value || d > value) ? d : value;
  }, undefined);
const tracked = (entry: Entry) =>
  entry.projects.filter(
    (p) => p.Contact?.group === "contacted" || p.Contact?.contacted,
  ).length;
function contactCount(entry: Entry) {
  return entry.projects.every((p) => p.Contact) ? tracked(entry) : undefined;
}
export function Directory({
  team,
  read,
  section,
  projects,
  query,
  open,
  showProjects,
}: {
  section: Section;
  team: Team;
  read: Read;
  projects: Project[];
  query: string;
  open: (p: Project) => void;
  showProjects: (label: string, projects: Project[]) => void;
}) {
  const people = section === "People";
  const [selection, select] = useState<Entry | null>(null);
  const [role, choose] = useState("");
  const all = useMemo(() => directory(projects, section), [projects, section]);
  const roles = useMemo(() => distinct(all.map((r) => r.role)), [all]);
  const data = useMemo(
    () =>
      all.filter(
        (r) =>
          (!role || r.role === role) &&
          [
            r.name,
            r.role,
            ...r.projects.flatMap((p) => [
              p.Name,
              p.Client,
              p.MainContractor,
              p.LaId,
              p.SiteContact?.name,
              p.SiteContact?.role,
            ]),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [all, query, role],
  );
  function inspect(entry: Entry) {
    if (people) open(entry.projects[0]);
    else select(entry);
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
          <span>{row.original.name}</span>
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
        people ? r.projects[0].Contact?.label || "Unknown" : contactCount(r),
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
            onClick={() => showProjects("Missing site contact", gaps)}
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
          : "Companies are grouped by project role and source ID, or by exact name when an ID is missing."}
      </p>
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
            if (!v) select(null);
          }}
          title={selection.name}
          subtitle={
            team.name +
            " · " +
            selection.role +
            " · " +
            (selection.confirmedId ? "Grouped by source ID" : "Name match only")
          }
        >
          <div>
            <CompanyResearch
              key={selection.key}
              team={team.id}
              read={read}
              company={selection.name}
            />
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
                  <small>
                    {p.LaId} · {p.Contact?.label || "History unavailable"}
                  </small>
                  <div className="mt-1">
                    {p.SiteClosed ? "Site closed" : p.SiteContact?.name || "Contact needed"}
                  </div>
                  <small>{p.SiteContact?.role}</small>
                </div>
                <ChevronRight size={16} />
              </button>
            ))}
            <Button
              className="w-full mt-5"
              onClick={() => showProjects(selection.name, selection.projects)}
            >
              Show in project table
            </Button>
          </div>
        </RecordDrawer>
      )}
    </>
  );
}
