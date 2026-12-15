import { useMemo, useState } from "react";
import { ArrowUp, ListOrdered, Plus, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  companyGroups,
  projectSearchText,
  rankOpportunities,
  shortlistArguments,
} from "../../src/projectInbox.js";
import { ProjectGrid } from "./project-grid";
import { distinct, type Project, type RelatedActivity, type Team } from "./projects";

type Rule = Partial<
  Record<
    | "main_contractor_id"
    | "client_id"
    | "location"
    | "project_type"
    | "trade"
    | "main_contract_stage",
    string
  >
>;
export type ShortlistView = { period: string; rules: Rule[] };
export type TeamView = { name: string; new_since: string; priorities: Rule[] };
type Props = {
  teamViews?: TeamView[];
  savedView: ShortlistView | null;
  saveView: (view: ShortlistView | null) => void;
  team?: Team;
  projects: Project[];
  cutoff?: string | null;
  today: string;
  query: string;
  pending: boolean;
  reload: () => void;
  open: (p: Project) => void;
  company: (p: Project) => void;
  related: Map<string, RelatedActivity>;
};

function optionsFor(projects: Project[]) {
  const companies = companyGroups(projects);
  const firms = (role: string) =>
    companies
      .filter((g) => g.role === role && g.sourceId && g.sourceId.length <= 64)
      .map((g) => ({
        value: String(g.sourceId),
        label: g.name + " · " + g.sourceId,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  const options = (items: (string | undefined)[], max: number) =>
    distinct(items.map((s) => s?.trim()))
      .filter((s) => s.length <= max)
      .map((value) => ({ value, label: value }));
  return {
    main_contractor_id: { name: "Contractor", items: firms("Main contractor") },
    client_id: { name: "Client", items: firms("Client") },
    location: {
      name: "Location",
      items: options(
        projects.map((p) => p.LaId),
        200,
      ),
    },
    project_type: {
      name: "Project type",
      items: options(projects.map((p) => p.ProjectType), 80),
    },
    trade: {
      name: "Trade",
      items: options(
        projects.map((p) => p.Package?.trade),
        120,
      ),
    },
    main_contract_stage: {
      name: "Stage",
      items: [
        { value: "tender", label: "Tender" },
        { value: "live", label: "Live" },
      ],
    },
  };
}

function AgentSettings({ settings }: { settings: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(settings);
      setMessage("Settings copied.");
    } catch {
      setMessage("Select and copy the settings above.");
    }
  }
  return (
    <details className="border-t pt-2 space-y-2">
      <summary className="cursor-pointer font-medium">Use these priorities with my agent</summary>
      <p>In your authorised agent, check the workspace with get_workspace_context first.
        If it matches, use these settings with get_bd_brief. This reads current results, not a saved list.</p>
      <textarea className="field w-full font-mono text-xs" readOnly rows={5}
        aria-label="Agent shortlist settings" value={settings} />
      <Button size="sm" variant="outline" onClick={copy}>Copy settings</Button>
      <span role="status" className="ml-2">{message}</span>
    </details>
  );
}

export function Shortlist({
  teamViews,
  savedView,
  saveView,
  team,
  projects,
  cutoff,
  today,
  query,
  pending,
  reload,
  open,
  company,
  related,
}: Props) {
  const defaultPeriod = cutoff ? "review" : "7";
  const [period, setPeriod] = useState(savedView?.period ?? defaultPeriod);
  const [rules, setRules] = useState<Rule[]>(savedView?.rules ?? []);
  const [choice, setChoice] = useState<Rule>({});
  const options = useMemo(() => optionsFor(projects), [projects]);
  const fields = Object.keys(options) as (keyof Rule)[];
  const describe = (rule: Rule) =>
    fields
      .filter((k) => rule[k])
      .map(
        (k) =>
          options[k].name +
          ": " +
          (options[k].items.find((item) => item.value === rule[k])?.label ??
            rule[k]),
      )
      .join(" · ");
  const ranked = useMemo(
    () => rankOpportunities(projects, rules, period, cutoff, today),
    [projects, rules, period, cutoff, today],
  );
  const results = useMemo(() => {
    const rows: Project[] = [];
    const reasons = new Map<string, number>();
    const filter = query.trim().toLowerCase();
    for (const { project, rule } of ranked ?? []) {
      if (!projectSearchText(project).includes(filter)) continue;
      rows.push(project);
      if (rule) reasons.set(project.Id, rule);
    }
    return { rows, reasons };
  }, [ranked, query]);
  const choosing = fields.some((k) => choice[k]);
  const sameRule = (a: Rule, b: Rule) => fields.every((k) => a[k] === b[k]);
  const saved = savedView?.period === period &&
    savedView.rules.length === rules.length &&
    rules.every((rule, i) => sameRule(rule, savedView.rules[i]));
  const matchingView = teamViews?.find((view) =>
    view.new_since === period && view.priorities.length === rules.length &&
    rules.every((rule, i) => sameRule(rule, view.priorities[i])));
  const valid = choosing && !rules.some((rule) => sameRule(rule, choice));
  const packages = projects.every((p) => p.Package !== undefined);
  const settings = shortlistArguments(team, period, rules);
  return (
    <>
      <div className="toolbar">
        <h1>
          <ListOrdered size={16} />
          New business shortlist{" "}
          <span>· {pending || !ranked ? "—" : results.rows.length}</span>
        </h1>
        <div className="actions">
          <select
            aria-label="Shortlist period"
            className="field"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {cutoff && <option value="review">Since my review</option>}
            <option value="yesterday">Yesterday</option>
            <option value="last_week">Last week (Mon–Sun)</option>
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <Button onClick={reload}>
            <RefreshCw />
            Refresh
          </Button>
        </div>
      </div>
      <p className="text-sm my-3">
        New projects with no contact logged in SiteFinder. Check ownership and
        other conversations before contacting anyone.
      </p>
      <section
        className="border rounded-lg p-3 mb-4 text-sm space-y-3"
        aria-label="Research priorities"
      >
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-auto">What should come first?</strong>
          {teamViews?.length ? (
            <select className="field max-w-full sm:max-w-48" aria-label="Use team shortlist"
              value={matchingView?.name ?? ""} disabled={pending || choosing}
              onChange={(event) => {
                const view = teamViews.find((v) => v.name === event.target.value);
                if (!view || (view.new_since === "review" && !cutoff)) return;
                setPeriod(view.new_since);
                setRules(view.priorities);
              }}>
              <option value="" disabled>Use team shortlist…</option>
              {teamViews.map((view) => (
                <option key={view.name} value={view.name} disabled={view.new_since === "review" && !cutoff}>
                  {view.name}{view.new_since === "review" && !cutoff ? " · needs review point" : ""}
                </option>
              ))}
            </select>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={pending || !ranked || choosing || saved}
            onClick={() => saveView({ period, rules })}
          >
            {savedView ? "Update view" : "Save view"}
          </Button>
          {savedView && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={pending || (saved && !choosing)}
                onClick={() => {
                  setPeriod(savedView.period);
                  setRules(savedView.rules);
                  setChoice({});
                }}
              >
                Restore view
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  saveView(null);
                  setPeriod(defaultPeriod);
                  setRules([]);
                  setChoice({});
                }}
              >
                Clear saved view
              </Button>
            </>
          )}
        </div>
        <p className="muted">
          Only matching jobs appear, newest first within each priority. Company numbers are CCS IDs.
        </p>
        <div className="flex gap-2 flex-wrap items-center">
          {fields.map((k) => (
            <select
              className="field max-w-full sm:max-w-48"
              key={k}
              aria-label={"Priority " + options[k].name}
              value={choice[k] ?? ""}
              disabled={
                !options[k].items.length ||
                (!packages && (k === "trade" || k === "main_contract_stage"))
              }
              onChange={(e) => {
                const next = { ...choice };
                if (e.target.value) next[k] = e.target.value;
                else delete next[k];
                setChoice(next);
              }}
            >
              <option value="">{options[k].name} · Any</option>
              {options[k].items.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ))}
          <Button
            disabled={!valid || rules.length >= 50 || pending}
            onClick={() => {
              setRules([...rules, choice]);
              setChoice({});
            }}
          >
            <Plus />
            Add priority
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setRules([]);
              setChoice({});
            }}
          >
            Clear priorities
          </Button>
        </div>
        {!packages && (
          <p className="muted">Trade and stage evidence unavailable.</p>
        )}
        {!rules.length && (
          <p className="muted">
            No priorities applied. Showing eligible projects newest first.
          </p>
        )}
        {rules.map((rule, i) => (
          <div
            className="flex gap-2 items-center border-t pt-2"
            key={JSON.stringify(rule)}
          >
            <span className="font-medium">#{i + 1}</span>
            <span className="flex-1 break-words min-w-0">{describe(rule)}</span>
            {i > 0 && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={"Move priority " + (i + 1) + " up"}
                onClick={() => {
                  const next = [...rules];
                  next.splice(i, 1);
                  next.splice(i - 1, 0, rule);
                  setRules(next);
                }}
              >
                <ArrowUp />
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              aria-label={"Remove priority " + (i + 1)}
              onClick={() => setRules(rules.filter((r) => r !== rule))}
            >
              <X />
            </Button>
          </div>
        ))}
        <p className="muted text-xs" role="status">
          {choosing ? "Add the priority or reset its fields before saving." :
            saved ? "View saved for this workspace." : savedView ? "Unsaved changes." : "Save the period and priorities for this workspace."}{" "}
          Refreshing, leaving the tab or switching workspaces clears the saved view.
          {query.trim() && " Search text is excluded."}
        </p>
        {settings && ranked && !pending && (
          query.trim() ? <p>Clear search to share the same priorities with your agent.</p>
            : <AgentSettings key={JSON.stringify(settings)} settings={JSON.stringify(settings, null, 2)} />
        )}
      </section>
      {pending || !ranked ? (
        <p role="status">
          Shortlist paused. Refresh the register to check discovery, contact
          history and package evidence.
        </p>
      ) : (
        <ProjectGrid
          key={JSON.stringify([period, rules])}
          data={results.rows}
          mode="prospects"
          priorities={rules.length ? results.reasons : undefined}
          related={related}
          today={today}
          open={open}
          company={company}
        />
      )}
    </>
  );
}
