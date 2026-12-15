import { useCallback, useEffect, useState } from "react";
import { Building2, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Read, Team } from "./projects";
import { AttioCheck } from "./attio-check";
import { TestInbox } from "./test-inbox";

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
type PairState =
  "ready" | "waiting" | "denied" | "returned" | "paired" | "busy";
type State = {
  admin: boolean;
  available: Provider[];
  compareTestContact?: boolean;
  gmailPairing?: PairState;
  attioPairing?: PairState;
  gmailRemainingMs?: number;
  attioRemainingMs?: number;
};

// Server durations avoid clock skew. Count from before the request so
// a slow response cannot extend the visible life of a grant.
function deadline(start: number, remaining: number, minutes: number) {
  if (
    !Number.isSafeInteger(remaining) ||
    remaining < 0 ||
    remaining > minutes * 60000
  )
    throw Error();
  return start + remaining;
}

function AccountPairing({
  provider,
  team,
  read,
  state,
  refresh,
}: {
  team: Team;
  read: Read;
  provider: Provider;
  state: PairState;
  refresh: () => void;
}) {
  const mail = provider === "gmail";
  const brand = mail ? "Google" : "Attio";
  const target = providers[provider].target;
  const [link, setLink] = useState("");
  const [linkDeadline, setLinkDeadline] = useState<number>();
  useEffect(() => {
    if (linkDeadline === undefined) return;
    const timer = window.setTimeout(
      refresh,
      Math.max(0, linkDeadline - performance.now()),
    );
    return () => window.clearTimeout(timer);
  }, [linkDeadline, refresh]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [lifetime] = useState(() => new AbortController());
  useEffect(() => () => lifetime.abort(), [lifetime]);
  async function act(action: "start" | "cancel" | "finish" | "disconnect") {
    setPending(true);
    setError("");
    try {
      const start = performance.now();
      const res = await read(
        team.id,
        "connections/" + provider + "/pair/" + action,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(55000)]),
      );
      if (!res.ok) throw Error();
      if (action === "start") {
        const result = await res.json();
        const url = new URL(result.url);
        if (
          url.origin + url.pathname !==
          (mail
            ? "https://accounts.google.com/o/oauth2/v2/auth"
            : "https://app.attio.com/authorize")
        )
          throw Error();
        const expires = deadline(start, result.remainingMs, 5);
        if (expires <= performance.now()) return refresh();
        setLinkDeadline(expires);
        setLink(url.href);
      } else refresh();
    } catch {
      setError(
        action === "finish"
          ? "Could not confirm this account. Check the account and permissions, then reload its status."
          : "Could not confirm the change. Reload the status before trying again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-3 border-t pt-3">
      {state === "busy" ? (
        <p>
          Another sign-in is using this test connection. Wait for it to
          disconnect or expire, then reload status.
        </p>
      ) : state === "paired" ? (
        <>
          <p className="muted">
            Only for this sign-in, up to 30 minutes. Disconnect removes access
            from this server. Revoke the grant separately in {brand}.
          </p>
          <Button
            disabled={pending}
            variant="outline"
            onClick={() => act("disconnect")}
          >
            Disconnect from SiteFinder
          </Button>
        </>
      ) : state === "returned" ? (
        <>
          <p>
            Confirm the {brand} {target} for {team.name}.
          </p>
          <Button disabled={pending} onClick={() => act("finish")}>
            {pending ? "Please wait…" : "Finish connection"}
          </Button>
        </>
      ) : link ? (
        <>
          <p>
            Use only the approved empty {target} for {team.name}. Return here
            within five minutes. If the page hasn’t updated, choose Reload
            status.
          </p>
          <a
            className="blue underline block"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
          >
            Continue to {brand} in a new tab
          </a>
        </>
      ) : state === "waiting" ? (
        <p>
          Waiting for {brand}. Return to the tab you opened or cancel to start
          again.
        </p>
      ) : (
        <>
          {state === "denied" && <p>Consent was not granted.</p>}
          <p className="muted">
            {mail
              ? "Use an approved empty Google account. Requests identity and Gmail metadata access, not permission to send."
              : "Choose only the approved empty Attio workspace. Cancel if asked for write access."}
          </p>
          <Button disabled={pending} onClick={() => act("start")}>
            Connect {target}
          </Button>
        </>
      )}
      {(link ||
        state === "returned" ||
        state === "waiting" ||
        state === "denied") && (
        <Button
          disabled={pending}
          variant="ghost"
          onClick={() => act("cancel")}
        >
          Cancel
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      <Button disabled={pending} variant="outline" onClick={refresh}>
        Reload status
      </Button>
    </div>
  );
}

function Connection({
  provider,
  team,
  read,
  preview,
  compare,
  enabled,
  pairing,
  refresh,
}: {
  provider: Provider;
  team: Team;
  read: Read;
  enabled: boolean;
  preview?: boolean;
  compare?: boolean;
  pairing?: PairState;
  refresh: () => void;
}) {
  const { label, target, detail, Icon } = providers[provider];
  const [pending, check] = useState(false);
  const [message, show] = useState("");
  const [until, setUntil] = useState<number>();
  useEffect(() => {
    if (until === undefined) return;
    const timer = window.setTimeout(refresh, Math.max(0, until - performance.now()));
    return () => window.clearTimeout(timer);
  }, [until, refresh]);
  function checkDeadline(start: number, remaining: number) {
    if (pairing !== "paired") return;
    const end = deadline(start, remaining, 30);
    setUntil((prior) => Math.min(prior ?? end, end));
    if (end <= performance.now()) throw Error();
  }
  const [request] = useState(() => new AbortController());
  useEffect(() => () => request.abort(), [request]);
  async function verify() {
    check(true);
    show("");
    try {
      const start = performance.now();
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
      checkDeadline(start, data.remainingMs);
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
          {enabled
            ? "Configured"
            : pairing === "busy"
              ? "In use"
              : "Not configured"}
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
      ) : pairing ? null : (
        <p className="muted text-sm mt-auto">
          An administrator needs to pair a separate {target} for {team.name}.
        </p>
      )}
      {pairing && (
        <AccountPairing
          provider={provider}
          team={team}
          read={read}
          state={pairing}
          refresh={refresh}
        />
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {provider === "attio" && (preview || (enabled && compare)) && (
        <AttioCheck preview={preview} team={team.id} read={read} checkDeadline={checkDeadline} />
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
  rehearsal,
}: {
  team: Team;
  read: Read;
  preview?: boolean;
  rehearsal: boolean;
}) {
  const [state, set] = useState<State | null>();
  const [attempt, retry] = useState(0);
  const refresh = useCallback(() => {
    set(undefined);
    retry((n) => n + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const start = performance.now();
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
        if (controller.signal.aborted) return;
        const expiries: number[] = [];
        for (const provider of ["attio", "gmail"]) {
          const pairing = result[provider + "Pairing"];
          if (["waiting", "returned", "denied", "paired"].includes(pairing))
            expiries.push(
              deadline(
                start,
                result[provider + "RemainingMs"],
                pairing === "paired" ? 30 : 5,
              ),
            );
        }
        if (expiries.length) {
          const delay = Math.min(...expiries) - performance.now();
          timer = window.setTimeout(refresh, Math.max(250, delay));
          if (delay <= 0) return;
        }
        set(result);
      } catch {
        if (!controller.signal.aborted) set(null);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [team.id, read, attempt, refresh]);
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
          {preview ? "Fictional preview. No accounts connected. " : ""}
          CRM updates and email delivery are off here.
        </p>
        {state === undefined ? (
          <p role="status">Loading connections…</p>
        ) : !state ? (
          <p role="alert">
            Connections unavailable.{" "}
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </p>
        ) : !state.admin ? (
          <p>Only workspace administrators can verify test accounts.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(["attio", "gmail"] as const).map((provider) => (
              <Connection
                key={team.id + ":" + provider + ":" + attempt}
                provider={provider}
                preview={preview}
                compare={state.compareTestContact === true}
                team={team}
                read={read}
                enabled={!preview && state.available.includes(provider)}
                pairing={
                  preview
                    ? undefined
                    : provider === "gmail"
                      ? state.gmailPairing
                      : state.attioPairing
                }
                refresh={refresh}
              />
            ))}
          </div>
        )}
        {preview && state?.admin && team.campaignExample}
        {state?.admin && rehearsal && <TestInbox key={team.id} team={team} />}
        {state && team.syntheticFile && (
          <WorkspaceFile key={team.id} team={team} read={read} />
        )}
      </div>
    </>
  );
}
