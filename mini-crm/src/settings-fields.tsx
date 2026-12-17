import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { contractorId } from "../../src/projectInbox.js";
import { researchCompany, sourceProjectType } from "../../src/teamFocus.js";
import { distinct, type Project } from "./projects";
import type { MorningProfile, TeamFocus } from "./morning-brief";
import { channelFields, channelLabels, channelNames, qualificationFields, qualificationKeys, type Channels } from "./team-focus";
import type { EditableDraft } from "./team-settings";

type Props = { value: EditableDraft; change: (next: EditableDraft) => void; projects: Project[]; retainChannels: boolean };
type Option = { value: string; label: string };
type Source = MorningProfile["task_source"];
const sections = { tasks: "Tasks", tenders: "Tenders", discovery: "New work" };
const orders: MorningProfile["order"][] = [
  ["tasks", "tenders", "discovery"], ["tasks", "discovery", "tenders"],
  ["tenders", "tasks", "discovery"], ["tenders", "discovery", "tasks"],
  ["discovery", "tasks", "tenders"], ["discovery", "tenders", "tasks"],
];
const field = "field w-full min-w-0 h-9";
const zones = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])];

function SourceField({ label, value, change }: {
  label: string; value: Source; change: (next: Source) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1">
      {label}
      <select className={field} aria-label={label} value={value}
        onChange={e => change(e.target.value as Source)}>
        <option value="unknown">Unknown</option>
        <option value="external">External</option>
        <option value="not_configured">Not configured</option>
      </select>
    </label>
  );
}

function choices(projects: Project[]) {
  const options = (labels: (string | undefined)[]) =>
    distinct(labels).filter(v => v.length <= 80 && v !== "__manual__").map(value => ({ value, label: value }));
  const firms = new Map<string, Set<string>>();
  for (const project of projects) {
    const id = contractorId(project);
    if (!id || id.length > 64) continue;
    const names = firms.get(id) ?? new Set<string>();
    const name = project.MainContractor?.trim();
    if (name) names.add(name);
    firms.set(id, names);
  }
  const contractors = Array.from(firms, ([value, names]) => ({
    value, label: (names.size ? [...names].join(" / ") + " · " : "") + "CCS " + value,
  })).sort((a, b) => a.label.localeCompare(b.label));
  return {
    contractors,
    companies:distinct(projects.map(p=>p.MainContractor?.trim())).filter(researchCompany)
      .map(value=>({value,label:value})),
    locations: options(projects.map(p => p.LaId?.trim())),
    types: options(projects.map(p => sourceProjectType(p.ProjectType) ? p.ProjectType : undefined)),
    trades: options(projects.map(p => p.Package?.trade?.trim())),
    titles: options(projects.map(p => p.SiteContact?.role?.trim())),
  };
}

