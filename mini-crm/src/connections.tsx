import { useCallback, useEffect, useState } from "react";
import { Building2, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Read, Team } from "./projects";
import { AttioCheck } from "./attio-check";
import { TestInbox } from "./test-inbox";
import { sourceCoverage } from "../../src/morning.js";
import { connectionLabel, validConnectionState, verificationDeadline } from "../../src/sourceAccess.js";
import type { MorningProfile, TeamFocus } from "./morning-brief";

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
  attioConfiguredMs?: number;
  gmailConfiguredMs?: number;
};
const timerDelay = (end:number) => Math.max(0,Math.min(2147483647,end-performance.now()));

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
  onDenied,
  onDisconnect,
}: {
  team: Team;
  read: Read;
  provider: Provider;
  state: PairState;
  refresh: () => void;
  onDenied: () => void;
  onDisconnect: () => void;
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
    if (action==="disconnect") onDisconnect();
    setPending(true);
    setError("");
    try {
      const start = performance.now();
      const res = await read(
        team.id,
        "connections/" + provider + "/pair/" + action,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(55000)]),
      );
      if (lifetime.signal.aborted) return;
      if (res.status===403) return onDenied();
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
  expired,
  onDenied,
  pairing,
  refresh,
}: {
  provider: Provider;
  team: Team;
  read: Read;
  enabled: boolean;
  expired: boolean;
  onDenied: () => void;
  preview?: boolean;
  compare?: boolean;
  pairing?: PairState;
  refresh: () => void;
}) {
  const { label, target, detail, Icon } = providers[provider];
  const [pending, check] = useState(false);
  const [comparison, resetComparison] = useState(0);
  const [disconnecting, disconnect] = useState(false);
  const [message, show] = useState("");
  const [until, setUntil] = useState<number>();
  useEffect(() => {
    if (until === undefined) return;
    const timer = window.setTimeout(refresh, timerDelay(until));
    return () => window.clearTimeout(timer);
  }, [until, refresh]);
  function checkDeadline(start: number, remaining?: number, configured?: number) {
    const end = verificationDeadline(start, pairing==="paired", remaining, configured);
    if (end===undefined) return;
    setUntil((prior) => Math.min(prior ?? end, end));
    if (end <= performance.now()) throw Error();
  }
  const [request] = useState(() => new AbortController());
  useEffect(() => () => request.abort(), [request]);
  async function verify() {
    check(true);
    show("");
    resetComparison(n=>n+1);
    try {
      const start = performance.now();
      const result = await read(
        team.id,
        "connections/" + provider + "/verify",
        AbortSignal.any([request.signal, AbortSignal.timeout(28000)]),
      );
      if (request.signal.aborted) return;
      if (!result.ok) {
        if (result.status===403) return onDenied();
        if (result.status===409) return show("Test connection unavailable. Reload its status.");
        throw Error();
      }
      const data = await result.json();
      if (
        data.workspace !== team.id || data.role !== "admin" || data.provider !== provider
      )
        throw Error();
      if (data.configuredMs!==undefined || data.verified===true)
        checkDeadline(start, data.remainingMs, data.configuredMs);
      if (data.verified===false) return show("Identity unverified. Check the test account and permissions.");
      if (data.verified!==true || typeof data.at!=="string" || !Number.isFinite(Date.parse(data.at))) throw Error();
      show(
        "Identity matched at " +
          new Date(data.at).toLocaleTimeString("en-GB") +
          ". This one-off check does not verify live records.",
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
          {disconnecting ? "Status unconfirmed" : connectionLabel(enabled,pairing,expired)}
        </span>
      </div>
      <p>{detail}</p>
      {disconnecting ? null : enabled ? (
        <Button
          variant="outline"
          className="self-start mt-auto"
          disabled={pending}
          onClick={verify}
        >
          {pending ? "Verifying…" : "Verify " + target}
        </Button>
      ) : expired ? (
        <p className="muted text-sm">The configured test grant has ended. Check the account with its administrator.</p>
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
          onDenied={onDenied}
          onDisconnect={()=>{
            request.abort();
            disconnect(true);
          }}
        />
      )}
      {!disconnecting && message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {!pending && !disconnecting && provider === "attio" && (preview || (enabled && compare)) && (
        <AttioCheck key={comparison} preview={preview} team={team.id} read={read}
          onStart={()=>show("")} onDenied={onDenied} checkDeadline={checkDeadline} />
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
  role,
  focus,
  morning,
  read,
  preview,
  rehearsal,
}: {
  team: Team;
  role: string;
  focus?: TeamFocus;
  morning?: MorningProfile;
  read: Read;
  preview?: boolean;
  rehearsal: boolean;
}) {
  const [state, set] = useState<State | null>();
  const [denied,deny] = useState(false);
  const sources=sourceCoverage(focus,morning);
  const [attempt, retry] = useState(0);
  const onDenied = useCallback(() => {
    deny(true);
    set(null);
  }, []);
  const refresh = useCallback(() => {
    set(undefined);
    deny(false);
    retry((n) => n + 1);
  }, []);
  useEffect(() => {
    if (denied) return;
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
        if (res.status===403 && !controller.signal.aborted) {
          return onDenied();
        }
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!validConnectionState(result,team.id,role)) throw Error();
        if (controller.signal.aborted) return;
        const expiries: number[] = [];
        for (const provider of ["attio", "gmail"]) {
          const pairing = result[provider + "Pairing"];
          const configured = result[provider + "ConfiguredMs"];
          if (configured>0) expiries.push(start+configured);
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
          if (delay <= 0) throw Error();
          timer = window.setTimeout(refresh, timerDelay(Math.min(...expiries)));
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
  }, [team.id, role, read, attempt, refresh, onDenied, denied]);
  return (
    <>
      <div className="toolbar">
        <h1>
          <ShieldCheck size={16} />
          {team.name} · Connections
        </h1>
      </div>
      <div className="max-w-4xl space-y-4 py-5">
        <section aria-label="Team systems" className="rounded-xl border p-4 space-y-3 text-sm">
          <h2 className="font-semibold">Team systems</h2>
          <dl className="grid gap-3 sm:grid-cols-3">
            {(["crm","mail","tasks"] as const).map(key=>(
              <div key={key}>
                <dt className="text-xs muted">{{crm:"CRM",mail:"Personal mail",tasks:"Task list"}[key]}</dt>
                <dd className="font-medium">{sources[key].practice==="external" ? "External system" :
                  sources[key].practice==="not_configured" ? "No system configured" : "Check with the team"}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">Live records haven’t been checked here. Confirm the owner and latest contact in
            {sources.crm.practice==="external" ? " your CRM" : " your team records"} before following up.</p>
        </section>
        <h2 className="font-semibold">Test accounts</h2>
        <p className="muted">
          {preview ? "Fictional preview. No accounts connected. " : ""}
          CRM updates and email delivery are off here.
        </p>
        {state === undefined ? (
          <p role="status">Loading connections…</p>
        ) : !state ? (
          <p role="alert">
            {denied ? "Access denied. Check your workspace role." : "Connections unavailable."}{" "}
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </p>
        ) : !state.admin ? (
          <p>Only workspace administrators can verify test accounts.</p>
        ) : (
          <>
          <Button variant="outline" size="sm" onClick={refresh}>Refresh test accounts</Button>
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
                onDenied={onDenied}
                expired={(provider==="gmail" ? state.gmailConfiguredMs : state.attioConfiguredMs)===0}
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
          </>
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
