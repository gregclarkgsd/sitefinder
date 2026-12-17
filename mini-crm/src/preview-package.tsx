import type { Team } from "./projects";
import { recordedPackage } from "./package-review";

// The drawer and the agent compare the same structured package records.
// Only these example-specific questions are presentation text.
const suggestions: Record<string, Record<string, string>> = {
  alder: {
    "52": "Check the award with the client before chasing Phoenix. Confirm who buys the decorating package and whether it is still open.",
    "46": "Confirm the return deadline with estimating. Track who wins the main contract before planning a sales call.",
  },
  birch: {
    "46": "Check the buying deadline and contact history with the team. The roofing package is still undecided.",
  },
};

export function previewPackage(team: string): NonNullable<Team["previewPackage"]> {
  return project => project.Contact?.quoteReview
    ? recordedPackage(project, suggestions[team]?.[project.Id]) : undefined;
}
