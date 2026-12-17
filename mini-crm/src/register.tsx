import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTeamCalendar } from "./use-team-calendar";
import { registerPeriods } from "../../src/registerPreferences.js";
import type { SortingState } from "@tanstack/react-table";
import {
  Users,
  Plug,
  MailCheck,
  MailQuestion,
  Inbox,
  Ban,
  HardHat,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  RefreshCw,
  Search,
  LogOut,
  ArrowLeftRight,
  Moon,
  Sun,
  Table2,
  Bookmark,
  ListOrdered,
  SlidersHorizontal,
} from "lucide-react";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarTrigger,
  SidebarMenuButton,
  SidebarContent,
  SidebarFooter,
  SidebarMenuItem,
  NavigationGroup,
  useSidebar,
  Stats,
} from "sitefinder-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { watchRegister } from "../../src/workspaceRegister.js";
import {
  actionDueBy,
  projectActions,
  assignmentLabels,
  assignmentStatus,
  dailyReview,
  buyerResearch,
  matchesPackage,
  matchesSiteFinish,
  siteFinishQuarter,
  inboxRange,
  contractorId,
  contractorHistory,
  companyGroupKey,
  matchesBuyer,
  missingSiteContact,
  quoteAward,
  tenderBidderCheck,
  quoteAwardLabels,
  quoteTiming,
  siteCheckNeeded,
  validReviewPoint,
  newDiscovery,
  needsImportCheck,
  projectSearchText,
  registerCoverage,
  matchesContact,
  discoveryTime,
  discoveredAfter,
  updatedAfter,
  updatedDuring,
} from "../../src/projectInbox.js";
import { Directory } from "./directory";
import { RegisterViews } from "./register-views";
import { Research } from "./research";
import { MorningBrief, type MorningProfile, type TeamFocus } from "./morning-brief";
import { Connections } from "./connections";
import { ProjectGrid } from "./project-grid";
import { Shortlist, type TeamView, type ShortlistView } from "./shortlist";
import { ProjectDrawer } from "./project-drawer";
import {
  buyerActions,
  day,
  distinct,
  programme,
  type Team,
  type Read,
  type Project,
  type PackagePreview,
  type RelatedActivity,
} from "./projects";
export type { Team } from "./projects";
type Connection = "connecting" | "connected" | "interrupted";
type ImportReceipt = {
  capturedAt: string;
  importedAt: string;
  baseline: boolean;
  accepted: number;
  added: number;
  changed: number;
  reviewedThrough?: string | null;
};
const stamp = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/London",
  timeZoneName: "short",
});
function ImportSummary({
  receipt,
  team,
  allowReview,
  reviewCounts,
  reload,
}: {
  receipt?: ImportReceipt;
  team: Team;
  allowReview: boolean;
  reviewCounts: { added: number; updated: number } | null;
  reload: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [saving, save] = useState(false);
  const [notice, notify] = useState("");
  const incomplete = !!receipt?.reviewedThrough && !reviewCounts;
  const impact = reviewCounts
    ? `This clears both lists: ${reviewCounts.added} new and ${reviewCounts.updated} updated since your review.`
    : "This sets your first review point for both lists.";
  useEffect(() => () => request.current?.abort(), []);
  async function mark() {
    if (
      !allowReview || incomplete ||
      !team.markReviewed ||
      !receipt ||
      request.current ||
      !window.confirm(
        "Mark all projects in " +
          team.name +
          " as reviewed through " +
          stamp.format(Date.parse(receipt.importedAt)) +
          "? " + impact + " Only your own view changes.",
      )
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    save(true);
    try {
      const response = await team.markReviewed(
        receipt.capturedAt,
        AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      );
      if (controller.signal.aborted) return;
      if (response.status === 422)
        return notify("Review not saved. Project history is incomplete. Refresh and try again.");
      if (response.status === 409)
        return notify(
          "The import or your review changed. Refresh before marking reviewed.",
        );
      if (response.status !== 204) throw Error();
      reload();
    } catch {
      if (!controller.signal.aborted)
        notify("Review not confirmed. Refresh to check your saved point.");
    } finally {
      if (!controller.signal.aborted) save(false);
    }
  }
  if (!receipt)
    return (
      <p className="text-xs muted pt-3">
        Last import unknown. Refresh reloads saved projects only.
      </p>
    );
  return (
    <div className="flex flex-wrap gap-3 items-center text-xs muted pt-3">
      <details>
        <summary className="cursor-pointer w-fit">
          Last import · {stamp.format(Date.parse(receipt.importedAt))} ·{" "}
          {receipt.baseline
            ? "Initial import"
            : receipt.added + " new · " + receipt.changed + " updated"}
        </summary>
        <p className="mt-2">
          Source snapshot: {stamp.format(Date.parse(receipt.capturedAt))}.{" "}
          {receipt.accepted} projects in this batch across the workspace, before
          filters. Refresh reloads saved projects only.
        </p>
      </details>
      {receipt.reviewedThrough !== undefined && (
        <>
          <span>
            {receipt.reviewedThrough
              ? "My review through " +
                stamp.format(Date.parse(receipt.reviewedThrough))
              : "No personal review yet"}
          </span>
          {allowReview && receipt.reviewedThrough !== receipt.importedAt && (
            incomplete ? (
              <span role="status">Update history is incomplete. Refresh before marking reviewed.</span>
            ) : (
              <>
                <span>{impact}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving || !!notice}
                  onClick={mark}
                >
                  {saving ? "Saving…" : "Mark reviewed"}
                </Button>
              </>
            )
          )}
          {notice && <span role="alert">{notice}</span>}
        </>
      )}
    </div>
  );
}
export type Subscribe = (
  workspace: string,
  invalidate: () => void,
  connection: (status: Connection) => void,
) => () => void;

type Props = {
  teams: Team[];
  read: Read;
  subscribe?: Subscribe;
  logout: () => void;
  preview?: boolean;
  previewControls?: React.ReactNode;
  stagingLabel?: string;
  accessNotice?: string;
  selection?: { id: string; change: (id: string) => void };
  renewal?: number;
};
export function Register({
  teams,
  read,
  logout,
  preview,
  previewControls,
  subscribe,
  stagingLabel,
  accessNotice,
  selection,
  renewal,
}: Props) {
  const [previewId, selectPreview] = useState("");
  const id = selection?.id ?? previewId;
  const select = selection?.change ?? selectPreview;
  const selected = teams.find((t) => t.id === id);
  const team = useMemo(() => selected?.code
    ? {...selected,name:selected.name+" · "+selected.code}
    : selected,[selected]);
  if (!team)
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <section className="w-full max-w-md rounded-xl border p-6 space-y-3">
          <HardHat className="blue" />
          <h1 className="text-lg">Choose a workspace</h1>
          {accessNotice && (
            <p role="status" className="rounded-md bg-muted p-3">
              {accessNotice}
            </p>
          )}
          <p className="muted">
            {preview
              ? "SiteFinder preview · Fictional projects only"
              : stagingLabel || "SiteFinder · Project register"}
          </p>
          {preview && previewControls}
          {teams.some(t=>t.code) && <p className="text-sm amber">
            Some workspaces share a name. Check the code with your administrator if you’re unsure which to open.
          </p>}
          {teams.map((t) => (
            <Button
              key={t.id}
              variant="outline"
              className="justify-start w-full h-auto py-2 text-left whitespace-normal"
              onClick={() => select(t.id)}
            >
              <Building2 />
              <span className="grid min-w-0 gap-1">
                <bdi className="[overflow-wrap:anywhere]">{t.name}</bdi>
                {t.code && <span className="text-xs muted [overflow-wrap:anywhere]">Workspace code · {t.code}</span>}
              </span>
            </Button>
          ))}
          {!preview && (
            <Button variant="ghost" onClick={logout}>
              Sign out
            </Button>
          )}
        </section>
      </main>
    );
  return (
    <SidebarProvider className="app">
      <Selected
        key={team.id}
        renewal={renewal}
        subscribe={subscribe}
        team={team}
        read={read}
        preview={preview}
        stagingLabel={stagingLabel}
        change={() => select("")}
        logout={logout}
      />
    </SidebarProvider>
  );
}

