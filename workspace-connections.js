// Server only. No legacy credentials, user-supplied account selection or dispatch.
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import {
  compareFixture,
  matchCompanies,
  testDomain,
  testEmail,
} from "./src/attioComparison.js";

const nonce = () => randomBytes(32).toString("base64url");
const digest = (value) =>
  createHash("sha256").update(value).digest("base64url");
const lifetime = 5 * 60_000;

// Consent, identity matching and comparison can each span several calls.
// Check session-backed membership between them, then recheck local ownership
// in case a disconnect happened while the database read was in flight.
function guardedProvider(send, authorised, ownsGrant) {
  return async (url, options) => {
    ensure(ownsGrant() && (await authorised()));
    ensure(ownsGrant() && !options.signal.aborted);
    return send(url, options);
  };
}

// Only after getUser. This is a cache partition, not authorisation.
// Using a grant also requires current admin membership; release can only
// discard the caller's own grants and does not contact either provider.
export function pairingSession(token, userId) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return;
    const { sub, session_id } = JSON.parse(
      Buffer.from(parts[1], "base64url").toString(),
    );
    if (sub === userId && z.guid().safeParse(session_id).success)
      return digest(userId + ":" + session_id);
  } catch {
    /* A missing session cannot use a temporary connection. */
  }
}