function Choices({ label, item, options, values, change, limit, trade }: {
  label: string; item: "Location" | "Project type" | "Contractor ID" | "Job title" | "Research company";
  options: Option[]; values: string[];
  change: (values: string[]) => void; limit: number; trade?: number;
}) {
  // The parent always holds the entire draft, including unfinished manual entries.
  const [editing, edit] = useState<number | null>(null);
  const contractor = item === "Contractor ID";
  const name = contractor ? "contractor" : item.toLowerCase();
  const scope = trade ? " " + trade : "";
  const key = (v: string) => item === "Project type" ? v : v.trim().toLowerCase();
  const chosen = new Set(values.map(key));
  const available = options.filter(o => !chosen.has(key(o.value)));
  return (
    <div className="space-y-1 min-w-0">
      <label className="grid min-w-0 gap-1">
        {label}
        <select className={field} aria-label={"Add " + name + scope} value=""
          disabled={values.length >= limit}
          onChange={e => {
            const manual = e.target.value === "__manual__";
            edit(manual ? values.length : null);
            change([...values, manual ? "" : e.target.value]);
          }}>
          <option disabled value="">{values.length >= limit ? "Limit reached" : "Add " + name + "…"}</option>
          <option value="__manual__">Enter {contractor ? "CCS ID" : name} manually…</option>
          {available.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-1">
        {values.map((v, i) => {
          const description = options.find(o => o.value === v)?.label ?? (contractor ? "CCS " + v : v);
          const input = editing === i || !v.trim();
          const index = (trade ? trade + "." : "") + (i + 1);
          return (
            <div key={i} className={"flex min-w-0 max-w-full items-center rounded-md " +
              (input ? "w-full gap-1" : "bg-muted pl-2")}>
              {input ? (
                <Input autoFocus={editing === i} aria-label={item + " " + index}
                  value={v} autoComplete="off" inputMode={contractor ? "numeric" : "text"}
                  placeholder={contractor ? "Exact CCS contractor ID" : item}
                  onChange={e => change(values.map((old,j) => j === i ? e.target.value : old))}
                  onFocus={() => edit(i)}
                  onBlur={e => {
                    if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) edit(null);
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }} />
              ) : (
                <button type="button" className="min-w-0 py-1 break-words text-left hover:underline"
                  aria-label={"Edit " + name + " " + description + (trade ? " for trade " + trade : "")}
                  onClick={() => edit(i)}>{description}</button>
              )}
              <Button type="button" variant="ghost" size="icon-xs"
                onMouseDown={e => { if (input) e.preventDefault(); }}
                aria-label={"Remove " + name + " " + (v || index) + (trade ? " for trade " + trade : "")}
                onClick={() => { edit(null); change(values.filter((_,j) => j !== i)); }}>
                <X />
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsFields({ value, change, projects, retainChannels }: Props) {
  const { morning, focus } = value;
  const qualification = focus?.qualification;
  const items = useMemo(() => choices(projects), [projects]);
  const tradesId = useId();
  const update = (patch: Partial<NonNullable<EditableDraft["focus"]>>) => {
    if (focus) change({ ...value, focus: { ...focus, ...patch } });
  };
  const changeCrm = (crm: TeamFocus["crm"]) => {
    if (crm !== "external" && qualification?.before_invitation === "existing_lead") {
      const { before_invitation, ...remaining } = qualification;
      update({ crm, qualification: remaining });
    } else update({ crm });
  };
  const tradeAt = (index: number, patch: Partial<TeamFocus["packages"][number]>) => {
    if (focus) update({ packages: focus.packages.map((pack, i) => i === index ? { ...pack, ...patch } : pack) });
  };
  return (
    <div className="space-y-3 text-xs">
      <fieldset className="min-w-0 space-y-2 rounded-lg border px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">Morning brief</legend>
        {morning ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1">
                Team morning order
                <select className={field} aria-label="Team morning order" value={morning.order.join(",")}
                  onChange={e => change({ ...value, morning: { ...morning,
                    order: orders.find(o => o.join(",") === e.target.value) ?? [],
                  } })}>
                  <option value="" disabled>Choose the order…</option>
                  {orders.map(o => <option key={o.join(",")} value={o.join(",")}>{o.map(k => sections[k]).join(" → ")}</option>)}
                </select>
              </label>
              <SourceField label="Task source" value={morning.task_source}
                change={task_source => change({ ...value, morning: { ...morning, task_source } })} />
            </div>
            <Button type="button" size="xs" variant="ghost" onClick={() => change({ ...value, morning: null })}>
              <X /> Remove morning brief
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="outline"
            onClick={() => change({ ...value, morning: { order: [], task_source: "unknown" } })}>
            <Plus /> Set up morning brief
          </Button>
        )}
      </fieldset>
      <fieldset className="min-w-0 space-y-3 rounded-lg border px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">Team focus</legend>
        {focus ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="col-span-2 grid min-w-0 gap-1 sm:col-span-1">
                Team time zone
                <select className={field} aria-label="Team time zone" value={focus.time_zone}
                  onChange={e => update({ time_zone: e.target.value })}>
                  <option value="" disabled>Choose a time zone…</option>
                  {focus.time_zone && !zones.includes(focus.time_zone) && <option>{focus.time_zone}</option>}
                  {zones.map(zone => <option key={zone}>{zone}</option>)}
                </select>
              </label>
              <SourceField label="CRM" value={focus.crm} change={changeCrm} />
              <SourceField label="Mail" value={focus.mail} change={mail => update({ mail })} />
            </div>
            <p className="muted">Deadlines use the UK calendar. These preferences describe team practice and give no account access.</p>
            <div className="border-t pt-3 space-y-2">
              {focus.channels ? <>
                <p className="font-medium">Contact rules</p>
                <div className="grid gap-2 md:grid-cols-3">
                  {channelFields.map(key => (
                    <label key={key} className="grid gap-1 min-w-0">{channelNames[key]}
                      <select className={field} aria-label={channelNames[key]} value={focus.channels![key]}
                        onChange={event=>update({channels:{...focus.channels!,[key]:event.target.value as Channels[typeof key]}})}>
                        {Object.entries(channelLabels).map(([code,label])=><option value={code} key={code}>{label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <p className="muted">Choose who must review each channel. Hold contact while policy is unclear.
                  Account permissions, campaign approvals and opt-outs still apply.</p>
                {!retainChannels && <Button type="button" size="xs" variant="ghost" onClick={()=>{
                  const {channels, ...rest}=focus;
                  change({...value,focus:rest});
                }}><X /> Remove draft contact rules</Button>}
              </> : (
                <Button type="button" size="sm" variant="outline"
                  onClick={()=>update({channels:{phone:"unknown",personal_email:"unknown",campaign:"unknown"}})}>
                  <Plus /> Add contact rules
                </Button>
              )}
            </div>
            <div className="border-t pt-3 space-y-2">
              <p>Choose at least one target. Each empty group allows any value.</p>
              <div className="grid gap-3 md:grid-cols-3">
                <Choices label="Locations" item="Location" options={items.locations}
                  values={focus.locations} change={locations => update({ locations })} limit={100} />
                <Choices label="Project types" item="Project type" options={items.types}
                  values={focus.project_types} change={project_types => update({ project_types })} limit={40} />
                <Choices label="Main contractors" item="Contractor ID" options={items.contractors}
                  values={focus.contractor_ids} change={contractor_ids => update({ contractor_ids })} limit={100} />
              </div>
            </div>
            <div className="space-y-2 border-t pt-3">
              <Choices label="Companies to research" item="Research company" options={items.companies}
                values={focus.research_companies ?? []} limit={25} change={companies=>{
                  if (companies.length) update({research_companies:companies});
                  else {
                    const {research_companies,...remaining}=focus;
                    change({...value,focus:remaining});
                  }
                }}/>
              <p className="muted">Add a company even without a project. Everyone in the workspace, including agents, can see these names. Leave out personal details. This list does not affect project ranking.</p>
            </div>
            <div className="space-y-2 border-t pt-3">
              <b>Trade packages and target titles</b>
              <p className="muted">Add at least one exact job title per trade. Verify buying authority separately.</p>
              <datalist id={tradesId}>{items.trades.map(o => <option key={o.value} value={o.value} />)}</datalist>
              {focus.packages.map(({ trade, roles }, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-start sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
                  <label className="grid min-w-0 gap-1">
                    Trade {i + 1}
                    <Input list={tradesId} value={trade} aria-label={"Trade " + (i + 1)}
                      autoComplete="off" placeholder="Choose or enter a trade"
                      onChange={e => tradeAt(i, { trade: e.target.value })} />
                  </label>
                  <Choices label="Target job titles" item="Job title" options={items.titles} trade={i + 1}
                    values={roles} change={roles => tradeAt(i, { roles })} limit={20} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={"Remove trade " + (i + 1)}
                    className="row-start-1 col-start-2 sm:col-start-3 mt-5"
                    onClick={() => update({ packages: focus.packages.filter((_, j) => i !== j) })}>
                    <X />
                  </Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" disabled={focus.packages.length >= 20}
                onClick={() => update({ packages: [...focus.packages, { trade: "", roles: [] }] })}>
                <Plus /> Add trade
              </Button>
            </div>
            <div className="space-y-2 border-t pt-3">
              {qualification ? (
                <>
                  <b>Qualification checks</b>
                  <p className="muted">Choose all three internal checks. Nothing is approved or changed. Keep commercial amounts private.</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    {qualificationKeys.map(key => {
                      const { label, options } = qualificationFields[key];
                      return (
                        <label key={key} className="grid min-w-0 gap-1">
                          {label}
                          <select className={field} aria-label={label} required value={qualification[key] ?? ""}
                            onChange={e => update({ qualification: { ...qualification, [key]: e.target.value } })}>
                            <option value="" disabled>Choose…</option>
                            {Object.entries(options).map(([code, text]) =>
                              code === "existing_lead" && focus.crm !== "external" ? null :
                                <option key={code} value={code}>{text}</option>
                            )}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                  {focus.crm !== "external" && <p className="muted">Checking an existing lead requires an external CRM.</p>}
                  <Button type="button" size="xs" variant="ghost" onClick={() => {
                    const { qualification, ...remaining } = focus;
                    change({ ...value, focus: remaining });
                  }}>
                    <X /> Remove qualification checks
                  </Button>
                </>
              ) : (
                <Button type="button" size="sm" variant="outline" onClick={() => update({ qualification: {} })}>
                  <Plus /> Add qualification checks
                </Button>
              )}
            </div>
            {retainChannels ? <p className="muted">Keep team focus while contact rules are in place.</p> :
            <Button type="button" size="xs" variant="ghost" onClick={() => change({ ...value, focus: null })}>
              <X /> Remove team focus
            </Button>}
          </>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => change({ ...value, focus: {
            locations: [], project_types: [], contractor_ids: [], packages: [],
            time_zone: "", crm: "unknown", mail: "unknown",
          } })}>
            <Plus /> Set up team focus
          </Button>
        )}
      </fieldset>
    </div>
  );
}