// Search state belongs to one explicit workspace selection. A tab switch
// hides all records, but does not discard the user's place in the list.
const sections = [
  ["Projects", HardHat],
  ["Morning brief", CalendarDays],
  ["Shortlist", ListOrdered],
  ["Companies", Building2],
  ["People", Users],
  ["Research", Search],
  ["Connections", Plug],
] as const;
type Section = (typeof sections)[number][0];

const contactFilters = [
  ["all", "All new"],
  ["new_uncontacted", "No contact logged"],
  ["unknown", "Contact unknown"],
  ["queued", "In queue"],
  ["contacted", "Contacted"],
  ["review", "Needs review"],
] as const;
const holdFilters = [
  ["all", "All reviews"],
  ["unknown", "Contact unknown"],
  ["other_job", "Check other job"],
  ["email_check", "Email checks"],
  ["bounce", "Bounce checks"],
  ["do_not_contact", "Do not contact"],
] as const;
const registerContacts = [
  ["all", "All contact history"],
  ["contacted", "Contacted"],
  ["no_contact_logged", "No contact logged"],
  ["project_tasks", "Project task checks"],
  ["unknown", "Contact unknown"],
  ["queued", "In queue"],
  ["review", "Needs review"],
] as const;
const updatedContacts = [["all", "All updated"], ...registerContacts.slice(1)] as const;
type ContactFilter = (typeof contactFilters | typeof holdFilters | typeof registerContacts)[number][0];
const needsHistory = (key:ContactFilter) => !["all","unknown","review"].includes(key);
type BuyerFilter = "all" | keyof typeof buyerActions;
const quoteFilters = [
  ["Overdue", CalendarClock],
  ["Today", CalendarCheck],
  ["Upcoming", CalendarPlus],
  ["No date", CalendarX],
] as const;
type QuoteFilter = (typeof quoteFilters)[number][0];

function useFilters() {
  const [section, navigate] = useState<Section>("Projects");
  const [subset, scope] = useState<{
    label: string;
  } & ({ gaps: true } | { role: string; companyKey: string }) | null>(
    null,
  );
  const [query, search] = useState("");
  const [view, select] = useState<View>("All projects");
  const [range, showRange] = useState(false);
  const [contactFilter, setContactFilter] = useState<ContactFilter>("all");
  const [buyerFilter, setBuyerFilter] = useState<BuyerFilter>("all");
  const [quoteFilter, setQuoteFilter] = useState<QuoteFilter | null>(null);
  const [comparison, setComparison] = useState("");
  const [sinceReview, setSinceReview] = useState(false);
  // Register dates follow the UK feed, independently of a team's callback zone.
  const today = useTeamCalendar()?.day ?? day(new Date().toISOString())!;
  const [dates, setDates] = useState<{since:string;untilSeen:string;rolling?:string}>({since:"",untilSeen:""});
  const {rolling}=dates;
  const [since,untilSeen]=rolling
    ? inboxRange({period:rolling,since:"",until:""},today) : [dates.since,dates.untilSeen];
  function choosePeriod(period:string) {
    if (registerPeriods.includes(period)) setDates({since:"",untilSeen:"",rolling:period});
  }
  const [firm, setFirm] = useState("");
  const [location, setLocation] = useState("");
  const [assignee, setAssignee] = useState("");
  const [projectType, setProjectType] = useState("");
  const [finish, setFinish] = useState("");
  const [awardFilter, setAwardFilter] = useState("");
  const [tradeStart, setTradeStart] = useState("");
  const [sorting, changeSorting] = useState<SortingState>();
  const criteria = {
    sorting,
    view, subset, query, range, contactFilter, buyerFilter, quoteFilter, comparison,
    sinceReview, ...dates, firm, location, assignee, projectType, finish, awardFilter, tradeStart,
  };
  type Criteria = typeof criteria;
  const [saved, saveViews] = useState<{name:string; filters:Criteria}[]>([]);
  function restore(item: Criteria) {
    navigate("Projects");
    select(item.view);
    scope(item.subset);
    search(item.query);
    showRange(item.range || !!item.rolling || !!item.since || !!item.untilSeen);
    setContactFilter(item.contactFilter);
    setBuyerFilter(item.buyerFilter);
    setQuoteFilter(item.quoteFilter);
    setComparison(item.comparison);
    setSinceReview(item.sinceReview);
    if (item.rolling) choosePeriod(item.rolling);
    else setDates({since:item.since,untilSeen:item.untilSeen});
    setFirm(item.firm);
    setLocation(item.location);
    setAssignee(item.assignee);
    setProjectType(item.projectType);
    setFinish(item.finish);
    setAwardFilter(item.awardFilter);
    setTradeStart(item.tradeStart);
    changeSorting(item.sorting);
  }
  const clear = useCallback(() => {
    scope(null);
    navigate("Projects");
    search("");
    setDates({since:"",untilSeen:""});
    showRange(false);
    setContactFilter("all");
    setBuyerFilter("all");
    setQuoteFilter(null);
    setComparison("");
    setSinceReview(false);
    setFirm("");
    setLocation("");
    setProjectType("");
    setAssignee("");
    setFinish("");
    setAwardFilter("");
    setTradeStart("");
    changeSorting(undefined);
    select("All projects");
  }, []);
  const clearAccess = useCallback(() => {
    clear();
    saveViews([]);
  }, [clear]);
  return {
    criteria, restore, saved, saveViews, clearAccess, sorting, changeSorting,
    section,
    navigate,
    subset,
    scope,
    query,
    search,
    view,
    select,
    range,
    showRange,
    contactFilter,
    setContactFilter,
    buyerFilter,
    setBuyerFilter,
    quoteFilter,
    setQuoteFilter,
    comparison,
    setComparison,
    sinceReview,
    setSinceReview,
    today, rolling, choosePeriod, setDates, since, untilSeen,
    firm,
    setFirm,
    location,
    setLocation,
    projectType,
    setProjectType,
    assignee,
    setAssignee,
    finish,
    setFinish,
    awardFilter,
    setAwardFilter,
    tradeStart,
    setTradeStart,
    clear,
  };
}

