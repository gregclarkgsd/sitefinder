// Server only. No legacy credentials, user-supplied account selection or dispatch.
import { z } from "zod";

export function sandboxConnections(url, config, send = fetch) {
  ensure(url === "https://ezkqrrufvstfvbtrdjao.supabase.co");
  const accounts = validate(config);
  const busy = new Set();
  return {
    available(id) {
      if (!teams.includes(id)) return [];
      return Object.keys(accounts[id]);
    },
    async verify(id, provider) {
      if (!teams.includes(id) || !["attio", "gmail"].includes(provider))
        return null;
      const key = id + ":" + provider;
      const account = accounts[id][provider];
      if (!account || busy.has(key)) return null;
      busy.add(key);
      try {
        if (provider === "attio") await identifyAttio(send, account);
        else await identifyGoogle(send, account, accounts.google);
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
  tokenId: z.guid(),
  token: secret,
});
const gmail = z.strictObject({
  subject: z.string().regex(/^\d{6,64}$/),
  address: z
    .email()
    .lowercase()
    .refine((s) => !s.endsWith("@gsdecorating.com")),
  refreshToken: secret,
});
const google = z.strictObject({
  clientId: z.string().endsWith(".apps.googleusercontent.com"),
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
  if (a.attio && b.attio) {
    ensure(
      a.attio.workspace.toLowerCase() !== b.attio.workspace.toLowerCase() &&
        a.attio.tokenId.toLowerCase() !== b.attio.tokenId.toLowerCase() &&
        a.attio.token !== b.attio.token,
    );
  }
  if (a.gmail || b.gmail) ensure(data.google);
  if (a.gmail && b.gmail) {
    ensure(
      a.gmail.subject !== b.gmail.subject &&
        a.gmail.address !== b.gmail.address &&
        a.gmail.refreshToken !== b.gmail.refreshToken,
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
