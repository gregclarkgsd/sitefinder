// Server only. No legacy credentials, user-supplied account selection or dispatch.
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";

const nonce = () => randomBytes(32).toString("base64url");
const digest = (value) =>
  createHash("sha256").update(value).digest("base64url");
const lifetime = 5 * 60_000;

// Two fixed synthetic contractors, one short-lived enrolment each. A
// redirect only records the code; a fresh authorised request must finish it.
// Keep neither the incoming SiteFinder bearer nor a code in a browser store.
function temporaryPairing(accounts, busy, send, provider) {
  const mail = provider === "gmail";
  const field = mail ? "refreshToken" : "token";
  const path = mail ? "google" : "attio";
  const client = mail ? accounts.google : accounts.attioApp;
  const used = (value) =>
    teams.some((id) => accounts[id][provider]?.[field] === value);
  const pending = new Map();
  const paired = new Map();
  const eligible = new Set(
    teams.filter(
      (id) => accounts[id][provider] && !accounts[id][provider][field],
    ),
  );
  const active = (id, attempt) =>
    pending.get(id) === attempt && attempt.expires > Date.now();
  const owned = (id, token) => {
    const item = pending.get(id);
    return item && active(id, item) && item.actor === digest(token)
      ? item
      : undefined;
  };
  function clear(id, item) {
    if (item && pending.get(id) === item) {
      clearTimeout(item.timer);
      pending.delete(id);
    }
  }
  function disconnect(id) {
    if (!paired.has(id)) return false;
    clearTimeout(paired.get(id));
    paired.delete(id);
    delete accounts[id][provider][field];
    return true;
  }
  return {
    status(id, token) {
      if (!eligible.has(id)) return;
      if (paired.has(id)) return "paired";
      const item = owned(id, token);
      if (!item) return "ready";
      if (item.denied) return "denied";
      return item.code ? "returned" : "waiting";
    },
    start(id, token, origin) {
      if (!eligible.has(id) || paired.has(id) || busy.has(id + ":" + provider))
        return;
      const existing = pending.get(id);
      if (existing && active(id, existing) && !owned(id, token)) return;
      clear(id, existing);
      const cookie = nonce();
      const verifier = nonce();
      const state = nonce();
      const redirect = origin + "/workspace/" + path + "/callback";
      const item = {
        actor: digest(token),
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
      try {
        const account = accounts[id][provider];
        const grant = await request(
          send,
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
        const credential = secret.parse(
          mail ? grant.refresh_token : grant.access_token,
        );
        ensure(!used(credential));
        if (mail) {
          await matchMailbox(send, account, grant);
          await identifyGoogle(
            send,
            { ...account, refreshToken: credential },
            client,
          );
        } else {
          await identifyAttio(send, { ...account, token: credential });
        }
        if (!(await authorised()) || !active(id, item) || used(credential))
          return false;
        account[field] = credential;
        paired.set(id, setTimeout(() => disconnect(id), 30 * 60_000).unref());
        return true;
      } catch {
        return false;
      } finally {
        clear(id, item);
        busy.delete(key);
      }
    },
  };
}
export function sandboxConnections(url, config, send = fetch) {
  ensure(url === "https://ezkqrrufvstfvbtrdjao.supabase.co");
  const accounts = validate(config);
  const busy = new Set();
  const pairing = temporaryPairing(accounts, busy, send, "gmail");
  return {
    pairing,
    attioPairing: temporaryPairing(accounts, busy, send, "attio"),
    available(id) {
      if (!teams.includes(id)) return [];
      return Object.keys(accounts[id]).filter((provider) =>
        provider === "attio"
          ? accounts[id].attio.token
          : accounts[id].gmail.refreshToken,
      );
    },
    async verify(id, provider) {
      if (!teams.includes(id) || !["attio", "gmail"].includes(provider))
        return null;
      const key = id + ":" + provider;
      const account = accounts[id][provider];
      if (
        !account ||
        busy.has(key) ||
        (provider === "gmail" ? !account.refreshToken : !account.token)
      )
        return null;
      busy.add(key);
      try {
        if (provider === "attio") {
          const original = account.token;
          await identifyAttio(send, account);
          ensure(account.token === original);
        } else {
          const original = account.refreshToken;
          await identifyGoogle(send, account, accounts.google);
          ensure(account.refreshToken === original);
        }
        return { provider, verified: true, at: new Date().toISOString() };
      } catch {
        // Never propagate upstream errors, bodies, identifiers or credentials.
        return { provider, verified: false };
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
  return data;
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
}

async function identifyGoogle(send, account, client) {
  const grant = await request(send, "https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  await matchMailbox(send, account, grant);
}

async function matchMailbox(send, account, grant) {
  ensure(
    grant.token_type === "Bearer" &&
      Number.isSafeInteger(grant.expires_in) &&
      grant.expires_in > 30,
  );
  const scopes = grant.scope.split(/\s+/);
  ensure(
    scopes.includes("openid") &&
      scopes.includes(metadata) &&
      (scopes.includes("email") || scopes.includes(email)) &&
      scopes.every((scope) =>
        ["openid", "email", email, metadata].includes(scope),
      ),
  );
  const auth = bearer(secret.parse(grant.access_token));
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
