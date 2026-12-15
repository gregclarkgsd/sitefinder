import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { testDomain, testEmail } from "../../src/attioComparison.js";
import type { Read } from "./projects";

const matches = {
  none: "No exact match",
  exact: "One exact match",
  multiple: "Multiple matches",
};
const links = {
  unknown: "Not established",
  linked: "Linked to this company",
  unconfirmed: "No confirmed link",
  conflict: "Conflicting company link",
};
type Result = {
  company: keyof typeof matches;
  person: keyof typeof matches;
  employer: keyof typeof links;
};

export function AttioCheck({
  preview,
  read,
  team,
  onStart,
  onDenied,
  checkDeadline,
}: {
  preview?: boolean;
  read: Read;
  team: string;
  onStart: () => void;
  onDenied: () => void;
  checkDeadline: (start: number, remaining?: number, configured?: number) => void;
}) {
  const [status, set] = useState<"ready" | "checking" | "failed" | Result>(
    "ready",
  );
  const [lifetime] = useState(() => new AbortController());
  useEffect(() => () => lifetime.abort(), [lifetime]);
  async function check() {
    onStart();
    set("checking");
    try {
      const start = performance.now();
      const response = await read(
        team,
        "connections/attio/compare",
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(40000)]),
      );
      if (lifetime.signal.aborted) return;
      if (response.status===403) return onDenied();
      if (!response.ok) throw Error();
      const { verified, provider, comparison: c, remainingMs, configuredMs, workspace, role } = await response.json();
      if (lifetime.signal.aborted) return;
      if (workspace !== team || role !== "admin" || provider !== "attio") throw Error();
      if (configuredMs!==undefined || verified===true) checkDeadline(start, remainingMs, configuredMs);
      if (
        verified !== true ||
        !Object.hasOwn(matches, c.company) ||
        !Object.hasOwn(matches, c.person) ||
        !Object.hasOwn(links, c.employer)
      )
        throw Error();
      set(c);
    } catch {
      set("failed");
    }
  }
  return (
    <section className="space-y-3 border-t pt-3">
      <h3 className="font-medium">Check a test contact</h3>
      <p className="text-sm muted">
        {preview ? "Simulated only. " : "Read-only search. "}
        {testDomain} · {testEmail}
      </p>
      <Button
        variant="outline"
        disabled={status === "checking"}
        onClick={check}
      >
        {status === "checking" ? "Checking…" : "Compare company and person"}
      </Button>
      {status === "failed" && (
        <p role="alert">
          Comparison unavailable. Check access before trying again. No match
          decision was made.
        </p>
      )}
      {typeof status === "object" && (
        <div role="status" className="grid gap-2 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt>Domain</dt>
            <dd>{matches[status.company]}</dd>
            <dt>Work email</dt>
            <dd>{matches[status.person]}</dd>
            <dt>Employer</dt>
            <dd>{links[status.employer]}</dd>
          </dl>
          <p>
            {status.company === "multiple" ||
            status.person === "multiple" ||
            status.employer === "conflict"
              ? "Resolve the records manually before linking anything."
              : status.employer === "linked"
                ? "Already linked. Confirm who buys the package for this project."
                : "Check aliases and existing records before considering a new contact."}
          </p>
          <p className="muted">No records changed. No email sent.</p>
        </div>
      )}
    </section>
  );
}