// Two fixed synthetic contractors, one short-lived enrolment each. A
// redirect only records the code; a fresh authorised request must finish it.
// Keep neither the incoming SiteFinder bearer nor a code in a browser store.
function temporaryPairing(accounts, busy, send, provider, reserved) {
  const mail = provider === "gmail";
  const field = mail ? "refreshToken" : "token";
  const path = mail ? "google" : "attio";
  const client = mail ? accounts.google : accounts.attioApp;
  const pending = new Map();
  const paired = new Map();
  const configuredExpiry = new Map();
  const eligible = new Set(
    teams.filter(
      (id) => accounts[id][provider] && !accounts[id][provider][field],
    ),
  );
  const active = (id, attempt) =>
    pending.get(id) === attempt && attempt.expires > Date.now();
  const owned = (id, token) => {
    const item = pending.get(id);
    return token && item && active(id, item) && item.actor === token
      ? item
      : undefined;
  };
  function clear(id, item) {
    if (item && pending.get(id) === item) {
      clearTimeout(item.timer);
      pending.delete(id);
    }
  }
  function disconnect(id, actor) {
    const grant = paired.get(id);
    if (!actor || grant?.actor !== actor) return false;
    clearTimeout(grant.timer);
    paired.delete(id);
    reserved.delete(accounts[id][provider][field]);
    delete accounts[id][provider][field];
    return true;
  }
  function current(id) {
    const grant = paired.get(id);
    if (grant && grant.expires <= Date.now()) {
      disconnect(id, grant.actor);
      return;
    }
    return grant;
  }
  return {
    shorten(id, actor, expires) {
      if (!eligible.has(id)) {
        configuredExpiry.set(id, Math.min(configuredExpiry.get(id) ?? Infinity, expires));
        return;
      }
      const grant = current(id);
      if (!grant || grant.actor !== actor || expires >= grant.expires) return;
      clearTimeout(grant.timer);
      grant.expires = expires;
      grant.timer = setTimeout(() => disconnect(id, actor), Math.max(0, expires - Date.now())).unref();
    },
    permits(id, actor) {
      if (!eligible.has(id)) return Date.now() < (configuredExpiry.get(id) ?? Infinity);
      return Boolean(actor && current(id)?.actor === actor);
    },
    configuredRemaining(id) {
      const expires = configuredExpiry.get(id);
      if (!eligible.has(id) && Number.isFinite(expires))
        return Math.max(0, expires - Date.now());
    },
    release(id, actor) {
      clear(id, owned(id, actor));
      disconnect(id, actor);
    },
    // Only the owning session sees the remaining lifetime. Never return a
    // provider credential, external account identifier or callback state.
    remainingMs(id, actor) {
      if (!actor || !eligible.has(id)) return;
      const item = current(id) ?? owned(id, actor);
      if (item?.actor === actor) return Math.max(0, item.expires - Date.now());
    },
    status(id, token) {
      if (!eligible.has(id) || !token) return;
      const grant = current(id);
      if (grant) return grant.actor === token ? "paired" : "busy";
      const item = owned(id, token);
      if (!item && pending.has(id) && active(id, pending.get(id)))
        return "busy";
      if (!item) return "ready";
      if (item.denied) return "denied";
      return item.code ? "returned" : "waiting";
    },
    start(id, token, origin) {
      if (
        !token ||
        !eligible.has(id) ||
        current(id) ||
        busy.has(id + ":" + provider)
      )
        return;
      const existing = pending.get(id);
      if (existing && active(id, existing) && !owned(id, token)) return;
      clear(id, existing);
      const cookie = nonce();
      const verifier = nonce();
      const state = nonce();
      const redirect = origin + "/workspace/" + path + "/callback";
      const item = {
        actor: token,
        binding: digest(cookie),
        state,
        verifier,
        redirect,
        expires: Date.now() + lifetime,
      };
      item.timer = setTimeout(() => clear(id, item), lifetime).unref();
      pending.set(id, item);
      const params = new URLSearchParams({
        response_type: "code",
        client_id: client.clientId,
        redirect_uri: redirect,
        ...(mail
          ? {
              scope: "openid email " + metadata,
              access_type: "offline",
              include_granted_scopes: "false",
              prompt: "select_account consent",
            }
          : { token_level: "workspace" }),
        state,
        code_challenge: digest(verifier),
        code_challenge_method: "S256",
      });
      return {
        cookie,
        url:
          (mail
            ? "https://accounts.google.com/o/oauth2/v2/auth?"
            : "https://app.attio.com/authorize?") + params,
      };
    },
    receive(query, cookie) {
      if (
        typeof cookie !== "string" ||
        typeof query.state !== "string" ||
        (query.iss !== undefined &&
          query.iss !==
            (mail ? "https://accounts.google.com" : "https://app.attio.com"))
      )
        return false;
      for (const [id, item] of pending) {
        if (
          item.state !== query.state ||
          item.binding !== digest(cookie) ||
          !active(id, item) ||
          item.code ||
          item.denied
        )
          continue;
        if (query.error !== undefined) {
          item.denied = true;
          return false;
        }
        if (typeof query.code !== "string" || !/^\S{1,4096}$/.test(query.code))
          return false;
        item.code = query.code;
        return true;
      }
      return false;
    },
    cancel(id, token) {
      const item = owned(id, token);
      if (!item) return false;
      clear(id, item);
      return true;
    },
    disconnect,
    async finish(id, token, authorised) {
      const item = owned(id, token);
      const key = id + ":" + provider;
      if (!item?.code || busy.has(key) || paired.has(id)) return false;
      busy.add(key);
      let pendingCredential;
      try {
        let providerExpiry = Infinity;
        let proofExpiry = Infinity;
        const current = () => active(id, item) && Date.now() < Math.min(providerExpiry, proofExpiry);
        const exchange = guardedProvider(send, authorised, current);
        const account = accounts[id][provider];
        const started = Date.now();
        const grant = await request(
          exchange,
          mail
            ? "https://oauth2.googleapis.com/token"
            : "https://app.attio.com/oauth/token",
          {
            method: "POST",
            body: new URLSearchParams({
              client_id: client.clientId,
              client_secret: client.clientSecret,
              code: item.code,
              code_verifier: item.verifier,
              redirect_uri: item.redirect,
              grant_type: "authorization_code",
            }),
          },
        );
        pendingCredential = reserve(reserved, mail ? grant.refresh_token : grant.access_token);
        if (mail) {
          const limit = (access, refresh) => {
            proofExpiry = access;
            providerExpiry = Math.min(providerExpiry, refresh);
          };
          await matchMailbox(exchange, account, grant, started, limit, reserved);
          ensure(current());
          await identifyGoogle(
            exchange,
            { ...account, refreshToken: pendingCredential },
            client,
            limit,
            reserved,
          );
        } else {
          const identity = await identifyAttio(exchange, { ...account, token: pendingCredential });
          providerExpiry = identity.expires;
        }
        if (!(await authorised()) || !current())
          return false;
        const now = Date.now();
        const expires = Math.min(now + 30 * 60_000, providerExpiry);
        if (expires <= now) return false;
        account[field] = pendingCredential;
        pendingCredential = undefined; // disconnect owns the reservation now
        const actor = item.actor;
        paired.set(id, {
          actor,
          expires,
          timer: setTimeout(() => disconnect(id, actor), expires - now).unref(),
        });
        return true;
      } catch {
        return false;
      } finally {
        if (pendingCredential) reserved.delete(pendingCredential);
        clear(id, item);
        busy.delete(key);
      }
    },
  };
}
export function sandboxConnections(url, config, send = fetch) {
  ensure(url === "https://ezkqrrufvstfvbtrdjao.supabase.co");
  const { accounts, reserved } = validate(config);
  const busy = new Set();
  const pairing = temporaryPairing(accounts, busy, send, "gmail", reserved);
  const attioPairing = temporaryPairing(accounts, busy, send, "attio", reserved);
  const access = { gmail: pairing, attio: attioPairing };
  return {
    pairing,
    attioPairing,
    release(id, actor) {
      if (!actor || !teams.includes(id)) return;
      for (const service of Object.values(access)) service.release(id, actor);
    },
    releaseSession(actor) {
      if (!actor) return;
      for (const id of teams)
        for (const service of Object.values(access)) service.release(id, actor);
    },
    configuredRemaining(id,provider) {
      if (teams.includes(id) && Object.hasOwn(access,provider))
        return access[provider].configuredRemaining(id);
    },
    available(id, actor) {
      if (!teams.includes(id)) return [];
      return Object.keys(accounts[id]).filter(
        (provider) =>
          access[provider].permits(id, actor) &&
          (provider === "attio"
            ? accounts[id].attio.token
            : accounts[id].gmail.refreshToken),
      );
    },
    async verify(id, provider, actor, authorised, compare = false) {
      if (typeof authorised !== "function" || (compare && (provider !== "attio" || !actor)))
        return null;
      if (!teams.includes(id) || !["attio", "gmail"].includes(provider))
        return null;
      const key = id + ":" + provider;
      const account = accounts[id][provider];
      if (
        !account ||
        !access[provider].permits(id, actor) ||
        busy.has(key) ||
        (provider === "gmail" ? !account.refreshToken : !account.token)
      )
        return null;
      busy.add(key);
      // A fresh identity response can shorten even a preconfigured grant.
      let expires = Infinity;
      const current = () => access[provider].permits(id, actor) && Date.now() < expires;
      const read = async () => {
        const verifyRequest = guardedProvider(send, authorised, current);
        if (provider === "attio") {
          const original = account.token;
          const identity = await identifyAttio(verifyRequest, account);
          expires = identity.expires;
          attioPairing.shorten(id, actor, expires);
          ensure(account.token === original && current());
          if (compare) {
            ensure(identity.scopes.includes("object_configuration:read"));
            const query = async (object, filter) => {
              ensure(account.token === original);
              const response = await request(
                verifyRequest,
                "https://api.attio.com/v2/objects/" + object + "/records/query",
                {
                  method: "POST",
                  headers: {
                    ...bearer(original).headers,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ filter, limit: 2, offset: 0 }),
                },
              );
              ensure(account.token === original && current());
              return response.data;
            };
            const companies = await query("companies", {
              domains: { domain: { $eq: testDomain } },
            });
            matchCompanies(account.workspace, companies); // Stop on unexpected records before querying people.
            const people = await query("people", {
              email_addresses: { email_address: { $eq: testEmail } },
            });
            return { comparison: compareFixture(account.workspace, companies, people) };
          }
        } else {
          const original = account.refreshToken;
          await identifyGoogle(verifyRequest, account, accounts.google, (access, refresh) => {
            expires = Math.min(access, refresh);
            pairing.shorten(id, actor, refresh);
          }, reserved);
          ensure(account.refreshToken === original);
        }
        ensure(current());
        return {};
      };
      try {
        // Hide upstream failures. Keep the lock until the last membership
        // read finishes: a disconnected grant must not be replaced mid-check.
        const details = await read().catch(() => null);
        if (!(await authorised())) return false;
        const remainingMs = access[provider].remainingMs(id, actor);
        if (!details || !current() || remainingMs === 0) return { provider, verified: false };
        return { provider, verified: true, at: new Date().toISOString(), ...details,
          ...(remainingMs === undefined ? {} : { remainingMs }) };
      } finally {
        busy.delete(key);
      }
    },
  };
}

