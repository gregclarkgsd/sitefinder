import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from "react";
import { createRoot } from "react-dom/client";
import {
  createClient,
  type SupabaseClient,
  type Session,
} from "@supabase/supabase-js";
import { HardHat } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Register, type Team, type Subscribe } from "./register";
import "sitefinder-theme.css";
let syntheticFile = false;
let stagingLabel = "";
let pinnedRevision = "";
let temporaryConnections = false;

function SignIn({
  db,
  notice,
  begin,
}: {
  db: SupabaseClient;
  notice: string;
  begin: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <form
        className="grid gap-4 w-full max-w-sm p-7 rounded-xl border"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fields = new FormData(form);
          const email = String(fields.get("email")).trim();
          if (
            stagingLabel &&
            !/^sf-(alpha|beta|viewer)-[a-f0-9]+@example\.test$/i.test(email)
          ) {
            setMessage("Use a synthetic contractor or viewer account here.");
            form.reset();
            return;
          }
          begin();
          setBusy(true);
          try {
            const { error } = await db.auth.signInWithPassword({
              email,
              password: String(fields.get("password")),
            });
            if (error)
              setMessage("Sign-in failed. Check your email and password.");
          } catch {
            setMessage("Sign-in unavailable. Try again.");
          } finally {
            form.reset();
            setBusy(false);
          }
        }}
      >
        <div className="flex gap-2 items-center font-semibold text-lg">
          <HardHat className="blue" />
          SiteFinder
        </div>
        {stagingLabel ? (
          <div className="rounded-md bg-muted p-3 text-sm">
            <b>{stagingLabel}</b>
            <p>
              Test accounts only. Never enter a live password. Email delivery is
              off.
            </p>
          </div>
        ) : (
          <p className="muted">Sign in with your contractor account.</p>
        )}
        <label>
          Email
          <Input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <Button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
        {(message || notice) && <p role="alert">{message || notice}</p>}
      </form>
    </main>
  );
}

// UI continuity only. The server still authorises each request. Never carry
// selection or drafts into another login, including one for the same user.
function sessionIdentity(session: Session) {
  try {
    const payload = session.access_token.split(".")[1];
    const { sub, session_id } = JSON.parse(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
    );
    if (
      sub === session.user.id &&
      typeof session_id === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(session_id)
    )
      return sub + ":" + session_id;
  } catch {
    /* Unknown session: start with a blank picker. */
  }
  return crypto.randomUUID();
}

function App({ db }: { db: SupabaseClient }) {
  const signedOut = useRef(true);
  const sessionToken = useRef("");
  const [login, setLogin] = useState<{
    session: Session;
    key: string;
    renewal: number;
  } | null>(null);
  const session = login?.session;
  const [notice, setNotice] = useState("");
  const [closing, setClosing] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const end = useCallback(
    async (message: string, reason?: "logout" | "release") => {
      if (signedOut.current) return;
      signedOut.current = true;
      if (reason === "release") setReloadRequired(true);
      const token = sessionToken.current;
      sessionToken.current = "";
      setLogin(null);
      setNotice(message);
      setClosing(true);
      const release =
        temporaryConnections && token
          ? fetch("/api/workspace/connections/release", {
              method: "POST",
              headers: { Authorization: "Bearer " + token },
              keepalive: true,
              redirect: "error",
              cache: "no-store",
              signal: AbortSignal.timeout(3000),
            })
              .then((response) => response.status === 204)
              .catch(() => false)
          : null;
      try {
        // Do not delay Auth sign-out behind a network call during navigation.
        if (reason === "logout" && release && !(await release))
          setNotice(
            message +
              " Temporary connection cleanup was not confirmed. Revoke any grants at the provider.",
          );
        const { error } = await db.auth.signOut({ scope: "local" });
        if (error) throw error;
      } catch {
        setNotice(
          "This tab has closed the register. Server sign-out could not be confirmed.",
        );
      } finally {
        setClosing(false);
      }
    },
    [db],
  );
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT") {
        signedOut.current = true;
        sessionToken.current = "";
        setLogin(null);
      } else if (
        !signedOut.current &&
        next?.expires_at &&
        next.expires_at * 1000 > Date.now()
      ) {
        sessionToken.current = next.access_token;
        const key = sessionIdentity(next);
        setLogin((previous) =>
          previous?.session.access_token === next.access_token
            ? previous
            : { session: next, key, renewal: (previous?.renewal ?? 0) + 1 },
        );
      }
    });
    const hide = () => void end("Session closed. Sign in again.");
    window.addEventListener("pagehide", hide);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide", hide);
    };
  }, [db, end]);
  useEffect(() => {
    if (!session) return;
    const until = (session.expires_at ?? 0) * 1000;
    const expire = () => {
      if (sessionToken.current === session.access_token && Date.now() >= until)
        void end("Session expired. Sign in again.");
    };
    const timer = setTimeout(expire, Math.max(0, until - Date.now()) + 10);
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [session, end]);
  if (closing) return <p role="status">Signing out…</p>;
  if (reloadRequired)
    return (
      <main className="mx-auto max-w-md space-y-4 p-8">
        <p role="alert">SiteFinder changed version. Reload and sign in again.</p>
        {notice && <p>{notice}</p>}
        <Button onClick={() => window.location.reload()}>Reload SiteFinder</Button>
      </main>
    );
  return login ? (
    <Workspace
      key={login.key}
      session={login.session}
      renewal={login.renewal}
      db={db}
      end={end}
    />
  ) : (
    <SignIn
      db={db}
      notice={notice}
      begin={() => {
        signedOut.current = false;
        setNotice("");
      }}
    />
  );
}

