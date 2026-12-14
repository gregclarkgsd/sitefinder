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
  previewPackage?: (project: Project) => PackagePreview | undefined;
  syntheticFile?: boolean;
  review?: Review;
  markReviewed?: (capturedAt: string, signal: AbortSignal) => Promise<Response>;
  sample?: {
    trade: string;
    projectId: string;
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
    action: "The award differs from the listing or quote recipient. Confirm who buys this package for the winning contractor.",
    tone: "tone1",
  },
  possible: {
    label: "Possible buyer",
    action: "Confirm this person buys your package on this project. A job title alone is not confirmation.",
    tone: "tone3",
  },
  other: {
    label: "Other site contact",
    action: "Check the contractor’s team for the project QS or commercial manager. The listed person may only manage the site.",
    tone: "tone0",
  },
  missing: {
    label: "No name listed",
    action: "Start with the main contractor. Look for a named surveyor or commercial manager assigned to this project.",
    tone: "tone1",
  },
} as const;
export type Read = (
  id: string,
  path: string,
  signal: AbortSignal,
  edit?: { previous: string | null; note: string },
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
    queued?: boolean;
    quoteReview?: { at: string | null; source?: "package" };
    last?: { at: string; label: string };
    next?: { at: string; label: string };
  };
  Id: string;
  Name: string;
  SiteContact?: { name: string; role: string };
  MainContractorId?: string | number;
  ClientId?: string | number;
  MainContractor?: string;
  Client?: string;
  LaId?: string;
  FirstSeenAt?: string;
  SiteStartDate?: string;
  SiteEndDate?: string;
  SiteClosed?: boolean | null;
  SiteDetailsCheckedAt?: string | null;
  PreviousSiteCheckAt?: string;
};
export type Detail = {
  Id: string;
  Package?: Project["Package"];
  MainContractor?: string;
  MainContractorId?: string | number;
  Contact?: Project["Contact"];
  SiteDetailsAvailable?: boolean;
  SiteDetailsCheckedAt?: string | null;
  PreviousSiteCheckAt?: string;
  SiteClosed?: boolean | null;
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
