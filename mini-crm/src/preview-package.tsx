import { displayDate, type Team } from "./projects";

// Only imported by preview.tsx. Separate evidence for the main contract,
// our package and the buying team; no inference from the site programme.
type Fact = readonly [value: string, source: string];
type Brief = ({
  stage: "Tender";
  invitation: string;
} | {
  stage: "Live";
  award: Fact;
}) & {
  price: Fact;
  start?: Fact;
  buyer?: Fact;
  next: string;
};

const examples: Record<string, Record<string, Brief>> = {
  alder: {
    "52": {
      stage: "Live",
      award: ["Westmere Build", "Client award notice · 10 Dec 2026"],
      price: ["Sent to Phoenix Projects", "Returned quote · 18 Nov 2026"],
      next: "Check the award with the client before chasing Phoenix. Confirm who buys the decorating package and whether it is still open.",
    },
    "46": {
      stage: "Tender",
      invitation: "Tender invitation · 4 Dec 2026",
      price: ["Pricing for Phoenix Projects", "Estimating log · 9 Dec 2026"],
      next: "Confirm the return deadline with estimating. Track who wins the main contract before planning a sales call.",
    },
  },
  birch: {
    "46": {
      stage: "Live",
      award: ["Dales Build", "Client award notice · 1 Dec 2026"],
      price: ["Sent to Dales Build", "Returned quote · 8 Dec 2026"],
      start: ["Q1 2027", "Roofing programme · 9 Dec 2026"],
      buyer: ["Alex Bell · Project QS", "Dales buying team · 9 Dec 2026"],
      next: "Check the buying deadline and contact history with the team. The roofing package is still undecided.",
    },
  },
};

export function previewPackage(team: string, trade: string): NonNullable<Team["previewPackage"]> {
  return (project) => {
    const brief = examples[team]?.[project.Id];
    if (!brief || !project.Contact?.quoteReview) return;
    const award = brief.stage === "Live" ? brief.award[0] : undefined;
    // Name differences flag a manual check only. Do not relink a company.
    const checkContractor = Boolean(award && award !== project.MainContractor);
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
        {checkContractor && (
          <p className="amber">Check contractor · The award notice and CCS listing differ.</p>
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
    return { stage: brief.stage, award, checkContractor, start: brief.start?.[0], panel };
  };
}
