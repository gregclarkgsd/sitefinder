import type { Team } from "./projects";
import { packageReview, type Brief } from "./package-review";

const examples: Record<string, Record<string, Brief>> = {
  alder: {
    "52": {
      stage: "Live",
      award: ["Westmere Build", "Client award notice · 10 Dec 2026"],
      price: ["Sent to Phoenix Projects", "Returned quote · 18 Nov 2026"],
      comparison: "different",
      next: "Check the award with the client before chasing Phoenix. Confirm who buys the decorating package and whether it is still open.",
    },
    "46": {
      stage: "Tender",
      invitation: "Tender invitation · 4 Dec 2026",
      price: ["Pricing for Phoenix Projects", "Estimating log · 9 Dec 2026"],
      comparison: "pricing",
      next: "Confirm the return deadline with estimating. Track who wins the main contract before planning a sales call.",
    },
  },
  birch: {
    "46": {
      stage: "Live",
      award: ["Dales Build", "Client award notice · 1 Dec 2026"],
      price: ["Sent to Dales Build", "Returned quote · 8 Dec 2026"],
      comparison: "same",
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
    return packageReview(project, trade, brief);
  };
}