function Workspace({
  db,
  session,
  renewal,
  end,
}: {
  db: SupabaseClient;
  session: Session;
  renewal: number;
  end: (s: string, reason?: "logout" | "release") => Promise<void>;
}) {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [selected, select] = useState("");
  const [deniedTeam, setDeniedTeam] = useState("");
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  const token = session.access_token;
  const bearer = useRef(token);
  useLayoutEffect(() => {
    bearer.current = token;
    return () => {
      bearer.current = "";
    };
  }, [token]);
  // Only an idempotent read can be repeated after a credential change.
  // In particular, never resend a review, pairing action or note save.
  const workspaceRequest = useCallback(
    async (
      team: string,
      route: string,
      signal: AbortSignal,
      method = "GET",
      body?: string,
    ) => {
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted();
        const current = bearer.current;
        if (!current) throw Error("Session closed");
        const response = await fetch("/api/" + route, {
          method,
          signal,
          body,
          cache: "no-store",
          redirect: "error",
          headers: {
            ...(body ? { "Content-Type": "application/json" } : {}),
            Authorization: "Bearer " + current,
            "X-SiteFinder-Workspace": team,
            ...(pinnedRevision ? { "X-SiteFinder-Revision": pinnedRevision } : {}),
          },
        });
        signal.throwIfAborted();
        if (!bearer.current) throw Error("Session closed");
        // Older servers may return valid records without the version header
        // after rollback. Never consume them. Proxy outages still need retries.
        const served = response.headers.get("X-SiteFinder-Revision");
        if (pinnedRevision && served !== pinnedRevision && (response.ok || served !== null)) {
          bearer.current = "";
          void end("", "release");
          throw Error("Staging revision changed");
        }
        if (current !== bearer.current) {
          if (method !== "GET") return response;
          if (attempt === 0) continue;
          throw Error("Session changed");
        }
        if (response.status === 401) void end("Session ended. Sign in again.");
        else if (response.status === 403) {
          select("");
          setDeniedTeam(team);
          setTeams(null);
          retry((n) => n + 1);
        }
        return response;
      }
    },
    [end],
  );
  // Hints only: neither project nor membership data is trusted over a socket.
  // Re-read under the active user after each delivery or restored subscription.
  const subscribe = useCallback<Subscribe>(
    (team, invalidate, connection) => {
      let closed = false,
        joined = false,
        ready = false,
        synced = false;
      function connected() {
        if (closed || !joined || !ready || synced) return;
        synced = true;
        connection("connected");
        invalidate();
      }
      const channel = db
        .channel("workspace-refresh-" + crypto.randomUUID())
        .on("system", {}, (message) => {
          if (closed || message.extension !== "postgres_changes") return;
          ready = message.status === "ok";
          if (!ready) {
            synced = false;
            connection("interrupted");
          }
          connected();
        })
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "workspace_refresh",
            filter: "tenant_id=eq." + team,
          },
          (event) => {
            if (!closed && event.new.tenant_id === team) invalidate();
          },
        )
        .subscribe((status) => {
          if (closed) return;
          joined = status === "SUBSCRIBED";
          if (!joined) {
            ready = synced = false;
            connection("interrupted");
          }
          connected();
        });
      return () => {
        closed = true;
        void db.removeChannel(channel);
      };
    },
    [db],
  );
  // A selected register verifies its own membership. Never reuse that
  // selection's list of companies when returning to the picker.
  useLayoutEffect(() => {
    if (selected) return;
    let request: AbortController | undefined;
    let timer: number | undefined;
    let failures = 0;
    function cancel() {
      request?.abort();
      window.clearTimeout(timer);
    }
    function reset() {
      cancel();
      setTeams(null);
      setFailed(false);
      if (!document.hidden && navigator.onLine) refresh();
      else if (!navigator.onLine) setFailed(true);
    }
    function refresh() {
      cancel();
      const current = new AbortController();
      request = current;
      load(current)
        .then(() => {
          if (current.signal.aborted) return;
          failures = 0;
          timer = window.setTimeout(refresh, 30_000);
        })
        .catch(() => {
          if (current.signal.aborted) return;
          setTeams(null);
          setFailed(true);
          timer = window.setTimeout(
            refresh,
            Math.min(30_000, 2000 * 2 ** failures++),
          );
        });
    }
    async function load(request: AbortController) {
      const { data, error, status } = await db
        .from("tenants")
        .select("id,name")
        .order("name")
        .abortSignal(
          AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        );
      if (request.signal.aborted || token !== bearer.current) return;
      if (status === 401) {
        cancel();
        void end("Session ended. Sign in again.");
        return;
      }
      if (
        error ||
        !Array.isArray(data) ||
        data.some(
          (row) =>
            !row ||
            typeof row.id !== "string" ||
            !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(row.id) ||
            typeof row.name !== "string" ||
            !row.name.trim(),
        ) ||
        new Set(data.map((row) => row.id)).size !== data.length
      )
        throw Error("Workspace list unavailable");
      setFailed(false);
      setTeams((previous) =>
        previous &&
        previous.length === data.length &&
        previous.every(
          (team, i) => team.id === data[i].id && team.name === data[i].name,
        )
          ? previous
          : data.map(({ id, name }): Team => ({
              id,
              name,
              syntheticFile,
              stagingRevision: pinnedRevision || undefined,
              markReviewed: (capturedAt, signal) =>
                workspaceRequest(
                  id,
                  "workspace/register-review",
                  signal,
                  "POST",
                  JSON.stringify({ capturedAt }),
                ),
              async review(candidate, decision, signal) {
                if (
                  !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(candidate)
                )
                  throw Error();
                return workspaceRequest(
                  id,
                  "research/candidates/" + candidate + "/review",
                  signal,
                  "POST",
                  JSON.stringify({ decision }),
                );
              },
            })),
      );
    }
    reset();
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("offline", reset);
    window.addEventListener("online", reset);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("offline", reset);
      window.removeEventListener("online", reset);
    };
  }, [db, selected, token, revision, workspaceRequest, end]);
  const read = useCallback<import("./projects").Read>(
    async (team, path, signal, edit) => {
      if (
        (edit && ("entries" in edit ? path!=="my-views" : !path.startsWith("notes/"))) ||
        team !== selected ||
        !teams?.some((t) => t.id === team) ||
        !/^(?:access|file|research|my-views|connections(?:\/attio\/compare|\/(?:attio|gmail)\/verify|\/(?:gmail|attio)\/pair\/(?:start|cancel|finish|disconnect))?|notes\/(?:site)?\d+|projects(?:\/(?:site)?\d+)?)$/.test(
          path,
        )
      )
        throw Error("Invalid selection");
      const route = path.startsWith("projects") ? path : "workspace/" + path;
      const method = edit
        ? "PUT"
        : path.endsWith("/compare") ||
            path.endsWith("/verify") ||
            path.includes("/pair/")
          ? "POST"
          : "GET";
      return workspaceRequest(
        team,
        route,
        signal,
        method,
        edit ? JSON.stringify(edit) : undefined,
      );
    },
    [selected, teams, workspaceRequest],
  );
  const logout = () => void end("Signed out.", "logout");
  if (!teams?.length)
    return (
      <main className="p-8 space-y-4">
        <p role="status">
          {failed
            ? "Workspace access unavailable. Reconnecting automatically."
            : teams
              ? deniedTeam
                ? "Workspace access ended. Contact your administrator."
                : "No workspace assigned. Contact your administrator."
              : "Loading workspaces…"}
        </p>
        {(failed || teams) && (
          <Button onClick={() => retry((n) => n + 1)}>Retry</Button>
        )}
        <Button variant="outline" onClick={logout}>
          Sign out
        </Button>
      </main>
    );
  return (
    <Register
      teams={teams}
      renewal={renewal}
      read={read}
      logout={logout}
      subscribe={subscribe}
      stagingLabel={stagingLabel}
      accessNotice={
        deniedTeam
          ? teams.some((t) => t.id === deniedTeam)
            ? "That action was not permitted. Choose a workspace to continue."
            : "Your previous workspace is no longer available. Choose another workspace."
          : undefined
      }
      selection={{
        id: selected,
        change: (id) => {
          setDeniedTeam("");
          if (!id) setTeams(null);
          select(id);
        },
      }}
    />
  );
}

