import { useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  ChevronLeft,
  Building2,
  CalendarDays,
  HardHat,
  MapPin,
  CalendarClock,
  Activity,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import {
  useReactTable,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type ColumnDef,
  type HeaderContext,
  type SortingState,
} from "@tanstack/react-table";
import { DataTable } from "sitefinder-ui";
import { Button } from "@/components/ui/button";
import { buyerActions, day, displayDate, finishLabel, programme, title, type Project } from "./projects";
import {
  assignmentLabels,
  assignmentStatus,
  buyerResearch,
  contractorId,
  dailyReview,
  projectActions,
  discoveryTime,
  changeReview, changeTime,
  importChecks, importLabels,
  latestChangeFirst,
  earliestAction,
  newestFirst,
  quoteAwardLabels,
  quoteTiming,
  siteDate,
} from "../../src/projectInbox.js";
import type { PackagePreview, RelatedActivity } from "./projects";

export function heading<T = Project>(label: string, Icon: LucideIcon) {
  return ({ column, table }: HeaderContext<T, unknown>) => {
    const sort = column.getIsSorted();
    const count = table.getState().sorting.length;
    const priority = sort && count > 1 ? column.getSortIndex() + 1 : null;
    const Indicator =
      sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowUpDown;
    return (
      <button
        className="flex items-center"
        aria-description={priority ? `Sort priority ${priority} of ${count}` : undefined}
        onClick={column.getToggleSortingHandler()}
      >
        <Icon size={15} />
        {label}
        <Indicator className={sort ? "blue" : "muted"} size={13} />
        {priority && <small className="blue tabular-nums" aria-hidden="true">{priority}</small>}
      </button>
    );
  };
}
const tones: Record<string, string> = {
  Upcoming: "tone0",
  "In programme": "tone2",
  "Check dates": "tone4",
  "Past finish": "tone1",
};
export function ProjectGrid({
  data,
  related,
  today,
  open,
  company,
  mode,
  priorities,
  packages,
  sorting,
  changeSorting,
  caughtUp = false,
}: {
  sorting?: SortingState;
  changeSorting?: (value: SortingState) => void;
  caughtUp?: boolean;
  priorities?: Map<string, string>;
  mode: "register" | "imports" | "updates" | "due" | "daily" | "prospects" | "quotes" | "buyers";
  packages?: Map<string, PackagePreview>;
  data: Project[];
  today: string;
  open: (p: Project) => void;
  company: (p: Project) => void;
  related: Map<string, RelatedActivity>;
}) {
  const timed = mode === "due" || mode === "quotes" || mode === "daily";
  const columns = useMemo<ColumnDef<Project>[]>(
    () => [
      {
        id: "mark",
        size: 46,
        header: "",
        cell: ({ row }) => (
          <span className={"avatar square tone" + (row.index % 6)}>
            {title(row.original)[0]}
          </span>
        ),
      },
      {
        accessorKey: "Name",
        size: 240,
        header: heading("Project", HardHat),
        cell: ({ row }) => (
          <div>
            <button
              className="name"
              title={title(row.original)}
              onClick={() => open(row.original)}
            >
              <span>{title(row.original)}</span>
            </button>
            {mode==="imports" && importChecks(row.original).map((code:string)=>
              <small key={code} className="block amber whitespace-normal">{importLabels[code as keyof typeof importLabels]}</small>
            )}
            {row.original.ProjectType && (
              <small className="muted block max-w-32 md:max-w-52 truncate" title={row.original.ProjectType}>
                {row.original.ProjectType}
              </small>
            )}
            {row.original.Contact?.assignment && (
              <small className="block muted">{assignmentLabels[assignmentStatus(row.original)]}</small>
            )}
            {priorities && <small className="blue whitespace-normal">{priorities.get(row.original.Id)}</small>}
            {row.original.Contact?.bounceReview && <small className="block amber">Bounce warning</small>}
            {row.original.Contact?.projectTasks && <small className="block amber whitespace-normal">
              {row.original.Contact.projectTasks==="open"
                ? "Open project task" + (row.original.Contact.projectTaskDay && mode!=="daily"
                  ? " · "+displayDate(row.original.Contact.projectTaskDay) : "")
                : "Check task status"}
            </small>}
            {row.original.Contact?.label === "Do not contact" && (
              <small className="bad">Do not contact</small>
            )}
          </div>
        ),
      },
      {
        id: "seen",
        accessorFn: (p) => mode === "updates" ? changeTime(p) : discoveryTime(p),
        sortUndefined: "last",
        sortingFn: (a,b) => (mode === "updates" ? latestChangeFirst : newestFirst)(b.original,a.original),
        header: heading(mode === "updates" ? "Last updated" : "First seen", CalendarClock),
        cell: ({ row, getValue }) =>
          getValue() === undefined
            ? "—"
            : mode === "updates" ? <>{displayDate(row.original.LastChangedAt)}
                <small className="block whitespace-normal">{changeReview(row.original)?.labels.join(" · ") ?? "Change details unavailable"}</small>
                <small className="block muted">First seen {displayDate(row.original.FirstSeenAt)}</small>
              </> : displayDate(row.original.FirstSeenAt),
      },
      {
        accessorKey: "MainContractor",
        size: 195,
        header: heading(packages ? "CCS contractor" : "Main contractor", Building2),
        cell: ({ row }) => {
          const name = row.original.MainContractor;
          const other = related.get(row.original.Id);
          return name ? (
            <div>
              <button
                className="name"
                title={
                  (contractorId(row.original)
                    ? "Show projects for "
                    : "Match name only: ") + name
                }
                onClick={() => company(row.original)}
              >
                <span>{name}</span>
              </button>
              {other && (
                <small className="muted">
                  Contact on {other.count} other{" "}
                  {other.count === 1 ? "job" : "jobs"}
                </small>
              )}
            </div>
          ) : (
            "—"
          );
        },
      },
      {
        accessorKey: "LaId",
        header: heading("Location", MapPin),
        cell: ({ row }) => row.original.LaId || "—",
      },
      {
        id: "buyer",
        header: heading("Buyer research", UserRound),
        accessorFn: (p) => buyerResearch(p),
        cell: ({ row }) => {
          const result = buyerResearch(row.original);
          if (!result) return "—";
          const item = buyerActions[result];
          const name = result === "recorded" || result === "recheck" ? row.original.Package?.buyer : null;
          return <div className="max-w-48">
            <span className={"status " + item.tone}>{item.label}</span>
            {name && <small className="truncate" title={name}>{name}</small>}
          </div>;
        },
      },
      {
        id: "person",
        header: heading("Site contact", UserRound),
        accessorFn: (p) => p.SiteContact?.name,
        sortUndefined: "last",
        cell: ({ row }) => {
          const person = row.original.SiteContact;
          return person?.name ? (
            <div
              className="max-w-48 truncate"
              title={person.name + " · " + person.role}
            >
              {person.name}
              <small className="truncate">{person.role}</small>
            </div>
          ) : (
            <span className="muted">
              {row.original.SiteClosed
                ? "Site closed"
                : row.original.PreviousSiteCheckAt
                  ? "Recheck site"
                  : row.original.SiteDetailsCheckedAt ? "Not listed" : "Not checked"}
            </span>
          );
        },
      },
      {
        id: "contact",
        header: heading("Contact", Activity),
        accessorFn: (p) => p.Contact?.label,
        cell: ({ row }) => {
          const contact = row.original.Contact;
          const color = contact
            ? {
                queued: "tone0",
                none: "neutral",
                review: "tone4",
                contacted: "tone2",
              }[contact.group]
            : "neutral";
          return (
            <div>
              <span className={"status " + color}>
                {contact?.label || "Unknown"}
              </span>
              {contact?.queued && <small className="block muted">In queue · Review</small>}
            </div>
          );
        },
      },
      ...(packages ? [
        {
          id: "award",
          header: heading("Main contract", Building2),
          accessorFn: p => packages.get(p.Id)?.stage,
          sortUndefined: "last",
          cell: ({ row }) => {
            const item = packages.get(row.original.Id);
            if (!item) return "Unknown";
            return (
              <div>
                <span className={"status " + (item.stage === "Tender" ? "tone1" : "tone2")}>{item.stage}</span>
                <small className={item.checkContractor ? "amber" : "muted"}>
                  {item.award || "No award recorded"}{item.checkContractor && " · " + (item.bidderCheck || "Check contractor")}
                </small>
              </div>
            );
          },
        },
        {
          id: "packageStart",
          header: heading("Trade start", CalendarDays),
          accessorFn: p => p.Package?.trade_start_quarter ?? packages.get(p.Id)?.start,
          sortUndefined: "last",
          cell: ({ row }) => packages.get(row.original.Id)?.start ?? "Unknown",
        },
      ] satisfies ColumnDef<Project>[] : []),
      ...(["last", "next"] as const).map((key): ColumnDef<Project> => ({
        id: key,
        header: heading(
          key === "last"
            ? "Last contact"
            : mode === "daily"
              ? "Why due"
            : mode === "quotes"
              ? "Quote review"
              : "Next action",
          CalendarClock,
        ),
        accessorFn: (p) => {
          if (key === "next" && mode === "daily") return dailyReview(p,today)?.day;
          const at = key === "next" && mode === "quotes"
            ? p.Contact?.quoteReview?.at : p.Contact?.[key]?.at;
          return at ? Date.parse(at) : undefined;
        },
        sortUndefined: "last",
        sortingFn: mode === "due" && key === "next"
          ? (a,b) => earliestAction(a.original,b.original)
          : mode === "daily" && key === "next"
          ? (a,b) => String(a.getValue(key)).localeCompare(String(b.getValue(key))) ||
              newestFirst(a.original,b.original)
          : "basic",
        cell: ({ row }) => {
          if (key === "next" && mode === "daily") {
            const review = dailyReview(row.original, today);
            return review?.reasons.map(reason => (
              <div key={reason.label}>
                {reason.label}
                <small className={reason.day < today ? "bad" : "amber"}>
                  {reason.day < today ? "Overdue · " + displayDate(reason.day) : "Today"}
                </small>
              </div>
            ));
          }
          if (key === "next" && mode === "quotes") {
            const timing = quoteTiming(row.original, today);
            const at = row.original.Contact?.quoteReview?.at;
            const quote = row.original.Package;
            return (
              <div>
                {quote?.quote_status && (
                  <small>{quote.quote_status === "Returned" ? "Returned to " : "Pricing for "}{quote.priced_for}</small>
                )}
                {packages?.get(row.original.Id)?.bidderCheck && <small className="amber">{packages.get(row.original.Id)?.bidderCheck}</small>}
                {packages && (
                  <small className={packages.get(row.original.Id)?.comparison === "different" ? "amber" : "muted"}>
                    {quoteAwardLabels[packages.get(row.original.Id)?.comparison ?? "unknown"]}
                  </small>
                )}
                {at ? displayDate(at) : "No date"}
                <small className={timing === "Overdue" ? "bad" : "muted"}>
                  {at ? timing : "Check tender board"}
                </small>
              </div>
            );
          }
          const event = row.original.Contact?.[key];
          if (key === "next" && event) {
            const actions=projectActions(row.original);
            return actions.length ? actions.map(action=>{
              const date = day(action.at);
              const overdue = date && date < today;
              const due = date === today;
              return (
                <div key={action.label}>
                  {action.label}
                  <small className={overdue ? "bad" : due ? "amber" : ""}>
                    {overdue ? "Overdue · " : due ? "Today · " : ""}
                    {displayDate(action.at)}
                  </small>
                </div>
              );
            }) : "—";
          }
          return event ? (
            <span title={event.label}>{displayDate(event.at)}</span>
          ) : (
            "—"
          );
        },
      })),
      {
        id: "schedule",
        header: heading("Programme", Activity),
        accessorFn: (p) => programme(p, today),
        cell: ({ getValue }) => {
          const label = String(getValue());
          return (
            <span className={"status " + (tones[label] || "neutral")}>
              {label}
            </span>
          );
        },
      },
      {
        id: "finish",
        header: heading("Site finish", CalendarDays),
        accessorFn: (p) => siteDate(p.SiteEndDate) ?? undefined,
        sortUndefined: "last",
        sortingFn: "basic",
        cell: ({ row }) => {
          const p = row.original;
          const date = siteDate(p.SiteEndDate);
          if (!date) return "—";
          return <div>{displayDate(date)}<small>{finishLabel(p) ?? (p.SiteClosed ? "Closed" : "Unverified")}</small></div>;
        },
      },
      {
        id: "open",
        size: 46,
        header: "",
        cell: () => <ChevronRight className="mx-auto muted" size={15} />,
      },
    ],
    [today, open, company, related, mode, packages, priorities],
  );
  const defaultOrder = useMemo<SortingState>(() => priorities ? [] : timed
    ? [{ id: "next", desc: false }]
    : [{ id: "seen", desc: true }], [priorities, timed]);
  const order = sorting ?? defaultOrder;
  const table = useReactTable({
    columns,
    data,
    // The register owns its saved sort. Shortlists keep independent table state.
    ...(changeSorting && {
      state: { sorting: order },
      onSortingChange: update => changeSorting(typeof update === "function" ? update(order) : update),
    }),
    getRowId: (p) => p.Id,
    enableColumnResizing: false,
    initialState: {
      columnVisibility: {
        buyer: mode === "buyers",
        ...(timed ? { seen: false, schedule: false, finish: false } : {}),
      },
      columnOrder: mode === "buyers"
        ? ["mark", "Name", "buyer", "person", "MainContractor", "contact",
            "seen", "LaId", "last", "next", "schedule", "finish", "open"]
        : timed
        ? [
            "mark",
            "Name",
            ...(packages && mode !== "daily" ? ["award", "packageStart"] : []),
            "next",
            "contact",
            "MainContractor",
            "person",
            "last",
            "LaId",
            "seen",
            "schedule",
            "finish",
            "open",
          ]
        : mode === "prospects"
          ? [
              "mark",
              "Name",
              "seen",
              "MainContractor",
              "person",
              "LaId",
              "contact",
              "next",
              "last",
              "schedule",
              "finish",
              "open",
            ]
          : [
              "mark",
              "Name",
              "seen",
              "MainContractor",
              ...(packages ? ["award", "packageStart"] : []),
              "LaId",
              "contact",
              "next",
              "last",
              "person",
              "schedule",
              "finish",
              "open",
            ],
      sorting: defaultOrder,
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  return (
    <>
      <div className="register overflow-x-auto">
        <DataTable
          table={table}
          label="Projects"
          onRowClick={open}
          emptyState={
            <p className="p-8 text-center">
              {caughtUp
                ? "No new projects since your review as of the last import."
                : mode === "quotes"
                  ? "No matching quotes in this selection."
                  : timed
                    ? "No dated actions due in this selection."
                    : "No matching projects. Try changing the filters."}
            </p>
          }
        />
      </div>
      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-end gap-3 mt-3 text-xs">
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft />
            Previous
          </Button>
          Page {table.getState().pagination.pageIndex + 1} of{" "}
          {table.getPageCount()}
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next
            <ChevronRight />
          </Button>
        </div>
      )}
    </>
  );
}
