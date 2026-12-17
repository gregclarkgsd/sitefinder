import { displayDate, type Project, type PackagePreview } from "./projects";
import { quoteAward, tenderBidderCheck } from "../../src/projectInbox.js";

type Fact = readonly [value: string, source: string];
export type Brief = ({
  stage: "Tender";
  invitation: string;
} | {
  stage: "Live";
  award: Fact;
}) & {
  price?: Fact;
  comparison: PackagePreview["comparison"];
  start?: Fact;
  buyer?: Fact;
  next: string;
};

export function recordedPackage(project: Project, suggestion?: string) {
  const item = project.Package;
  if (!item) return;
  const comparison = quoteAward(item);
  const { awarded_to, stage_source, priced_for, quote_status, quote_source,
    trade_start_quarter: quarter, programme_source, buyer, buyer_source } = item;
  const stage = item.stage === "Live" && awarded_to
    ? { stage: "Live" as const, award: [awarded_to, stage_source] as Fact }
    : { stage: "Tender" as const, invitation: stage_source };
  return packageReview(project, item.trade, {
    ...stage,
    comparison,
    price: priced_for && quote_status && quote_source
      ? [(quote_status === "Returned" ? "Sent to " : "Pricing for ") + priced_for, quote_source]
      : undefined,
    start: quarter && programme_source
      ? [quarter.slice(5) + " " + quarter.slice(0, 4), programme_source] : undefined,
    buyer: buyer && buyer_source ? [buyer, buyer_source] : undefined,
    next: suggestion ?? (comparison === "different"
      ? "Check who buys the " + item.trade.toLowerCase() + " package at " + awarded_to +
        " and whether the price sent to " + priced_for + " still applies. The package outcome is unknown."
      : item.check_contractor
      ? "Verify the winning contractor and check whether your quote still applies. A main contract award does not decide your package."
      : item.stage === "Tender"
        ? "Track the main contract award. Check with estimating before planning a follow-up."
        : "Confirm the package decision and buying deadline. The trade start is not a callback date."),
  }, item.check_contractor);
}

export function packageReview(project: Project, trade: string, brief: Brief, conflict?: boolean): PackagePreview {
  const award = brief.stage === "Live" ? brief.award[0] : undefined;
  // Name differences flag a manual check only. Do not relink a company.
  const bidder = tenderBidderCheck(project);
  const checkContractor = !!bidder || (conflict ?? Boolean(award && award !== project.MainContractor));
  const facts: [string, Fact | undefined][] = [
    ["CCS listing", [project.MainContractor || "Unknown",
      project.SiteDetailsCheckedAt ? "Site checked · " + displayDate(project.SiteDetailsCheckedAt) : "Not verified"]],
    ["Main contract", brief.stage === "Live" ? brief.award : ["No award recorded", brief.invitation]],
    ["Our quote", brief.price],
    ["Trade start", brief.start],
    ["Package buyer", brief.buyer],
  ];
  const panel = (
    <section aria-label="Package review">
      <h3 className="flex items-center gap-2">
        <span className={"status " + (brief.stage === "Live" ? "tone2" : "tone1")}>
          {brief.stage}
        </span>
        {trade}
      </h3>
      {bidder ? (
        <p className="amber"><strong>{bidder.label}</strong> · {bidder.check}</p>
      ) : checkContractor && (
        <p className="amber">Check contractor · {brief.comparison === "different"
          ? "The main award names a different company from the returned quote. Verify both names before following up."
          : brief.comparison === "same"
            ? "The quote and award names match, but the CCS listing differs."
            : "The award differs from the listing or pricing record."}</p>
      )}
      <dl>
        {facts.map(([label, fact]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {fact?.[0] ?? "Unknown"}
              {fact && <small>{fact[1]}</small>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="rounded-md bg-muted p-3">{brief.next}</p>
    </section>
  );
  return { stage: brief.stage, award, comparison: brief.comparison, checkContractor,
    bidderCheck: bidder?.label, start: brief.start?.[0], panel };
}