const root = createRoot(document.getElementById("root")!);
async function start() {
  const config = await fetch("/workspace/config", {
    cache: "no-store",
    redirect: "error",
  });
  if (!config.ok) throw Error();
  const {
    url,
    key,
    syntheticFile: allowFile,
    temporaryConnections: allowPairing,
    stagingRevision,
    stagingEntry,
    stagingProfiles,
    stagingCatchup,
  } = await config.json();
  // A version switch between the HTML and config requests can leave
  // an old script running with a new server. Stop before creating Auth.
  if (/^sitefinder-workspace-staging(?:-[a-z0-9-]+)?\.onrender\.com$/.test(location.hostname)) {
    if (
      location.protocol !== "https:" || location.port ||
      url !== "https://ezkqrrufvstfvbtrdjao.supabase.co" ||
      typeof stagingRevision !== "string" || !/^[0-9a-f]{40}$/.test(stagingRevision) ||
      typeof stagingEntry !== "string" || !/^\/workspace\/assets\/[\w.-]+\.js$/.test(stagingEntry) ||
      location.origin + stagingEntry !== import.meta.url ||
      allowPairing !== false || typeof allowFile !== "boolean" || typeof stagingCatchup !== "boolean" ||
      (stagingProfiles !== undefined && (stagingProfiles !== "synthetic-v1" || !allowFile || !stagingCatchup))
    ) throw Error("Check the staging release");
  }
  temporaryConnections =
    allowPairing === true && location.protocol === "https:";
  if (url === "https://ezkqrrufvstfvbtrdjao.supabase.co") {
    stagingLabel = "Staging · Synthetic data";
    if (
      typeof stagingRevision === "string" &&
      /^[0-9a-f]{40}$/.test(stagingRevision)
    ) {
      pinnedRevision = stagingRevision;
      stagingLabel = "Staging · Read-only · " + stagingRevision.slice(0, 7);
    }
    document.title = "SiteFinder · " + stagingLabel;
  }
  syntheticFile =
    allowFile === true &&
    (location.hostname === "127.0.0.1" ||
      (location.origin === "https://sitefinder-workspace-staging.onrender.com" &&
        stagingLabel.startsWith("Staging · Read-only · "))) &&
    url === "https://ezkqrrufvstfvbtrdjao.supabase.co";
  if (
    typeof url !== "string" || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
    typeof key !== "string" || !/^sb_publishable_[\w-]+$/.test(key)
  )
    throw Error();
  const db = createClient(url, key, {
    auth: {
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: true,
    },
    global: { fetch: (u, init) => fetch(u, { ...init, redirect: "error" }) },
  });
  root.render(<App db={db} />);
}
start().catch(() =>
  root.render(
    <p role="alert">Workspace unavailable. Check the connection and reload.</p>,
  ),
);
