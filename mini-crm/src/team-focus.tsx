import type { focusFor } from "../../src/teamFocus.js";

type Practice = "external" | "not_configured" | "unknown";
export const channelNames = { phone: "Phone calls", personal_email: "Personal email", campaign: "Campaigns" };
export const channelLabels = {
  unknown: "Check team policy", disabled: "Do not use",
  owner_review: "Owner review", manager_review: "Manager review",
};
export type Channels = Record<keyof typeof channelNames, keyof typeof channelLabels>;
export const channelFields = Object.keys(channelNames) as (keyof Channels)[];
type Qualification = {
  before_invitation: "watch" | "linked_task" | "existing_lead";
  value_rule: "none" | "private_minimum";
  reviewer: "account_owner" | "commercial" | "manager";
};
export type TeamFocus = {
  locations: string[];
  project_types: string[];
  contractor_ids: string[];
  research_companies?: string[];
  packages: { trade: string; roles: string[] }[];
  time_zone: string;
  crm: Practice;
  mail: Practice;
  channels?: Channels;
  qualification?: Qualification;
};
export type Fit = NonNullable<ReturnType<typeof focusFor>>;

export const qualificationFields = {
  before_invitation: {
    label: "Before invitation",
    options: { watch: "Watch only", linked_task: "Check linked task", existing_lead: "Check existing CRM lead" },
  },
  value_rule: {
    label: "Value rule",
    options: { none: "No minimum check", private_minimum: "Check private minimum" },
  },
  reviewer: {
    label: "Reviewer",
    options: { account_owner: "Account owner", commercial: "Commercial team", manager: "Manager" },
  },
} satisfies { [K in keyof Qualification]: { label: string; options: Record<Qualification[K], string> } };
export const qualificationKeys = Object.keys(qualificationFields) as (keyof Qualification)[];

const practice = { external: "External", not_configured: "Not configured", unknown: "Unknown" };
const fields: Record<string, string> = {
  location: "location",
  project_type: "project type",
  main_contractor_id: "contractor ID",
  trade: "trade",
};
const describe = (keys: string[]) => keys.map(key => fields[key] ?? key).join(", ");

export function ChannelReview({ channels }: { channels: Channels }) {
  return (
    <section aria-label="Contact rules" className="space-y-2 text-xs">
      <b>Contact rules</b>
      <dl className="grid gap-2 sm:grid-cols-3">
        {channelFields.map(key => {
          const value = channels[key];
          return <div key={key} className="min-w-0">
            <dt className="muted">{channelNames[key]}</dt>
            <dd className={value==="disabled" ? "bad font-semibold" : value==="unknown" ? "amber" : "font-semibold"}>
              {channelLabels[value]}
            </dd>
          </div>;
        })}
      </dl>
      <p className="muted">Check ownership, replies and contact holds first. Team review gives no permission to contact anyone.</p>
    </section>
  );
}

export function TeamFocusPanel({ focus }: { focus: TeamFocus }) {
  const { qualification } = focus;
  return (
    <details className="border rounded-lg mb-3 text-xs">
      <summary className="cursor-pointer px-3 py-2">
        <b>Team focus</b>
        <span className="text-muted-foreground ml-2 break-words">Team time zone · {focus.time_zone}</span>
      </summary>
      <div className="grid gap-3 md:grid-cols-3 border-t p-3 break-words">
        <div className="space-y-1 min-w-0">
          <p><b>Locations</b> · {focus.locations.join(", ") || "Any"}</p>
          <p><b>Project types</b> · {focus.project_types.join(", ") || "Any"}</p>
          <p><b>CCS contractor IDs</b> · {focus.contractor_ids.join(", ") || "Any"}</p>
          {focus.research_companies && <p><b>Companies to research</b> · {focus.research_companies.join(" · ")}</p>}
        </div>
        <div className="space-y-1 min-w-0">
          <b>Target titles by trade</b>
          {focus.packages.length ? focus.packages.map(({ trade, roles }) => (
            <p key={trade}>{trade} · {roles.join(", ") || "Any title"}</p>
          )) : <p>Any trade</p>}
          <p className="muted">Verify who buys each package, even if the listed title matches.</p>
        </div>
        <div className="space-y-1 min-w-0">
          <b>Team practice</b>
          <p>CRM · {practice[focus.crm]} &nbsp; Mail · {practice[focus.mail]}</p>
          <p className="muted">Access and account activity are unverified here.</p>
          <p>Deadlines and date filters use the UK calendar.</p>
        </div>
        {focus.channels && <div className="md:col-span-3 border-t pt-3"><ChannelReview channels={focus.channels} /></div>}
        {qualification && (
          <div className="md:col-span-3 space-y-1 border-t pt-3">
            <b>Qualification checks</b>
            <div className="grid gap-1 md:grid-cols-3 md:gap-3">
              {qualificationKeys.map(key => {
                const options: Record<string, string> = qualificationFields[key].options;
                return <p key={key}>{qualificationFields[key].label} · {options[qualification[key]]}</p>;
              })}
            </div>
            <p className="muted">Internal checks only. Nothing is approved or changed. Commercial amounts stay private.</p>
          </div>
        )}
      </div>
    </details>
  );
}

export const fitLabels: Record<string, string> = { match: "In focus", check: "Check fit", outside: "Outside focus" };

export function FitEvidence({ result }: { result: Fit }) {
  const { fit, trade, roles, missing, different, site_role_match } = result;
  return (
    <span className="block text-xs mt-1">
      <b className={fit === "match" ? "blue" : fit === "check" ? "amber" : "text-muted-foreground"}>
        {fitLabels[fit]}
      </b>
      {trade && " · " + trade}
      {different.length > 0 && <span> · {describe(different)}</span>}
      {missing.length > 0 && <span className="block amber">Missing · {describe(missing)}</span>}
      {roles.length > 0 && (
        <span className="block">
          Target titles · {roles.join(", ")}
          <span className="block muted">
            {site_role_match == null ? "Site title unknown" : site_role_match ? "Site title matches" : "Site title differs"}
            {" · Verify buying authority"}
          </span>
        </span>
      )}
    </span>
  );
}
