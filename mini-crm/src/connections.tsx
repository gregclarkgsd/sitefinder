import { useEffect, useState } from "react";
import { Building2, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Read, Team } from "./projects";

const providers = {
  attio: {
    label: "Attio",
    Icon: Building2,
    target: "test workspace",
    detail:
      "Checks the workspace, access token and read permissions. No companies or people are imported.",
  },
  gmail: {
    label: "Gmail",
    Icon: Mail,
    target: "test mailbox",
    detail:
      "Checks the Google account and mailbox address. No messages are opened or sent.",
  },
};
type Provider = keyof typeof providers;
type State = { admin: boolean; available: Provider[] };

function Connection({
  provider,
  team,
  read,
  enabled,
}: {
  provider: Provider;
  team: Team;
  read: Read;
  enabled: boolean;
}) {
  const { label, target, detail, Icon } = providers[provider];
  const [pending, check] = useState(false);
  const [message, show] = useState("");
  const [request] = useState(() => new AbortController());
  useEffect(() => () => request.abort(), [request]);
  async function verify() {
    check(true);
    show("");
    try {
      const result = await read(
        team.id,
        "connections/" + provider + "/verify",
        AbortSignal.any([request.signal, AbortSignal.timeout(28000)]),
      );
      if (!result.ok) throw Error();
      const data = await result.json();
      if (
        data.verified !== true ||
        data.provider !== provider ||
        !Number.isFinite(Date.parse(data.at))
      )
        throw Error();
      show(
        "Identity matched at " +
          new Date(data.at).toLocaleTimeString("en-GB") +
          ". This is a one-off result.",
      );
    } catch {
      show(
        "Could not verify. Ask the administrator to check the test account and permissions.",
      );
    } finally {
      check(false);
    }
  }
  return (
    <article className="rounded-xl border p-5 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Icon size={18} className="blue" />
        <h2 className="font-semibold">{label}</h2>
        <span className="ml-auto text-xs muted">
          {enabled ? "Configured" : "Not configured"}
        </span>
      </div>
      <p>{detail}</p>
      {enabled ? (
        <Button
          variant="outline"
          className="self-start mt-auto"
          disabled={pending}
          onClick={verify}
        >
          {pending ? "Verifying…" : "Verify " + target}
        </Button>
      ) : (
        <p className="muted text-sm mt-auto">
          An administrator needs to pair a separate {target} for {team.name}.
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </article>
  );
}

function WorkspaceFile({ team, read }: { team: Team; read: Read }) {
  const [open, toggle] = useState(false);
  const [text, show] = useState<string | null>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await read(
          team.id,
          "file",
          AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]),
        );
        if (!response.ok) throw Error();
        const file = await response.json();
        if (typeof file.text !== "string" || file.text.length > 1024)
          throw Error();
        if (!controller.signal.aborted) show(file.text);
      } catch {
        if (!controller.signal.aborted) show(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [open, team.id, read]);
  return (
    <article className="rounded-xl border p-5 space-y-3">
      <h2 className="font-semibold">Private workspace file</h2>
      <Button
        variant="outline"
        aria-expanded={open}
        onClick={() => {
          show(undefined);
          toggle(!open);
        }}
      >
        {open ? "Close file" : "Open test file"}
      </Button>
      {open && (
        <p role="status">
          {text === undefined ? "Opening…" : (text ?? "File unavailable.")}
        </p>
      )}
    </article>
  );
}

export function Connections({
  team,
  read,
  preview,
}: {
  team: Team;
  read: Read;
  preview?: boolean;
}) {
  const [state, set] = useState<State | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    async function load() {
      try {
        const res = await read(
          team.id,
          "connections",
          AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        );
        if (!res.ok) throw Error();
        const result = await res.json();
        if (
          !Array.isArray(result.available) ||
          typeof result.admin !== "boolean"
        )
          throw Error();
        if (!controller.signal.aborted) set(result);
      } catch {
        if (!controller.signal.aborted) set(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [team.id, read, attempt]);
  return (
    <>
      <div className="toolbar">
        <h1>
          <ShieldCheck size={16} />
          {team.name} · Sandbox
        </h1>
      </div>
      <div className="max-w-4xl space-y-4 py-5">
        <p className="muted">
          {preview ? "Fictional preview. No accounts connected. " : ""}Identity
          checks only. CRM updates and email delivery are off here.
        </p>
        {state === undefined ? (
          <p role="status">Loading connections…</p>
        ) : !state ? (
          <p role="alert">
            Connections unavailable.{" "}
            <Button variant="outline" onClick={() => retry((n) => n + 1)}>
              Try again
            </Button>
          </p>
        ) : !state.admin ? (
          <p>Only workspace administrators can verify test accounts.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(["attio", "gmail"] as const).map((provider) => (
              <Connection
                key={provider}
                provider={provider}
                team={team}
                read={read}
                enabled={!preview && state.available.includes(provider)}
              />
            ))}
          </div>
        )}
        {state && team.syntheticFile && (
          <WorkspaceFile team={team} read={read} />
        )}
      </div>
    </>
  );
}