export function loadConnections(url) {
  const raw = process.env.SITEFINDER_SANDBOX_ACCOUNTS;
  if (!raw) return null;
  delete process.env.SITEFINDER_SANDBOX_ACCOUNTS;
  try {
    return sandboxConnections(url, JSON.parse(raw));
  } catch {
    throw Error("Invalid sandbox settings");
  }
}
const teams = [
  "20000000-0000-4000-8000-000000000001",
  "20000000-0000-4000-8000-000000000002",
];
const secret = z.string().min(16).max(4096).regex(/^\S+$/);
const attio = z.strictObject({
  workspace: z.guid(),
  tokenId: z.guid().optional(),
  token: secret.optional(),
});
const gmail = z.strictObject({
  subject: z.string().regex(/^\d{6,64}$/),
  address: z
    .email()
    .lowercase()
    .refine((s) => !s.endsWith("@gsdecorating.com")),
  refreshToken: secret.optional(),
});
const google = z.strictObject({
  clientId: z.string().regex(/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/),
  clientSecret: secret,
});
const binding = z.strictObject({
  attio: attio.optional(),
  gmail: gmail.optional(),
});
const settings = z.strictObject({
  [teams[0]]: binding,
  [teams[1]]: binding,
  google: google.optional(),
  attioApp: z
    .strictObject({ clientId: z.guid(), clientSecret: secret })
    .optional(),
});