function Selected({
  renewal,
  team,
  read,
  subscribe,
  change,
  logout,
  preview,
  stagingLabel,
}: Omit<Props, "teams"> & { team: Team; change: () => void }) {
  const filters = useFilters();
  const clearFilters = filters.clearAccess;
  const [revision, refresh] = useState(0);
  const [projects, show] = useState<Project[] | null>(null);
  const [role, setRole] = useState("");
  const [privateViews, enablePrivateViews] = useState(false);
  const [roleChanged, notifyRoleChange] = useState(false);
  const lastRole = useRef("");
  const [teamViews, setTeamViews] = useState<TeamView[]>();
  const [morning, setMorning] = useState<MorningProfile>();
  const [focus, setFocus] = useState<TeamFocus>();
  const [settingsVersion, setSettingsVersion] = useState<string>();
  const [receipt, setReceipt] = useState<ImportReceipt>();
  const [failed, fail] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [retrying, reconnect] = useState(false);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [pendingUpdate, setPendingUpdate] = useState(false);
  const drawerOpen = useRef(false);
  // Activity may have been missed while disconnected. An open drawer
  // defers list refreshes, but must never defer the access check.
  const [rejoin, recheck] = useState(0);
  const [verified, confirm] = useState({ renewal, rejoin });
  const checking = verified.renewal !== renewal || verified.rejoin !== rejoin;
  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    async function verify() {
      const response = await read(team.id, "access", signal);
      if (!response.ok) throw Error();
      const current = await response.json();
      if (current.workspace !== team.id || current.role !== lastRole.current)
        throw Error();
      if (!controller.signal.aborted) confirm({ renewal, rejoin });
    }
    verify().catch(() => {
      if (controller.signal.aborted) return;
      show(null);
      confirm({ renewal, rejoin });
      refresh((n) => n + 1);
    });
    return () => controller.abort();
  }, [checking, team.id, read, renewal, rejoin]);
  const updateDrawer = useCallback(
    (open: boolean) => {
      drawerOpen.current = open;
      if (!open && pendingUpdate) {
        setPendingUpdate(false);
        refresh((r) => r + 1);
      }
    },
    [pendingUpdate],
  );
  useEffect(() => {
    if (!subscribe) return;
    let timer: number | undefined;
    let handshake: number | undefined = window.setTimeout(
      () => setConnection("interrupted"),
      12000,
    );
    const stop = subscribe(
      team.id,
      () => {
        if (document.hidden || !navigator.onLine || timer !== undefined) return;
        timer = window.setTimeout(() => {
          timer = undefined;
          if (document.hidden || !navigator.onLine) return;
          if (drawerOpen.current) setPendingUpdate(true);
          else refresh((r) => r + 1);
        }, 250);
      },
      (status) => {
        window.clearTimeout(handshake);
        setConnection(status);
        if (status === "connected" && drawerOpen.current)
          recheck((n) => n + 1);
      },
    );
    return () => {
      window.clearTimeout(handshake);
      window.clearTimeout(timer);
      stop();
    };
  }, [team.id, subscribe]);
  useEffect(() => {
    return watchRegister({
      id: team.id,
      read,
      networkRequired: !preview,
      requireRole: true,
      onUpdate: (sourceChanged = false) => {
        if (sourceChanged && !drawerOpen.current) refresh((n) => n + 1);
        else setPendingUpdate(true);
      },
      show: (
        rows: Project[],
        lastImport: ImportReceipt | undefined,
        currentRole: string,
        views?: TeamView[],
        plan?: MorningProfile,
        teamFocus?: TeamFocus,
        version?: string,
        canKeepViews?: boolean,
      ) => {
        if (lastRole.current && lastRole.current !== currentRole) {
          clearFilters();
          notifyRoleChange(true);
        }
        lastRole.current = currentRole;
        setRole(currentRole);
        enablePrivateViews(canKeepViews===true);
        setTeamViews(views);
        setMorning(plan);
        setFocus(teamFocus);
        setSettingsVersion(version);
        setReceipt(lastImport);
        show(rows);
      },
      recover: true,
      reset: (error: boolean, retry: boolean, incomplete: boolean) => {
        setIncomplete(incomplete);
        drawerOpen.current = false;
        setPendingUpdate(false);
        setTeamViews(undefined);
        setMorning(undefined);
        setFocus(undefined);
        setSettingsVersion(undefined);
        setReceipt(undefined);
        show(null);
        if (error && !retry) clearFilters();
        reconnect(retry);
        fail(error);
      },
    });
  }, [team.id, read, revision, clearFilters, preview]);
  if (!projects)
    return (
      <main className="p-6 space-y-4">
        <p role="status">
          {incomplete
            ? "We couldn’t verify the full project list. Check the latest import with your team before retrying."
            : retrying
            ? "Connection interrupted. Reconnecting to this workspace…"
            : failed
              ? "Workspace unavailable. Check your connection and retry."
              : "Loading projects…"}
        </p>
        {failed && <Button onClick={() => refresh((n) => n + 1)}>Retry</Button>}
        <Button variant="ghost" onClick={change}>
          Switch workspace
        </Button>
        {!preview && (
          <Button variant="ghost" onClick={logout}>
            Sign out
          </Button>
        )}
      </main>
    );
  return (
    <>
      {checking &&
        createPortal(
          <p
            role="status"
            data-renewing-session=""
            className="grid min-h-dvh place-items-center"
          >
            Checking workspace access…
          </p>,
          document.body,
        )}
      <Board
        key={role}
        role={role}
        roleChanged={roleChanged}
        dismissNotice={() => notifyRoleChange(false)}
        {...{
          projects,
          teamViews,
          morning,
          focus,
          settingsVersion,
          privateViews,
          receipt,
          team,
          read,
          change,
          logout,
          preview,
          stagingLabel,
          filters,
          connection,
          pendingUpdate,
          updateDrawer,
        }}
        reload={() => refresh((n) => n + 1)}
      />
    </>
  );
}

