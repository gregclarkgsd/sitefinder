import { useCallback, useEffect, useState, useRef } from "react";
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
import "./index.css";
let syntheticFile = false;
let stagingLabel = "";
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

function App({ db }: { db: SupabaseClient }) {
  const signedOut = useRef(true);
  const sessionToken = useRef("");
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState("");
  const [closing, setClosing] = useState(false);
  const end = useCallback(
    async (message: string, explicitLogout = false) => {
      if (signedOut.current) return;
      signedOut.current = true;
      const token = sessionToken.current;
      sessionToken.current = "";
      setSession(null);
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
        if (explicitLogout && release && !(await release))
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
        setSession(null);
      } else if (
        !signedOut.current &&
        next?.expires_at &&
        next.expires_at * 1000 > Date.now()
      ) {
        sessionToken.current = next.access_token;
        setSession(next);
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
      if (Date.now() >= until) void end("Session expired. Sign in again.");
    };
    const timer = setTimeout(expire, Math.max(0, until - Date.now()) + 10);
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [session, end]);
  if (closing) return <p role="status">Signing out…</p>;
  return session ? (
    <Workspace key={session.user.id} session={session} db={db} end={end} />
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
  end,
}: {
  db: SupabaseClient;
  session: Session;
  end: (s: string, explicitLogout?: boolean) => Promise<void>;
}) {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [deniedTeam, setDeniedTeam] = useState("");
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  const token = session.access_token;
  const handleAccess = useCallback(
    (team: string, response: Response, signal: AbortSignal) => {
      if (signal.aborted) return;
      if (response.status === 401) void end("Session ended. Sign in again.");
      else if (response.status === 403) {
        setDeniedTeam(team);
        setTeams(null);
        retry((n) => n + 1);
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
  useEffect(() => {
    const request = new AbortController();
    setTeams(null);
    setFailed(false);
    async function load() {
      const { data, error } = await db
        .from("tenants")
        .select("id,name")
        .order("name")
        .abortSignal(request.signal);
      if (request.signal.aborted) return;
      if (error || !data) setFailed(true);
      else
        setTeams(
          data.map(({ id, name }): Team => ({
            id,
            name,
            syntheticFile,
            async review(candidate, decision, signal) {
              if (
                !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(candidate)
              )
                throw Error();
              const response = await fetch(
                "/api/research/candidates/" + candidate + "/review",
                {
                  method: "POST",
                  headers: {
                    Authorization: "Bearer " + token,
                    "X-SiteFinder-Workspace": id,
                    "Content-Type": "application/json",
                  },
                  signal,
                  redirect: "error",
                  cache: "no-store",
                  body: JSON.stringify({ decision }),
                },
              );
              handleAccess(id, response, signal);
              return response;
            },
          })),
        );
    }
    load().catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [db, token, revision, handleAccess]);
  const read = useCallback<import("./projects").Read>(
    async (team, path, signal, edit) => {
      if (
        (edit && !path.startsWith("notes/")) ||
        !teams?.some((t) => t.id === team) ||
        !/^(?:access|file|research|connections(?:\/attio\/compare|\/(?:attio|gmail)\/verify|\/(?:gmail|attio)\/pair\/(?:start|cancel|finish|disconnect))?|notes\/(?:site)?\d+|projects(?:\/(?:site)?\d+)?)$/.test(
          path,
        )
      )
        throw Error("Invalid selection");
      const route = path.startsWith("projects") ? path : "workspace/" + path;
      const result = await fetch("/api/" + route, {
        method: edit
          ? "PUT"
          : path.endsWith("/compare") ||
              path.endsWith("/verify") ||
              path.includes("/pair/")
            ? "POST"
            : "GET",
        body: edit ? JSON.stringify(edit) : undefined,
        cache: "no-store",
        redirect: "error",
        signal,
        headers: {
          ...(edit ? { "Content-Type": "application/json" } : {}),
          Authorization: "Bearer " + token,
          "X-SiteFinder-Workspace": team,
        },
      });
      handleAccess(team, result, signal);
      return result;
    },
    [token, teams, handleAccess],
  );
  const logout = () => void end("Signed out.", true);
  if (!teams?.length)
    return (
      <main className="p-8 space-y-4">
        <p role="status">
          {failed
            ? "Workspace access unavailable."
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
      onSelect={() => setDeniedTeam("")}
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
  } = await config.json();
  temporaryConnections =
    allowPairing === true && location.protocol === "https:";
  if (url === "https://ezkqrrufvstfvbtrdjao.supabase.co") {
    stagingLabel = "Staging · Synthetic data";
    if (
      typeof stagingRevision === "string" &&
      /^[0-9a-f]{40}$/.test(stagingRevision)
    )
      stagingLabel = "Staging · Read-only · " + stagingRevision.slice(0, 7);
    document.title = "SiteFinder · " + stagingLabel;
  }
  syntheticFile =
    allowFile === true &&
    location.hostname === "127.0.0.1" &&
    url === "https://ezkqrrufvstfvbtrdjao.supabase.co";
  if (
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
    !/^sb_publishable_[\w-]+$/.test(key)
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
