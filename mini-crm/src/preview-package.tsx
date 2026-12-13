import type { Project } from "./projects";

// Only imported by preview.tsx. Separate evidence for the main contract,
// our package and the buying team; no inference from the site programme.
type Fact = readonly [value: string, source: string];
type Brief = {
  stage: "Tender" | "Live";
  contract: Fact;
  price: Fact;
  start?: Fact;
  buyer?: Fact;
  next: string;
};

const examples: Record<string, Record<string, Brief>> = {
  alder: {
    "52": {
      stage: "Live",
      contract: ["Westmere Build", "Client award notice · 10 Dec 2026"],
      price: ["Sent to Phoenix Projects", "Returned quote · 18 Nov 2026"],
      next: "Phoenix lost the main contract. Check whether Westmere has bought the decorating package and identify its project QS.",
    },
    "46": {
      stage: "Tender",
      contract: ["Not yet awarded", "Tender invitation · 4 Dec 2026"],
      price: ["Pricing for Phoenix Projects", "Estimating log · 9 Dec 2026"],
      next: "Confirm the return deadline with estimating. Track who wins the main contract before planning a sales call.",
    },
  },
  birch: {
    "46": {
      stage: "Live",
      contract: ["Dales Build", "Client award notice · 1 Dec 2026"],
      price: ["Sent to Dales Build", "Returned quote · 8 Dec 2026"],
      start: ["Q1 2027", "Roofing programme · 9 Dec 2026"],
      buyer: ["Alex Bell · Project QS", "Dales buying team · 9 Dec 2026"],
      next: "Check the buying deadline and contact history with the team. The roofing package is still undecided.",
    },
  },
};

export function previewPackage(team: string, trade: string) {
  return (project: Project) => {
    const brief = examples[team]?.[project.Id];
    if (!brief || !project.Contact?.quoteReview) return null;
    const facts: [string, Fact | undefined][] = [
      ["Main contract", brief.contract],
      ["Our quote", brief.price],
      ["Trade start", brief.start],
      ["Package buyer", brief.buyer],
    ];
    return (
      <section aria-label="Package review">
        <h3 className="flex items-center gap-2">
          <span className={"status " + (brief.stage === "Live" ? "tone2" : "tone1")}>
            {brief.stage}
          </span>
          {trade}
        </h3>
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
  };
}