const metadata = "https://www.googleapis.com/auth/gmail.metadata";
const email = "https://www.googleapis.com/auth/userinfo.email";

function ensure(ok) {
  if (!ok) throw new Error("Sandbox verification unavailable");
}

// One registry per sandbox, shared by both contractors and both providers.
// Reserve synchronously before the next identity read, including while a
// competing pairing is still awaiting authorisation.
function reserve(reserved, raw) {
  const value = secret.parse(raw);
  ensure(!reserved.has(value));
  reserved.add(value);
  return value;
}

function validate(config) {
  const parsed = settings.safeParse(config);
  ensure(parsed.success);
  const data = parsed.data;
  const [a, b] = teams.map((id) => data[id]);
  for (const row of [a, b]) {
    if (!row.attio) continue;
    if (row.attio.token) ensure(row.attio.tokenId && !data.attioApp);
    else {
      ensure(!row.attio.tokenId && data.attioApp);
      row.attio.tokenId = data.attioApp.clientId;
    }
  }
  if (a.attio && b.attio) {
    ensure(
      a.attio.workspace.toLowerCase() !== b.attio.workspace.toLowerCase() &&
        (!a.attio.token ||
          (a.attio.tokenId.toLowerCase() !== b.attio.tokenId.toLowerCase() &&
            a.attio.token !== b.attio.token)),
    );
  }
  if (a.gmail || b.gmail) ensure(data.google);
  if (a.gmail && b.gmail) {
    ensure(
      a.gmail.subject !== b.gmail.subject &&
        a.gmail.address !== b.gmail.address &&
        (!a.gmail.refreshToken ||
          a.gmail.refreshToken !== b.gmail.refreshToken),
    );
  }
  const reserved = new Set([...teams, data.google?.clientId, data.attioApp?.clientId].filter(Boolean));
  for (const { attio, gmail } of [a, b]) {
    for (const id of [attio?.workspace, attio?.tokenId, gmail?.subject, gmail?.address])
      if (id) reserved.add(id);
  }
  for (const value of [data.google?.clientSecret, data.attioApp?.clientSecret,
    a.attio?.token, b.attio?.token, a.gmail?.refreshToken, b.gmail?.refreshToken])
    if (value) reserve(reserved, value);
  return { accounts: data, reserved };
}