const views = [
  ["All projects", HardHat, "Projects"],
  ["Daily review", CalendarCheck, "Opportunities"],
  ["Since my review", CalendarCheck, "Projects"],
  ["Updated since my review", CalendarClock, "Projects"],
  ["New yesterday", CalendarPlus, "Companies"],
  ["New last week", CalendarClock, "Projects"],
  ["New in last 30 days", CalendarClock, "Tasks"],
  ["Updated projects", CalendarClock, "Projects"],
  ["Finishing in 90 days", CalendarCheck, "People"],
  ["Missing dates", CalendarX, "Opportunities"],
  ["Import checks", CalendarX, "Projects"],
  ["Site checks needed", Search, "Tasks"],
  ["New, no contact", MailQuestion, "People"],
  ["Buyer research", Users, "People"],
  ["Contacted", MailCheck, "Tasks"],
  ["Due or overdue", CalendarClock, "Opportunities"],
  ["Quotes to review", CalendarCheck, "Opportunities"],
  ["In queue", Inbox, "Companies"],
  ["Needs review", Ban, "Opportunities"],
] as const;
type View = (typeof views)[number][0];
const historyViews = new Set<View>([
  "New, no contact", "Contacted", "In queue", "Due or overdue",
  "Buyer research", "Quotes to review", "Daily review",
]);
function SelectionStats({rows, arrivals, finishing}: {
  rows: Project[]; arrivals: Project[]; finishing: Project[];
}) {
  const stats = useMemo(() => {
    // Intersect the same register rows used by the navigation totals.
    const shown = new Set(rows);
    const count = (group: Project[]) => String(group.filter(p => shown.has(p)).length);
    return [
      {label:"Projects shown", value:String(rows.length), icon:HardHat},
      {label:"New yesterday", value:registerCoverage(rows).missingDiscovery ? "—" : count(arrivals), icon:CalendarPlus},
      {label:"Main contractors", value:String(new Set(rows.map(p => p.MainContractor).filter(Boolean)).size), icon:Building2},
      {label:"Finishing in 90 days", value:count(finishing), icon:CalendarCheck},
    ];
  }, [rows, arrivals, finishing]);
  return <Stats hasHydrated stats={stats} />;
}
function Board({
  role,
  privateViews,
  roleChanged,
  dismissNotice,
  teamViews,
  morning,
  focus,
  settingsVersion,
  receipt,
  filters,
  connection,
  pendingUpdate,
  updateDrawer,
  projects,
  team,
  read,
  change,
  logout,
  preview,
  stagingLabel,
  reload,
}: Omit<Props, "teams"> & {
  team: Team;
  projects: Project[];
  role: string;
  roleChanged: boolean;
  dismissNotice: () => void;
  teamViews?: TeamView[];
  morning?: MorningProfile;
  focus?: TeamFocus;
  settingsVersion?: string;
  privateViews:boolean;
  receipt?: ImportReceipt;
  filters: ReturnType<typeof useFilters>;
  connection: Connection;
  pendingUpdate: boolean;
  updateDrawer: (open: boolean) => void;
  change: () => void;
  reload: () => void;
}) {
  const { setOpenMobile } = useSidebar();
  const {
    section,
    navigate,
    subset,
    scope,
    query,
    search,
    view,
    select,
    range,
    showRange,
    contactFilter,
    setContactFilter,
    buyerFilter,
    setBuyerFilter,
    quoteFilter,
    setQuoteFilter,
    comparison,
    setComparison,
    sinceReview,
    setSinceReview,
    today, rolling, choosePeriod, setDates, since, untilSeen,
    firm,
    setFirm,
    location,
    setLocation,
    projectType,
    setProjectType,
    assignee,
    setAssignee,
    finish,
    setFinish,
    awardFilter,
    setAwardFilter,
    tradeStart,
    setTradeStart,
    clear,
  } = filters;
  // This board unmounts when the selection, access or role changes.
  // Keep only the chosen criteria while navigating its sections.
  const [savedShortlist, saveShortlist] = useState<ShortlistView | null>(null);
  const [viewsOpen, showViews] = useState(false);
  const [viewRevision, resetGrid] = useState(0);
  const [personalOrder, setPersonalOrder] = useState<MorningProfile["order"] | "date" | null>(null);
  const [chosen, choose] = useState<Project | null>(null);
  const open = useCallback(
    (project: Project | null) => {
      updateDrawer(Boolean(project));
      choose(project);
    },
    [updateDrawer],
  );
  const [dark, theme] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [yesterday] = inboxRange(
    { period: "yesterday", since: "", until: "" },
    today,
  );
  const [weekStart, weekEnd] = inboxRange(
    { period: "last_week", since: "", until: "" },
    today,
  );
  const [month] = inboxRange({ period: "30", since: "", until: "" }, today);
  const cutoff = receipt?.reviewedThrough;
  const datedUpdates = view === "Updated projects";
  const updates = datedUpdates || view === "Updated since my review";
  const invalidWindow = datedUpdates && (!since || !untilSeen || since > untilSeen || untilSeen > today);
  const changeStart = datedUpdates ? since : month;
  const changeEnd = datedUpdates ? untilSeen : today;
  const customChanges = datedUpdates && rolling!=="30";
  function openChanges(period = "30") {
    select("Updated projects");
    choosePeriod(period);
    showRange(true);
  }
  const buyers = view === "Buyer research";
  const companyChecks = buyers && subset && "companyKey" in subset ? subset : null;
  const catchUp =
    updates ||
    view === "Since my review" ||
    view === "New yesterday" ||
    view === "New last week" ||
    view === "New in last 30 days";
  const prospects =
    view === "New, no contact" ||
    (catchUp && contactFilter === "new_uncontacted");
  const until = new Date(Date.parse(today) + 89 * 86400000)
    .toISOString()
    .slice(0, 10);
  const related = useMemo<Map<string, RelatedActivity>>(
    () => contractorHistory(projects),
    [projects],
  );
  const company = useCallback(
    (p: Project) => {
      clear();
      open(null);
      const companyKey = companyGroupKey(p, "Main contractor");
      if (!contractorId(p) || !companyKey) setFirm(p.MainContractor ?? "");
      else
        scope({
          label: p.MainContractor || "Contractor projects",
          role: "Main contractor",
          companyKey,
        });
    },
    [clear, open, scope],
  );
  const groups = useMemo(
    () => ({
      "New, no contact": projects.filter((p) =>
        matchesContact(p, "new_uncontacted"),
      ),
      Contacted: projects.filter((p) => matchesContact(p, "contacted")),
      "In queue": projects.filter((p) => matchesContact(p, "queued")),
      "Quotes to review": projects.filter((p) => p.Contact?.quoteReview),
      "Due or overdue": projects.filter((p) => actionDueBy(p, today)),
      "Daily review": projects.filter((p) => dailyReview(p, today)),
      "Needs review": projects.filter((p) => matchesContact(p, "review")),
      "Buyer research": projects.filter((p) => buyerResearch(p) !== null),
      "All projects": projects,
      "Import checks": projects.filter(p=>needsImportCheck(p,"any")),
      "Since my review": projects.filter((p) => discoveredAfter(p, cutoff)),
      "Updated since my review": projects.filter((p) => updatedAfter(p, cutoff)),
      "Updated projects": projects.filter((p) => updatedDuring(p, changeStart, changeEnd)),
      "New yesterday": projects.filter(
        (p) => newDiscovery(p) && day(p.FirstSeenAt) === yesterday,
      ),
      "New last week": projects.filter((p) => {
        const date = day(p.FirstSeenAt);
        return newDiscovery(p) && date && date >= weekStart && date <= weekEnd;
      }),
      "New in last 30 days": projects.filter((p) => {
        const date = day(p.FirstSeenAt);
        return newDiscovery(p) && date && date >= month && date <= today;
      }),
      "Finishing in 90 days": projects.filter(
        (p) =>
          siteFinishQuarter(p) &&
          p.SiteEndDate &&
          p.SiteEndDate >= today &&
          p.SiteEndDate <= until,
      ),
      "Missing dates": projects.filter(
        (p) => programme(p, today) === "Dates missing",
      ),
      "Site checks needed": projects.filter(siteCheckNeeded),
    }),
    [projects, today, yesterday, weekStart, weekEnd, month, until, cutoff, changeStart, changeEnd],
  );
  const companies = useMemo(
    () => distinct(projects.map((p) => p.MainContractor)),
    [projects],
  );
  const locations = useMemo(
    () => distinct(projects.map((p) => p.LaId)),
    [projects],
  );
  const projectTypes = useMemo(
    () => distinct(projects.map((p) => p.ProjectType)),
    [projects],
  );
  const quarters = useMemo(
    () => distinct(projects.map((p) => siteFinishQuarter(p) ?? undefined)),
    [projects],
  );
  const recorded = !preview && projects.some(p => p.Package !== undefined);
  const tradeQuarters = useMemo(
    () => distinct(projects.map(p => p.Package?.trade_start_quarter ?? undefined)), [projects],
  );
  const packages = useMemo(() => {
    if (!recorded && (!preview || !team.previewPackage || view !== "Quotes to review")) return;
    const result = new Map<string, PackagePreview>();
    for (const p of groups[view]) {
      const facts = p.Package;
      const bidderCheck = tenderBidderCheck(p)?.label;
      const quarter = facts?.trade_start_quarter;
      const item: PackagePreview | null | undefined = recorded ? facts && {
        stage: facts.stage, award: facts.awarded_to ?? undefined, checkContractor: facts.check_contractor || !!bidderCheck,
        bidderCheck,
        comparison: quoteAward(facts),
        start: quarter ? quarter.slice(5) + " " + quarter.slice(0, 4) : undefined, panel: null,
      } : team.previewPackage?.(p);
      if (item) result.set(p.Id, item);
    }
    return result;
  }, [preview, recorded, team, view, groups]);
  const selection = useMemo(
    () =>
      groups[view].filter(
        (p) =>
          (!subset || ("gaps" in subset ? missingSiteContact(p) :
            companyGroupKey(p, subset.role) === subset.companyKey &&
            (view !== "Buyer research" || matchesBuyer(p, "needs_check")))) &&
          (datedUpdates ||
          (!(since || untilSeen) || discoveryTime(p) !== undefined) &&
          (!since || (day(p.FirstSeenAt) ?? "") >= since) &&
          (!untilSeen || (day(p.FirstSeenAt) ?? "9999-99-99") <= untilSeen)) &&
          (!firm || firm === p.MainContractor) &&
          (!location || location === p.LaId) &&
          (!assignee || assignee === assignmentStatus(p)) &&
          (!projectType || projectType === (p.ProjectType ?? "unknown")) &&
          matchesSiteFinish(p, finish) &&
          (view !== "Quotes to review" || !comparison ||
            (packages?.get(p.Id)?.comparison ?? "unknown") === comparison) &&
          (recorded ? matchesPackage(p, awardFilter.toLowerCase(), tradeStart)
            : !packages || !awardFilter || (awardFilter === "check"
            ? packages.get(p.Id)?.checkContractor
            : (packages.get(p.Id)?.stage ?? "Unknown") === awardFilter)) &&
          (projectSearchText(p).includes(query.trim().toLowerCase()) ||
            Boolean(packages?.get(p.Id)?.award?.toLowerCase().includes(query.trim().toLowerCase()))),
      ),
    [groups, view, datedUpdates, firm, location, projectType, assignee, query, since, untilSeen, subset, finish, packages, awardFilter, comparison, recorded, tradeStart],
  );
  const coverage = useMemo(() => registerCoverage(projects), [projects]);
  const hasDates = coverage.missingDiscovery < projects.length;
  const hasContacts = coverage.missingHistory === 0;
  const hasPackages = preview || projects.every(p => p.Package !== undefined);
  const packageOrder = filters.sorting?.some(rule => rule.id === "award" || rule.id === "packageStart");
  const filtersPaused = Boolean((comparison || tradeStart || awardFilter || packageOrder) && (!hasPackages || !packages));
  const checksPaused = filtersPaused || Boolean(companyChecks && !hasPackages);
  const canCompare = validReviewPoint(cutoff,today) && !coverage.missingDiscovery;
  const canCheckChanges = canCompare && !coverage.missingChanges;
  const changeDatesReady = !coverage.missingDiscovery && !coverage.missingChanges;
  const reviewUnavailable = datedUpdates ? invalidWindow || !changeDatesReady : updates ? !canCheckChanges :
    !canCompare && (view === "Since my review" || (buyers && sinceReview));
  const allProjects = view === "All projects";
  const historyUnavailable = !hasContacts && (!!assignee || historyViews.has(view) ||
    ((allProjects || catchUp || view === "Needs review") && needsHistory(contactFilter)));
  const reviewHolds = view === "Needs review";
  const historyOptions = allProjects ? registerContacts : reviewHolds ? holdFilters : updates ? updatedContacts : contactFilters;
  const worklists = useMemo(() => {
    const lists = new Map<ContactFilter, Project[]>([["all", selection]]);
    if (allProjects && contactFilter !== "all")
      lists.set(contactFilter, selection.filter(p => matchesContact(p, contactFilter)));
    if (catchUp || reviewHolds)
      for (const [key] of historyOptions) {
        if (key !== "all")
          lists.set(
            key,
            selection.filter((p) => matchesContact(p, key)),
          );
      }
    return lists;
  }, [selection, allProjects, contactFilter, catchUp, reviewHolds, historyOptions]);
  const buyerLists = useMemo(() => {
    const lists: Record<BuyerFilter, Project[]> = {
      all: [], recheck: [], recorded: [], possible: [], other: [], missing: [],
    };
    if (buyers) for (const project of selection) {
      if (sinceReview && (!canCompare || !discoveredAfter(project, cutoff))) continue;
      if (contactFilter === "new_uncontacted" &&
          !matchesContact(project, "new_uncontacted")) continue;
      const category = buyerResearch(project);
      if (category) {
        lists.all.push(project);
        lists[category].push(project);
      }
    }
    return lists;
  }, [buyers, selection, contactFilter, sinceReview, canCompare, cutoff]);
  const quoteLists = useMemo(() => {
    const lists: Record<QuoteFilter, Project[]> = {
      Overdue: [], Today: [], Upcoming: [], "No date": [],
    };
    if (view === "Quotes to review") {
      for (const project of selection) {
        const timing = quoteTiming(project, today);
        if (timing) lists[timing].push(project);
      }
    }
    return lists;
  }, [selection, today, view]);
  const unfiltered = contactFilter === "all" && !subset && !since && !untilSeen && !firm && !location &&
    !projectType && !assignee && !finish && !awardFilter && !tradeStart && !query;
  const dashboard = [
    ...(cutoff ? [
      ["Since my review", "New since review", CalendarPlus, canCompare],
      ["Updated since my review", "Updated since review", CalendarClock, canCheckChanges],
    ] as const : [
      ["New in last 30 days", "Added in 30 days", CalendarClock, !coverage.missingDiscovery],
      ["Updated projects", "Updated in 30 days", CalendarClock, changeDatesReady],
    ] as const),
    ["Daily review", "Actions or quotes due", CalendarCheck, hasContacts],
    // Unknown histories belong in this list even while daily work is paused.
    ["Needs review", "Contact checks", Ban, true],
  ] as const;
  const filtered = buyers ? buyerLists[buyerFilter]
    : view === "Quotes to review" && quoteFilter ? quoteLists[quoteFilter]
    : worklists.get(contactFilter) ?? selection;
  const actionDates = view === "Due or overdue"
    ? filtered.flatMap(projectActions).map(action => day(action.at))
    : [];
  return (
    <>
      <Sidebar>
        <aside className="side">
          <SidebarHeader className="logo flex-row items-center">
            <span>
              <HardHat />
            </span>
            <div>
              SiteFinder
              <small>
                {preview
                  ? "Fictional preview"
                  : stagingLabel || "Project register"}
              </small>
            </div>
          </SidebarHeader>
          <SidebarContent className="nav-scroll flex-1 min-h-0">
            <nav>
              <NavigationGroup
                groupLabel={team.name + (role === "viewer" ? " · Viewer" : "")}
              >
                {sections.map(([name, Icon]) => (
                  <SidebarMenuItem key={name}>
                    <SidebarMenuButton
                      className="w-full"
                      aria-current={section === name ? "page" : undefined}
                      onClick={() => {
                        clear();
                        navigate(name);
                        setOpenMobile(false);
                      }}
                    >
                      <Icon data-page={name} />
                      {name}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </NavigationGroup>
              <NavigationGroup groupLabel="Project views">
                {views
                  .filter(([label])=>label!=="Import checks" || groups[label].length>0 || view===label)
                  .filter(([label]) => !["Since my review","Updated since my review"].includes(label) || !!cutoff)
                  .map(([label, Icon, page]) => (
                    <SidebarMenuItem key={label}>
                      <SidebarMenuButton
                        className="w-full"
                        aria-current={
                          section === "Projects" && !subset && view === label
                            ? "page"
                            : undefined
                        }
                        onClick={() => {
                          clear();
                          if (label === "Updated projects") {
                            select(label);
                            if (datedUpdates && !rolling) setDates({since:changeStart,untilSeen:changeEnd});
                            else choosePeriod(datedUpdates ? rolling ?? "30" : "30");
                            showRange(true);
                          }
                          else {
                            select(label);
                            showRange(label === "New, no contact");
                          }
                          setOpenMobile(false);
                        }}
                      >
                        <Icon data-page={page} />
                        {label === "Updated projects" && !customChanges ? "Updated in last 30 days" : label}
                        <span className="count">
                          {(label === "Since my review" && !canCompare) ||
                          (label === "Updated projects" && (!changeDatesReady || invalidWindow)) ||
                          (label === "Updated since my review" && !canCheckChanges) ||
                          (!hasDates && label.startsWith("New")) ||
                          (!hasContacts && historyViews.has(label))
                            ? "—"
                            : groups[label].length}
                        </span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
              </NavigationGroup>
            </nav>
          </SidebarContent>
          <SidebarFooter className="grid">
            <Button variant="outline" onClick={change}>
              <ArrowLeftRight />
              Switch workspace
            </Button>
            {!preview && (
              <Button variant="ghost" onClick={logout}>
                <LogOut />
                Sign out
              </Button>
            )}
          </SidebarFooter>
        </aside>
      </Sidebar>
      <main>
        <header>
          <SidebarTrigger aria-label="Toggle navigation" />
          <div className="page">
            {section === "Morning brief" ? (
              <CalendarDays size={17} className="blue" />
            ) : section === "Shortlist" ? (
              <ListOrdered size={17} className="blue" />
            ) : section === "Connections" ? (
              <Plug size={17} className="blue" />
            ) : section === "Research" ? (
              <Search size={17} className="blue" />
            ) : section === "Companies" ? (
              <Building2 data-page={section} size={17} />
            ) : section === "People" ? (
              <Users data-page={section} size={17} />
            ) : (
              <HardHat data-page={section} size={17} />
            )}
            <div className="min-w-0">
              {section}
              <div
                className="flex items-center gap-1 text-xs text-muted-foreground"
                aria-label="Current workspace"
              >
                <span className="truncate" title={team.name}>
                  {team.name}
                </span>
                {role === "viewer" && (
                  <span className="shrink-0">· Viewer</span>
                )}
              </div>
            </div>
          </div>
          {section === "Connections" || section === "Morning brief" ? (
            <div className="ml-auto" />
          ) : (
            <div className="relative search">
              <Search size={16} />
              <Input
                className="pl-9 h-8"
                type="search"
                aria-label={"Search " + section.toLowerCase()}
                placeholder="Search…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
          )}
          <Button
            variant="outline"
            size="icon"
            aria-label={dark ? "Light theme" : "Dark theme"}
            onClick={() =>
              theme(document.documentElement.classList.toggle("dark"))
            }
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
        </header>
        {team.code && <div className="px-3 py-1 text-xs border-b bg-muted [overflow-wrap:anywhere]">
          Workspace code · <b>{team.code}</b>
        </div>}
        <section className="body">
          {roleChanged && (
            <div
              className="flex gap-3 items-center bg-muted px-3 py-2 rounded-lg mt-3"
              role="status"
            >
              <span>
                Your role in {team.name} changed to {role}. Open records were
                closed. Unsaved changes and personal filters were cleared.
              </span>
              <Button size="sm" variant="outline" onClick={dismissNotice}>
                Dismiss
              </Button>
            </div>
          )}
          {pendingUpdate && (
            <div role="status" className="flex flex-wrap items-center gap-2 text-sm bg-muted px-3 py-2 rounded-lg mt-3">
              Projects or your review point changed. Refresh to see the latest list.
              <Button variant="outline" size="sm" onClick={reload}>
                Refresh list
              </Button>
            </div>
          )}
          {!preview && !pendingUpdate && connection === "interrupted" && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs amber py-2"
              role="status"
            >
              Live updates interrupted. You can still refresh the workspace.
              <Button variant="outline" size="sm" onClick={reload}>
                Reload workspace
              </Button>
            </div>
          )}
          {section === "Morning brief" ? (
            <MorningBrief workspace={team.id} focus={focus} profile={morning} personal={personalOrder} choose={setPersonalOrder}
              settings={role==="admin" ? {team,read,version:settingsVersion,offline:!!preview} : undefined}
              company={company} previewPackage={preview ? team.previewPackage : undefined}
              projects={projects} saved={savedShortlist} today={today} cutoff={cutoff} capture={receipt?.capturedAt}
              pending={pendingUpdate} open={open} reload={reload}
              visit={(target, period) => {
                clear();
                if (target === "Shortlist") navigate(target);
                else if (target === "Project task checks") setContactFilter("project_tasks");
                else if (target === "Updated projects") openChanges(period);
                else select(target);
              }} />
          ) : section === "Connections" ? (
            <Connections
              key={JSON.stringify([team.id,role])}
              team={team}
              role={role}
              focus={focus}
              morning={morning}
              read={read}
              preview={preview}
              rehearsal={role === "admin" && Boolean(preview || stagingLabel)}
            />
          ) : section === "Research" ? (
            <Research
              projects={projects}
              pendingUpdate={pendingUpdate}
              focus={focus}
              team={team}
              read={read}
              query={query}
              review={team.review}
              preview={preview}
            />
          ) : section === "Shortlist" ? (
            <>
              <ImportSummary receipt={receipt} team={team} reload={reload} allowReview={false} reviewCounts={null} />
              <Shortlist teamViews={teamViews} team={preview ? undefined : team} projects={projects} cutoff={cutoff} today={today} query={query}
                admin={role==="admin" ? {team,read,version:settingsVersion,offline:!!preview} : undefined}
                capture={receipt?.capturedAt}
                savedView={savedShortlist} saveView={saveShortlist}
                pending={pendingUpdate} reload={reload} open={open} company={company} related={related}/>
            </>
          ) : section !== "Projects" ? (
            <Directory
              key={section}
              crmConfigured={focus?.crm !== "not_configured"}
              pendingUpdate={pendingUpdate}
              updateDrawer={updateDrawer}
              team={team}
              read={read}
              section={section}
              projects={projects}
              query={query}
              open={open}
              checkBuyers={hasContacts && hasPackages ? (name, role, companyKey) => {
                clear();
                select("Buyer research");
                scope({ label: name + " · Buyer checks", role, companyKey });
              } : undefined}
              showCompany={(label, role, companyKey) => {
                clear();
                scope({ label: label + " · " + role, role, companyKey });
              }}
              showGaps={() => {
                clear();
                scope({ label: "Missing site contact", gaps: true });
              }}
            />
          ) : (
            <>
              <div className="toolbar">
                <h1>
                  <Table2 size={15} />
                  {subset?.label || view}
                  <span>· {reviewUnavailable || historyUnavailable || checksPaused ? "—" : filtered.length}</span>
                </h1>
                <div className="actions">
                  <select
                    className="field max-w-48"
                    aria-label="Main contractor"
                    value={firm}
                    onChange={(e) => setFirm(e.target.value)}
                  >
                    <option value="">{packages ? "All CCS contractors" : "All contractors"}</option>
                    {firm && !companies.includes(firm) && <option value={firm}>{firm} · no matches</option>}
                    {companies.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                  <select
                    className="field max-w-40"
                    aria-label="Location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  >
                    <option value="">All locations</option>
                    {location && !locations.includes(location) && <option value={location}>{location} · no matches</option>}
                    {locations.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                  <select
                    className="field max-w-44"
                    aria-label="Project type"
                    value={projectType}
                    onChange={(e) => setProjectType(e.target.value)}
                  >
                    <option value="">All project types</option>
                    {projectType && projectType !== "unknown" && !projectTypes.includes(projectType) && (
                      <option value={projectType}>{projectType} · no matches</option>
                    )}
                    {projectTypes.map((name) => <option key={name}>{name}</option>)}
                    <option value="unknown">Type unknown</option>
                  </select>
                  {allProjects && <select className="field max-w-48" aria-label="Project contact history"
                    value={contactFilter} onChange={e => setContactFilter(e.target.value as ContactFilter)}>
                    {registerContacts.map(([key,label]) => (
                      <option key={key} value={key} disabled={!hasContacts && needsHistory(key)}>{label}</option>
                    ))}
                  </select>}
                  <select
                    className="field max-w-48"
                    aria-label="SiteFinder assignment"
                    value={assignee}
                    disabled={!hasContacts && !assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                  >
                    <option value="">All assignments</option>
                    {Object.entries(assignmentLabels).map(([key, label]) =>
                      <option key={key} value={key}>{key === "other" ? "Assigned elsewhere" : label}</option>)}
                  </select>
                  <select
                    className="field max-w-44"
                    aria-label="Site finish quarter"
                    value={finish}
                    onChange={(e) => setFinish(e.target.value)}
                  >
                    <option value="">All site finishes</option>
                    {finish && finish !== "unknown" && !quarters.includes(finish) && (
                      <option value={finish}>{finish} · no matches</option>
                    )}
                    {quarters.map((key) => (
                      <option key={key} value={key}>Finish {key.slice(5)} {key.slice(0, 4)}</option>
                    ))}
                    <option value="unknown">Finish unknown</option>
                  </select>
                  {packages && (
                    <select className="field" aria-label="Main contract" value={awardFilter} onChange={e => setAwardFilter(e.target.value)}>
                      <option value="">All stages</option>
                      <option>Tender</option>
                      <option>Live</option>
                      <option>Unknown</option>
                      <option value="check">Check contractor</option>
                    </select>
                  )}
                  {recorded && (
                    <select className="field" aria-label="Trade start quarter" value={tradeStart} onChange={e => setTradeStart(e.target.value)}>
                      <option value="">All trade starts</option>
                      {tradeStart && tradeStart !== "unknown" && !tradeQuarters.includes(tradeStart) &&
                        <option value={tradeStart}>{tradeStart} · no matches</option>}
                      {tradeQuarters.map(key => (
                        <option key={key} value={key}>Start {key.slice(5)} {key.slice(0, 4)}</option>
                      ))}
                      <option value="unknown">Start unknown</option>
                    </select>
                  )}
                  <Button
                    variant="ghost"
                    aria-expanded={range}
                    onClick={() => showRange(!range)}
                  >
                    <CalendarPlus />
                    {since || untilSeen
                      ? [since || "Start", untilSeen || "Today"].join(" – ")
                      : datedUpdates ? "Last updated" : "First seen"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={unfiltered && view === "All projects" && !filters.sorting}
                    onClick={clear}
                  >
                    <SlidersHorizontal />
                    Reset
                  </Button>
                  <Button variant="outline" aria-expanded={viewsOpen} aria-label="My views"
                    onClick={()=>showViews(!viewsOpen)}>
                    <Bookmark /> My views{filters.saved.length ? " · "+filters.saved.length : ""}
                  </Button>
                  <Button onClick={reload}>
                    <RefreshCw />
                    Refresh
                  </Button>
                </div>
              </div>
              {viewsOpen && <RegisterViews current={filters.criteria} saved={filters.saved} update={filters.saveViews}
                storage={privateViews ? {read,workspace:team.id,role} : undefined}
                paused={!!(reviewUnavailable || historyUnavailable || checksPaused || pendingUpdate ||
                  (since && untilSeen && since > untilSeen))}
                apply={item=>{
                  filters.restore(item);
                  resetGrid(n=>n+1);
                  showViews(false);
                }} />}
              <ImportSummary
                receipt={receipt}
                team={team}
                reload={reload}
                reviewCounts={canCheckChanges ? {
                  added: groups["Since my review"].length,
                  updated: groups["Updated since my review"].length,
                } : null}
                allowReview={Boolean(
                  !stagingLabel &&
                  team.markReviewed &&
                  role !== "viewer" &&
                  unfiltered &&
                  (view === "All projects" ||
                    (view === "Since my review" &&
                      !!cutoff &&
                      contactFilter === "all") ||
                    (view === "Updated since my review" &&
                      contactFilter === "all")) &&
                  projects.length &&
                  !coverage.missingDiscovery &&
                  !coverage.missingHistory &&
                  !pendingUpdate,
                )}
              />
              {contactFilter==="project_tasks" && hasContacts && (
                <p className="text-xs muted mt-2">
                  Open tasks and uncertain completions in SiteFinder. Each project shows its earliest known open task date.
                  Check other team records for additional tasks and agreed callbacks.
                </p>
              )}
              {assignee && hasContacts && (
                <p className="text-xs muted mt-2">
                  Showing project assignments recorded in SiteFinder. Check the conversation owner and any agreed callback separately.
                </p>
              )}
              {reviewUnavailable && (
                <p role="alert">
                  {invalidWindow ? "Choose both dates in order, ending today or earlier."
                    : updates ? "Update history is incomplete. Refresh before checking what changed."
                    : "Review unavailable. Reset the view and choose a date range."}
                </p>
              )}
              {updates && !reviewUnavailable && (
                <p className="my-3 text-sm muted">
                  {datedUpdates ? "Older active projects only. Each shows its latest update or return. Later changes replace earlier ones."
                    : "Active sites you already knew about that changed or returned since your review. New arrivals are listed separately."}{" "}
                  An update does not confirm an award.
                </p>
              )}
              {view!=="Import checks" && groups["Import checks"].length>0 && !pendingUpdate &&
                <Button size="sm" className="mt-2" variant="outline" onClick={()=>{clear();select("Import checks")}}>
                  <CalendarX/> Check import history · {groups["Import checks"].length}
                </Button>}
              {(coverage.missingDiscovery > 0 ||
                coverage.missingHistory > 0) && (
                <p
                  role="status"
                  className="text-sm mt-3 p-3 rounded-md bg-muted"
                >
                  {coverage.missingDiscovery > 0 && (
                    <>
                      Discovery unknown for {coverage.missingDiscovery} of{" "}
                      {projects.length} projects. These are excluded from new
                      jobs.{" "}
                    </>
                  )}
                  {coverage.missingHistory > 0 && (
                    <>
                      Contact history unknown for {coverage.missingHistory} of{" "}
                      {projects.length} projects. Check Needs review before
                      contacting anyone.
                    </>
                  )}
                </p>
              )}
              {(catchUp || reviewHolds) && (
                <div className="tools filters pb-3 text-xs" role="group"
                  aria-label={reviewHolds ? "Contact holds" : updates ? "Updated project contact filters" : "New project contact filters"}>
                  {historyOptions.map(([key, label]) => {
                    const unavailable = !hasContacts && needsHistory(key);
                    return (
                      <Button
                        key={key}
                        variant={
                          contactFilter === key ? "secondary" : "outline"
                        }
                        size="sm"
                        aria-pressed={contactFilter === key}
                        disabled={unavailable && contactFilter !== key}
                        onClick={() => setContactFilter(key)}
                      >
                        {label} ·{" "}
                        {unavailable || reviewUnavailable ? "—" : worklists.get(key)?.length}
                      </Button>
                    );
                  })}
                  <span className="muted">
                    {reviewHolds
                      ? "Check who is handling the conversation before chasing. Do not contact restrictions still apply."
                      : updates
                        ? "Contacted, In queue and Needs review can overlap. Check existing conversations first."
                        : "First seen after the initial import. Contacted, In queue and Needs review can overlap."}
                  </span>
                </div>
              )}
              {!historyUnavailable && (contactFilter === "unknown" || contactFilter === "no_contact_logged") && (
                <p role="status" className="text-sm my-2 rounded-md bg-muted p-3">
                  {contactFilter === "unknown"
                    ? "Previous contact is uncertain or the history is unavailable. Check the team’s records before any approach."
                    : "No contact or queue entry is logged on these projects. Check other jobs, team records and any restrictions before approaching a buyer."}
                </p>
              )}
              {range && (
                <div className="tools filters pb-3 text-xs">
                  <b>{datedUpdates ? "Last updated · UK dates" : "First seen"}</b>
                  {(!catchUp || datedUpdates) &&
                    registerPeriods.map((period) => {
                      const active = rolling === period;
                      return (
                        <Button
                          key={period}
                          variant={active ? "secondary" : "ghost"}
                          size="sm"
                          aria-pressed={active}
                          onClick={() => choosePeriod(period)}
                        >
                          {period === "yesterday"
                            ? "Yesterday"
                            : period === "last_week"
                              ? "Last week (Mon–Sun)"
                              : "Last " + period + " days"}
                        </Button>
                      );
                    })}
                  <label>
                    From{" "}
                    <input
                      className="field"
                      type="date"
                      max={untilSeen || today}
                      value={since}
                      onChange={(e) => setDates({since:e.target.value,untilSeen})}
                    />
                  </label>
                  <label>
                    To{" "}
                    <input
                      className="field"
                      type="date"
                      min={since}
                      max={today}
                      value={untilSeen}
                      onChange={(e) => setDates({since,untilSeen:e.target.value})}
                    />
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDates({since:"",untilSeen:""})}
                  >
                    Clear dates
                  </Button>
                  {rolling && <span className="muted">Updates each UK day. Edit either date to fix the range.</span>}
                  {!datedUpdates && since && untilSeen && since > untilSeen && (
                    <span role="alert">
                      Choose a start date before the end date.
                    </span>
                  )}
                </div>
              )}
              {checksPaused ? (
                <p role="alert">{filtersPaused ? "Project filters paused." : "Buyer checks paused."} Package evidence unavailable. Select Refresh to try again or Reset to clear filters and sorting.</p>
              ) : reviewUnavailable && !buyers ? null : historyUnavailable ? (
                <p role="alert" className="my-4 text-sm">
                  {view} paused. Contact history is incomplete. Select Refresh to try again.
                </p>
              ) : view==="Import checks" ? (
                <section className="my-3 space-y-1 text-sm" aria-label="Import history">
                  <strong>{filtered.length} of {groups["Import checks"].length} projects to check</strong>
                  {groups["Import checks"].length ? <p>Check the original import dates and whether each project was in the initial list.
                    A project with several issues appears once. Refresh after the source is corrected.</p>
                    : <p>All active projects have usable import dates and initial import status.</p>}
                  {coverage.missingChanges>0 && <p className="amber">Updates cannot be confirmed for {coverage.missingChanges} of {projects.length} projects.</p>}
                </section>
              ) : buyers ? (
                <div className="my-4 space-y-3">
                  {companyChecks && <p className="muted">
                    {companyChecks.role} projects with a buyer to verify. A listed contact may not buy the package.
                  </p>}
                  <div className="flex items-center flex-wrap gap-x-5 gap-y-2">
                    {(canCompare || sinceReview) && (
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={sinceReview}
                          onChange={(e) => setSinceReview(e.target.checked)}
                        />
                        Since my review
                      </label>
                    )}
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={contactFilter === "new_uncontacted"}
                        onChange={(e) => setContactFilter(e.target.checked ? "new_uncontacted" : "all")}
                      />
                      New jobs with no contact logged
                    </label>
                    <span className="muted text-xs">
                      {contactFilter === "new_uncontacted"
                        ? "Checked, open sites only. Excludes holds, queued outreach and scheduled actions."
                        : "Checked, open sites only. Excludes review holds."}
                    </span>
                  </div>
                  <div className={`grid grid-cols-2 md:grid-cols-3 gap-3 ${companyChecks ? "xl:grid-cols-5" : "xl:grid-cols-6"}`} role="group" aria-label="Buyer research filters">
                    {(["all", "recheck", "recorded", "possible", "other", "missing"] as const).map((key) => {
                      if (companyChecks && key === "recorded") return null;
                      const item = key === "all" ? { label: companyChecks ? "All checks" : "All research", tone: "neutral" } : buyerActions[key];
                      return (
                        <Button
                          key={key}
                          variant="outline"
                          aria-pressed={buyerFilter === key}
                          className="h-auto min-w-0 flex-col items-start gap-1 whitespace-normal text-left p-3 rounded-xl shadow-none aria-pressed:border-primary aria-pressed:bg-primary/5"
                          onClick={() => setBuyerFilter(key)}
                        >
                          <span className={"text-xs font-semibold " + item.tone}>{item.label}</span>
                          <span className="text-2xl font-semibold">{hasContacts && !reviewUnavailable ? buyerLists[key].length : "—"}</span>
                        </Button>
                      );
                    })}
                  </div>
                  <p className="text-xs muted">
                    {buyerFilter === "all"
                      ? "Package records take priority over site job titles. Recheck the buying team when the winning contractor differs."
                      : buyerActions[buyerFilter].action}
                  </p>
                </div>
              ) : view === "Quotes to review" ? (
                <>
                  <div className="metrics" role="group" aria-label="Quote review dates">
                    {quoteFilters.map(([label, Icon]) => (
                      <Button
                        key={label}
                        variant="outline"
                        aria-pressed={quoteFilter === label}
                        disabled={!hasContacts && quoteFilter !== label}
                        className="h-auto min-w-0 justify-between items-start rounded-xl p-3 text-left shadow-none aria-pressed:border-primary aria-pressed:bg-primary/5"
                        onClick={() => setQuoteFilter(quoteFilter === label ? null : label)}
                      >
                        <span className="space-y-1">
                          <span className="block text-muted-foreground">{label}</span>
                          <span className="block text-2xl font-semibold">{hasContacts ? quoteLists[label].length : "—"}</span>
                        </span>
                        <span className="bg-muted text-muted-foreground rounded-lg p-2"><Icon /></span>
                      </Button>
                    ))}
                  </div>
                  <div className="mb-3 flex flex-wrap items-center gap-2 muted">
                    {packages && (
                      <select className="field" aria-label="Quote recipient and award" value={comparison}
                        onChange={event => setComparison(event.target.value)}>
                        <option value="">All quote and award checks</option>
                        {Object.entries(quoteAwardLabels).map(([key, label]) =>
                          <option key={key} value={key}>{label}</option>)}
                      </select>
                    )}
                    <span>Only dates set while quoting count here. Check the tender board before following up.</span>
                    {quoteFilter && (
                      <Button size="sm" variant="outline" onClick={() => setQuoteFilter(null)}>Clear date filter</Button>
                    )}
                  </div>
                </>
              ) : view === "Daily review" ? (
                <p className="my-3 text-sm muted">
                  One row per project with a project task, team action, follow-up or quote review due.
                  Internal checks only. Check ownership, holds and agreed callbacks
                  in your team records before contacting anyone.
                </p>
              ) : view === "Due or overdue" ? (
                <Stats
                  hasHydrated
                  stats={[
                    {
                      label: "Overdue actions",
                      icon: CalendarClock,
                      value: hasContacts
                        ? String(actionDates.filter(date => date && date < today).length)
                        : "—",
                    },
                    {
                      label: "Actions due today",
                      icon: CalendarCheck,
                      value: hasContacts
                        ? String(actionDates.filter(date => date === today).length)
                        : "—",
                    },
                    {
                      label: "Main contractors",
                      icon: Building2,
                      value: String(
                        distinct(filtered.map((p) => p.MainContractor)).length,
                      ),
                    },
                    {
                      label: "Missing site contact",
                      icon: Users,
                      value: String(
                        filtered.filter(missingSiteContact).length,
                      ),
                    },
                  ]}
                />
              ) : datedUpdates ? null : catchUp || prospects || view === "Site checks needed" ? (
                <Stats
                  hasHydrated
                  stats={[
                    {
                      label:
                        view === "Site checks needed"
                          ? "Unverified sites"
                          : updates ? "Updated in selection" : "New in selection",
                      icon:
                        view === "Site checks needed" ? Search : CalendarPlus,
                      value:
                        hasDates || view === "Site checks needed"
                          ? String(filtered.length)
                          : "—",
                    },
                    {
                      label: "Main contractors",
                      icon: Building2,
                      value: String(
                        distinct(filtered.map((p) => p.MainContractor)).length,
                      ),
                    },
                    {
                      label: "Site contact listed",
                      icon: Users,
                      value: String(
                        filtered.filter((p) => p.SiteContact?.name).length,
                      ),
                    },
                    {
                      label: "Missing site contact",
                      icon: MailQuestion,
                      value: String(
                        filtered.filter(missingSiteContact).length,
                      ),
                    },
                  ]}
                />
              ) : view === "All projects" && unfiltered ? (
                <div className="metrics" role="group" aria-label="Project review shortcuts">
                  {dashboard.map(([target, label, Icon, available]) => {
                    const ready = available && !pendingUpdate;
                    return (
                      <Button
                        key={target}
                        variant="outline"
                        className="h-auto min-w-0 justify-between items-start rounded-xl p-3 text-left shadow-none"
                        disabled={!ready}
                        onClick={() => {
                          clear();
                          if (target === "Updated projects") openChanges();
                          else select(target);
                        }}
                      >
                        <span className="space-y-1 whitespace-normal">
                          <span className="block text-muted-foreground">{label}</span>
                          <span className="block text-2xl font-semibold">{ready ? groups[target].length : "—"}</span>
                        </span>
                        <Icon className="text-muted-foreground" />
                      </Button>
                    );
                  })}
                </div>
              ) : (
                <SelectionStats rows={filtered} arrivals={groups["New yesterday"]} finishing={groups["Finishing in 90 days"]} />
              )}
              {(finish || view === "Finishing in 90 days") && (
                <p className="mb-3 muted">
                  {finish === "unknown"
                    ? "Site finish missing or unverified. Check the programme with the contractor."
                    : "Site finish only. Confirm the package start and buying deadline with the project team."}
                </p>
              )}
              {view === "Site checks needed" && (
                <p className="mb-3 muted">
                  No confirmed site status or check date. Review the source and
                  buyer before contacting anyone.
                </p>
              )}
              {!reviewUnavailable && !historyUnavailable && !checksPaused && (view!=="Import checks" || groups[view].length>0) && <ProjectGrid
                key={view + ":" + prospects + ":" + viewRevision}
                sorting={filters.sorting}
                changeSorting={filters.changeSorting}
                caughtUp={Boolean(
                  (view === "Since my review" || (buyers && sinceReview)) &&
                  cutoff &&
                  !pendingUpdate &&
                  !coverage.missingDiscovery &&
                  groups["Since my review"].length === 0,
                )}
                mode={
                  view==="Import checks" ? "imports" : updates ? "updates" : buyers
                    ? "buyers"
                    : view === "Daily review"
                    ? "daily"
                    : view === "Quotes to review"
                    ? "quotes"
                    : view === "Due or overdue"
                      ? "due"
                      : prospects
                        ? "prospects"
                        : "register"
                }
                data={filtered}
                packages={packages}
                related={related}
                today={today}
                open={open}
                company={company}
              />}
            </>
          )}
          {chosen && (
            <ProjectDrawer
              key={chosen.Id}
              focus={focus}
              pendingUpdate={pendingUpdate}
              project={chosen}
              projects={projects}
              related={related.get(chosen.Id)}
              workspace={team}
              read={read}
              today={today}
              close={() => open(null)}
              company={company}
            />
          )}
        </section>
      </main>
    </>
  );
}
