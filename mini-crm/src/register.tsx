import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { inboxRange, siteCheckNeeded } from "../../src/projectInbox.js";
import { Directory } from "./directory";
import { Research } from "./research";
import { Connections } from "./connections";
import { ProjectGrid } from "./project-grid";
import { ProjectDrawer } from "./project-drawer";
import {
  day,
  distinct,
  programme,
  type Team,
  type Read,
  type Project,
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
function ImportSummary({ receipt }: { receipt?: ImportReceipt }) {
  if (!receipt)
    return (
      <p className="text-xs muted pt-3">
        Last import unknown. Refresh reloads saved projects only.
      </p>
    );
  return (
    <details className="text-xs muted pt-3">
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
  stagingLabel?: string;
  accessNotice?: string;
  onSelect?: () => void;
};
export function Register({
  teams,
  read,
  logout,
  preview,
  subscribe,
  stagingLabel,
  accessNotice,
  onSelect,
}: Props) {
  const [id, select] = useState("");
  const team = teams.find((t) => t.id === id);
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
          {teams.map((t) => (
            <Button
              key={t.id}
              variant="outline"
              className="justify-start w-full"
              onClick={() => {
                onSelect?.();
                select(t.id);
              }}
            >
              <Building2 />
              {t.name}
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
  ["Companies", Building2],
  ["People", Users],
  ["Research", Search],
  ["Connections", Plug],
] as const;
type Section = (typeof sections)[number][0];

function useFilters() {
  const [section, navigate] = useState<Section>("Projects");
  const [subset, scope] = useState<{ label: string; ids: Set<string> } | null>(
    null,
  );
  const [query, search] = useState("");
  const [view, select] = useState<View>("All projects");
  const [range, showRange] = useState(false);
  const [onlyUncontacted, setOnlyUncontacted] = useState(false);
  const [since, from] = useState("");
  const [untilSeen, to] = useState("");
  const [firm, setFirm] = useState("");
  const [location, setLocation] = useState("");
  const clear = useCallback(() => {
    scope(null);
    navigate("Projects");
    search("");
    from("");
    to("");
    showRange(false);
    setOnlyUncontacted(false);
    setFirm("");
    setLocation("");
    select("All projects");
  }, []);
  return {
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
    onlyUncontacted,
    setOnlyUncontacted,
    since,
    from,
    untilSeen,
    to,
    firm,
    setFirm,
    location,
    setLocation,
    clear,
  };
}

function Selected({
  team,
  read,
  subscribe,
  change,
  logout,
  preview,
  stagingLabel,
}: Omit<Props, "teams"> & { team: Team; change: () => void }) {
  const filters = useFilters();
  const clearFilters = filters.clear;
  const [revision, refresh] = useState(0);
  const [projects, show] = useState<Project[] | null>(null);
  const [role, setRole] = useState("");
  const [roleChanged, notifyRoleChange] = useState(false);
  const lastRole = useRef("");
  const [receipt, setReceipt] = useState<ImportReceipt>();
  const [failed, fail] = useState(false);
  const [retrying, reconnect] = useState(false);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [pendingUpdate, setPendingUpdate] = useState(false);
  const drawerOpen = useRef(false);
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
      requireRole: true,
      show: (
        rows: Project[],
        lastImport: ImportReceipt | undefined,
        currentRole: string,
      ) => {
        if (lastRole.current && lastRole.current !== currentRole)
          notifyRoleChange(true);
        lastRole.current = currentRole;
        setRole(currentRole);
        setReceipt(lastImport);
        show(rows);
      },
      recover: true,
      reset: (error: boolean, retry: boolean) => {
        drawerOpen.current = false;
        setPendingUpdate(false);
        setReceipt(undefined);
        show(null);
        if (error && !retry) clearFilters();
        reconnect(retry);
        fail(error);
      },
    });
  }, [team.id, read, revision, clearFilters]);
  if (!projects)
    return (
      <main className="p-6 space-y-4">
        <p role="status">
          {retrying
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
    <Board
      key={role}
      role={role}
      roleChanged={roleChanged}
      dismissNotice={() => notifyRoleChange(false)}
      {...{
        projects,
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
  );
}

const views = [
  ["All projects", HardHat, "Projects"],
  ["New yesterday", CalendarPlus, "Companies"],
  ["New in last 30 days", CalendarClock, "Tasks"],
  ["Finishing in 90 days", CalendarCheck, "People"],
  ["Missing dates", CalendarX, "Opportunities"],
  ["Site checks needed", Search, "Tasks"],
  ["New, no contact", MailQuestion, "People"],
  ["Contacted", MailCheck, "Tasks"],
  ["Due or overdue", CalendarClock, "Opportunities"],
  ["In queue", Inbox, "Companies"],
  ["Needs review", Ban, "Opportunities"],
] as const;
type View = (typeof views)[number][0];
function Board({
  role,
  roleChanged,
  dismissNotice,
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
    onlyUncontacted,
    setOnlyUncontacted,
    since,
    from,
    untilSeen,
    to,
    firm,
    setFirm,
    location,
    setLocation,
    clear,
  } = filters;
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
  const today = day(new Date().toISOString())!;
  const [yesterday] = inboxRange(
    { period: "yesterday", since: "", until: "" },
    today,
  );
  const [month] = inboxRange({ period: "30", since: "", until: "" }, today);
  const catchUp = view === "New yesterday" || view === "New in last 30 days";
  const prospects = view === "New, no contact" || (catchUp && onlyUncontacted);
  const until = new Date(Date.parse(today) + 89 * 86400000)
    .toISOString()
    .slice(0, 10);
  const company = useCallback(
    (name: string) => {
      clear();
      open(null);
      setFirm(name);
    },
    [clear, open],
  );
  const fresh = useCallback(
    (p: Project) => {
      const seen = day(p.FirstSeenAt);
      return (
        p.DiscoveredAfterBaseline === true &&
        seen !== undefined &&
        seen <= today &&
        Date.parse(p.FirstSeenAt!) <= Date.now()
      );
    },
    [today],
  );
  const groups = useMemo(
    () => ({
      "New, no contact": projects.filter(
        (p) => fresh(p) && p.Contact?.group === "none",
      ),
      Contacted: projects.filter(
        (p) => p.Contact?.group === "contacted" || p.Contact?.contacted,
      ),
      "In queue": projects.filter((p) => p.Contact?.group === "queued"),
      "Due or overdue": projects.filter((p) => {
        const date = day(p.Contact?.next?.at);
        return date && date <= today && p.Contact?.group !== "review";
      }),
      "Needs review": projects.filter(
        (p) => !p.Contact || p.Contact.group === "review",
      ),
      "All projects": projects,
      "New yesterday": projects.filter(
        (p) => fresh(p) && day(p.FirstSeenAt) === yesterday,
      ),
      "New in last 30 days": projects.filter((p) => {
        const date = day(p.FirstSeenAt);
        return fresh(p) && date && date >= month && date <= today;
      }),
      "Finishing in 90 days": projects.filter(
        (p) =>
          !p.SiteClosed &&
          p.SiteEndDate &&
          p.SiteEndDate >= today &&
          p.SiteEndDate <= until,
      ),
      "Missing dates": projects.filter(
        (p) => programme(p, today) === "Dates missing",
      ),
      "Site checks needed": projects.filter(siteCheckNeeded),
    }),
    [projects, today, yesterday, month, until, fresh],
  );
  const companies = useMemo(
    () => distinct(projects.map((p) => p.MainContractor)),
    [projects],
  );
  const locations = useMemo(
    () => distinct(projects.map((p) => p.LaId)),
    [projects],
  );
  const selection = useMemo(
    () =>
      groups[view].filter(
        (p) =>
          (!subset || subset.ids.has(p.Id)) &&
          (!since || (day(p.FirstSeenAt) ?? "") >= since) &&
          (!untilSeen || (day(p.FirstSeenAt) ?? "9999-99-99") <= untilSeen) &&
          (!firm || firm === p.MainContractor) &&
          (!location || location === p.LaId) &&
          [
            p.Name,
            p.Client,
            p.MainContractor,
            p.LaId,
            p.Id,
            p.SiteContact?.name,
            p.SiteContact?.role,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [groups, view, firm, location, query, since, untilSeen, subset],
  );
  const hasDates = projects.some(
    (p) => day(p.FirstSeenAt) && p.DiscoveredAfterBaseline != null,
  );
  const hasContacts = projects.some((p) => p.Contact);
  const uncontacted = useMemo(
    () => selection.filter((p) => p.Contact?.group === "none"),
    [selection],
  );
  const filtered = catchUp && onlyUncontacted ? uncontacted : selection;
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
                {views.map(([label, Icon, page]) => (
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
                        select(label);
                        showRange(label === "New, no contact");
                        setOpenMobile(false);
                      }}
                    >
                      <Icon data-page={page} />
                      {label}
                      <span className="count">
                        {(!hasDates && label.startsWith("New")) ||
                        (!hasContacts &&
                          [
                            "Contacted",
                            "In queue",
                            "New, no contact",
                            "Due or overdue",
                          ].includes(label))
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
            {section === "Connections" ? (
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
            {section}
          </div>
          {section === "Connections" ? (
            <div className="ml-auto" />
          ) : (
            <div className="relative search">
              <Search size={16} />
              <Input
                className="pl-9 h-8"
                type="search"
                aria-label={"Search " + section.toLowerCase()}
                placeholder={"Search " + section.toLowerCase() + "…"}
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
        <section className="body">
          {roleChanged && (
            <div
              className="flex gap-3 items-center bg-muted px-3 py-2 rounded-lg mt-3"
              role="status"
            >
              <span>
                Your role in {team.name} changed to {role}. Open records were
                closed. Unsaved changes were not kept.
              </span>
              <Button size="sm" variant="outline" onClick={dismissNotice}>
                Dismiss
              </Button>
            </div>
          )}
          {!preview && connection === "interrupted" && (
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
          {section === "Connections" ? (
            <Connections team={team} read={read} preview={preview} />
          ) : section === "Research" ? (
            <Research
              team={team.id}
              read={read}
              query={query}
              review={team.review}
              preview={preview}
            />
          ) : section !== "Projects" ? (
            <Directory
              key={section}
              team={team.id}
              read={read}
              section={section}
              projects={projects}
              query={query}
              open={open}
              showProjects={(label, rows) => {
                clear();
                scope({ label, ids: new Set(rows.map((p) => p.Id)) });
              }}
            />
          ) : (
            <>
              <div className="toolbar">
                <h1>
                  <Table2 size={15} />
                  {subset?.label || view}
                  <span>· {filtered.length}</span>
                </h1>
                <div className="actions">
                  <select
                    className="field max-w-48"
                    aria-label="Main contractor"
                    value={firm}
                    onChange={(e) => setFirm(e.target.value)}
                  >
                    <option value="">All contractors</option>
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
                    {locations.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    aria-expanded={range}
                    onClick={() => showRange(!range)}
                  >
                    <CalendarPlus />
                    {since || untilSeen
                      ? [since || "Start", untilSeen || "Today"].join(" – ")
                      : "First seen"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={
                      !subset &&
                      !since &&
                      !untilSeen &&
                      !firm &&
                      !location &&
                      !query &&
                      view === "All projects"
                    }
                    onClick={clear}
                  >
                    <SlidersHorizontal />
                    Reset
                  </Button>
                  <Button onClick={reload}>
                    <RefreshCw />
                    Refresh
                  </Button>
                </div>
              </div>
              <ImportSummary receipt={receipt} />
              {catchUp && (
                <div className="tools filters pb-3 text-xs">
                  <Button
                    variant={onlyUncontacted ? "outline" : "secondary"}
                    size="sm"
                    aria-pressed={!onlyUncontacted}
                    onClick={() => setOnlyUncontacted(false)}
                  >
                    All new · {selection.length}
                  </Button>
                  <Button
                    variant={onlyUncontacted ? "secondary" : "outline"}
                    size="sm"
                    aria-pressed={onlyUncontacted}
                    disabled={!hasContacts}
                    onClick={() => setOnlyUncontacted(true)}
                  >
                    No contact logged · {hasContacts ? uncontacted.length : "—"}
                  </Button>
                  <span className="muted">
                    First seen in SiteFinder, after the initial import.
                  </span>
                </div>
              )}
              {range && (
                <div className="tools filters pb-3 text-xs">
                  <b>First seen</b>
                  {!catchUp &&
                    (["yesterday", "7", "30", "90"] as const).map((period) => {
                      const [start, end] = inboxRange(
                        { period, since: "", until: "" },
                        today,
                      );
                      const active = since === start && untilSeen === end;
                      return (
                        <Button
                          key={period}
                          variant={active ? "secondary" : "ghost"}
                          size="sm"
                          aria-pressed={active}
                          onClick={() => {
                            from(start);
                            to(end);
                          }}
                        >
                          {period === "yesterday"
                            ? "Yesterday"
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
                      onChange={(e) => from(e.target.value)}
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
                      onChange={(e) => to(e.target.value)}
                    />
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      from("");
                      to("");
                    }}
                  >
                    Clear dates
                  </Button>
                  {since && untilSeen && since > untilSeen && (
                    <span role="alert">
                      Choose a start date before the end date.
                    </span>
                  )}
                </div>
              )}
              {view === "Due or overdue" ? (
                <Stats
                  hasHydrated
                  stats={[
                    {
                      label: "Overdue",
                      icon: CalendarClock,
                      value: hasContacts
                        ? String(
                            filtered.filter(
                              (p) =>
                                (day(p.Contact?.next?.at) ?? today) < today,
                            ).length,
                          )
                        : "—",
                    },
                    {
                      label: "Due today",
                      icon: CalendarCheck,
                      value: hasContacts
                        ? String(
                            filtered.filter(
                              (p) => day(p.Contact?.next?.at) === today,
                            ).length,
                          )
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
                        filtered.filter((p) => !p.SiteContact?.name).length,
                      ),
                    },
                  ]}
                />
              ) : catchUp || prospects || view === "Site checks needed" ? (
                <Stats
                  hasHydrated
                  stats={[
                    {
                      label:
                        view === "Site checks needed"
                          ? "Unverified sites"
                          : "New in selection",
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
                        filtered.filter((p) => !p.SiteContact?.name).length,
                      ),
                    },
                  ]}
                />
              ) : (
                <Stats
                  hasHydrated
                  stats={[
                    {
                      label: "Total projects",
                      value: String(projects.length),
                      icon: HardHat,
                    },
                    {
                      label: "New yesterday",
                      value: hasDates
                        ? String(groups["New yesterday"].length)
                        : "—",
                      icon: CalendarPlus,
                    },
                    {
                      label: "Main contractors",
                      value: String(companies.length),
                      icon: Building2,
                    },
                    {
                      label: "Finishing in 90 days",
                      value: String(groups["Finishing in 90 days"].length),
                      icon: CalendarCheck,
                    },
                  ]}
                />
              )}
              {view === "Site checks needed" && (
                <p className="mb-3 muted">
                  No confirmed site status or check date. Review the source and
                  buyer before contacting anyone.
                </p>
              )}
              {!hasDates && projects.length > 0 && (
                <p className="mb-3 muted">
                  First-seen dates unavailable for this workspace. New-project
                  counts are unknown.
                </p>
              )}
              {!hasContacts && projects.length > 0 && (
                <p className="mb-3 muted">
                  No verified contact history. These projects need review.
                </p>
              )}
              <ProjectGrid
                key={view + ":" + prospects}
                mode={
                  view === "Due or overdue"
                    ? "due"
                    : prospects
                      ? "prospects"
                      : "register"
                }
                data={filtered}
                today={today}
                open={open}
                company={company}
              />
            </>
          )}
          {chosen && (
            <ProjectDrawer
              key={chosen.Id}
              pendingUpdate={pendingUpdate}
              project={chosen}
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
