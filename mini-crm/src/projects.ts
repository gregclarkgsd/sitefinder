import { londonDay, siteDate, siteFinishQuarter, type quoteAwardLabels } from "../../src/projectInbox.js";

export type Decision = "approved" | "rejected" | "investigate";
export type Review = (
  candidate: string,
  decision: Decision,
  signal: AbortSignal,
) => Promise<Response>;
export type Team = {
  id: string;
  name: string;
  code?: string;
  stagingRevision?: string;
  previewPackage?: (project: Project) => PackagePreview | undefined;
  previewCorrespondence?: (project: Project) => React.ReactNode;
  campaignExample?: React.ReactNode;
  syntheticFile?: boolean;
  review?: Review;
  markReviewed?: (capturedAt: string, signal: AbortSignal) => Promise<Response>;
  sample?: {
    trade: string;
    projectId: string;
    personalMail?: (project: Detail, draft: Enquiry) => React.ReactNode;
    capture: (project: string, draft: Enquiry) => void;
    captured: (project: string) => Enquiry | undefined;
  };
};
export type Enquiry = { subject: string; body: string };
export type PackagePreview = {
  stage: "Tender" | "Live";
  comparison: keyof typeof quoteAwardLabels;
  award?: string;
  checkContractor: boolean;
  bidderCheck?: string;
  start?: string;
  panel: React.ReactNode;
};
export type RelatedActivity = { count: number; latest?: Project };
export const buyerActions = {
  recorded: {
    label: "Buyer recorded",
    action: "Check the package buyer and source in the project record before following up.",
    tone: "tone2",
  },
  recheck: {
    label: "Recheck buyer",
    action: "Verify the buyer against the original tender invitation or the recorded main award before following up.",
    tone: "tone1",
  },
  possible: {
    label: "Possible buyer",
    action: "Confirm who buys this package. A job title alone does not establish buying authority.",
    tone: "tone3",
  },
  other: {
    label: "Other site contact",
    action: "Ask the site contact who handles this package and when the tender list closes.",
    tone: "tone0",
  },
  missing: {
    label: "No name listed",
    action: "For a priority job, check existing relationships or ask head office for the project manager or QS.",
    tone: "tone1",
  },
} as const;
export type Read = (
  id: string,
  path: string,
  signal: AbortSignal,
  edit?: { previous: string | null; note: string } | {revision:string|null; entries:unknown[]},
) => Promise<Response>;
export type Project = {
  Package?: {
    trade: string;
    stage: "Tender" | "Live";
    stage_source: string;
    awarded_to: string | null;
    quote_status: "Pricing" | "Returned" | null;
    priced_for: string | null;
    quote_source: string | null;
    trade_start_quarter: string | null;
    programme_source: string | null;
    buyer: string | null;
    buyer_source: string | null;
    check_contractor: boolean;
  } | null;
  DiscoveredAfterBaseline?: boolean;
  Contact?: {
    group: "review" | "none" | "queued" | "contacted";
    label: string;
    contacted?: boolean;
    referenceConflict?: boolean;
    bounceReview?: boolean;
    assignment?: {status: "mine" | "other" | "verify"; trackingUpdatedAt?: string};
    queued?: boolean;
    quoteReview?: { at: string | null; source?: "package" };
    last?: { at: string; label: string };
    next?: { at: string; label: string };
    additionalAction?: { at: string; label: string };
    projectTasks?: "open" | "verify";
    projectTaskDay?: string;
  };
  Id: string;
  Name: string;
  SiteContact?: { name: string; role: string };
  MainContractorId?: string | number;
  ClientId?: string | number;
  MainContractor?: string;
  Client?: string;
  LaId?: string;
  PublicationDate?: string;
  ProjectType?: string;
  FirstSeenAt?: string;
  LastChangedAt?: string;
  LastContractorChangeAt?: string;
  LastChangeEvidence?: {at:string;kinds:string[]};
  SiteStartDate?: string;
  SiteEndDate?: string;
  SiteClosed?: boolean | null;
  SiteDetailsCheckedAt?: string | null;
  PreviousSiteCheckAt?: string;
};
export type Detail = Omit<Project, "Name" | "SiteContact"> & {
  Name?: string;
  SiteDetailsAvailable?: boolean;
  Summary?: string;
  ContractorText?: string;
  Address?: string;
  LocalAuthority?: string;
  SiteManagerFirstName?: string;
  SiteManagerLastName?: string;
  SiteManagerJobTitle?: string;
  SiteManagerPhone?: string;
  LastVisitDate?: string;
};
export const day = (date?: string) => londonDay(date) || undefined;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function displayDate(value?: string) {
  const d = day(value);
  return d ? dateFormat.format(Date.parse(d)) : "—";
}
export const title = (p: Project) => p.Name || "CCS " + p.Id;
export function finishLabel(p: Project) {
  const value = siteFinishQuarter(p);
  return value ? value.slice(5) + " " + value.slice(0, 4) : undefined;
}
export function programme(p: Project, today: string) {
  const start = siteDate(p.SiteStartDate),
    end = siteDate(p.SiteEndDate);
  if (p.SiteClosed) return "Closed";
  if ((p.SiteStartDate != null && !start) || (p.SiteEndDate != null && !end)) return "Check dates";
  if (end && start && end < start) return "Check dates";
  if (end && end < today) return "Past finish";
  if (start && start > today) return "Upcoming";
  return start && end ? "In programme" : "Dates missing";
}
export const distinct = (items: (string | undefined)[]) =>
  Array.from(new Set(items.filter((s): s is string => Boolean(s)))).sort(
    (a, b) => a.localeCompare(b, "en"),
  );