async function request(send, url, options) {
  const res = await send(url, {
    ...options,
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    cache: "no-store",
  });
  ensure(res.ok);
  return res.json();
}

function bearer(token) {
  return {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
  };
}

async function identifyAttio(send, account) {
  const self = await request(
    send,
    "https://api.attio.com/v2/self",
    bearer(account.token),
  );
  ensure(
    self.active === true &&
      self.token_type === "Bearer" &&
      self.iss === "attio.com" &&
      self.workspace_id === account.workspace &&
      self.token_level === "workspace" &&
      self.client_id === account.tokenId &&
      self.aud === account.tokenId &&
      (self.exp === null ||
        (Number.isSafeInteger(self.exp) && self.exp * 1000 > Date.now())),
  );
  const scopes = self.scope.split(/\s+/);
  ensure(
    scopes.includes("record_permission:read") &&
      scopes.every((scope) =>
        ["record_permission:read", "object_configuration:read"].includes(scope),
      ),
  );
  return { scopes, expires: self.exp === null ? Infinity : self.exp * 1000 };
}

async function identifyGoogle(send, account, client, limit, reserved) {
  const started = Date.now();
  const grant = await request(send, "https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  await matchMailbox(send, account, grant, started, limit, reserved);
}

function deadline(started, seconds) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return 0;
  const expires = started + seconds * 1000;
  return Number.isSafeInteger(expires) ? expires : 0;
}

async function matchMailbox(send, account, grant, started, limit, reserved) {
  // Count from before the exchange, so delays cannot extend either lifetime.
  // Access only proves this identity check. Refresh consent caps the pairing.
  const refresh = grant.refresh_token_expires_in === undefined
    ? Infinity : deadline(started, grant.refresh_token_expires_in);
  const access = deadline(started, grant.expires_in);
  // Apply even a zero deadline before rejecting a malformed renewal.
  limit(access, refresh);
  ensure(access && refresh && grant.token_type === "Bearer" && grant.expires_in > 30);
  const scopes = grant.scope.split(/\s+/);
  ensure(
    scopes.includes("openid") &&
      scopes.includes(metadata) &&
      (scopes.includes("email") || scopes.includes(email)) &&
      scopes.every((scope) =>
        ["openid", "email", email, metadata].includes(scope),
      ),
  );
  const token = reserve(reserved, grant.access_token);
  try {
    await checkGoogleIdentity(send, account, bearer(token));
  } finally {
    reserved.delete(token);
  }
}

async function checkGoogleIdentity(send, account, auth) {
  const user = await request(
    send,
    "https://openidconnect.googleapis.com/v1/userinfo",
    auth,
  );
  ensure(
    user.sub === account.subject &&
      user.email_verified === true &&
      user.email.toLowerCase() === account.address,
  );
  const profile = await request(
    send,
    "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    auth,
  );
  ensure(profile.emailAddress.toLowerCase() === account.address);
}
