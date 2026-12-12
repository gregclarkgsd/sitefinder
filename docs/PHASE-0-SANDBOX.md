# SiteFinder · Phase 0 provider rehearsal

**Plan, not permission.** Existing hosted staging is for synthetic data only.
No live account, paid seat, provider write, public endpoint or mail delivery
is authorised by this checklist. Stop before accepting a charge or authorising
a provider. Use a separate restricted operator per contractor. Never paste keys
into chat, code, screenshots, browser configuration or CI.

| Contractor | New Attio workspace | New isolated Google user | Allowed recipient |
| --- | --- | --- | --- |
| Alder Finishes | SiteFinder Test — Alder | Alder test mailbox | None initially |
| Birch Roofing | SiteFinder Test — Birch | Birch test mailbox | None initially |

1. **Attio admin.** Use two new empty [workspaces](https://attio.com/help/reference/workspace-settings-billing/attio-plans-and-features), not lists in GSD. Check Free eligibility and any trial end dates separately. Do not connect email or calendars, import contacts, invite staff, install automations or enable domain joining. Verify workspace identity before connecting anything. For a read-only smoke test use Workspace settings → Developers → New access token with only needed read scopes ([guide](https://attio.com/help/reference/apps/generating-an-api-key)). Store separately in an approved staging secret store. A token test does not exercise OAuth consent, refresh, revocation or webhooks.
2. **Google admin.** Two empty, separately authenticated mailboxes under our control, not aliases or production forwarding. No real addresses or contacts. Use a separate non-production Cloud project, enable the [Gmail API](https://developers.google.com/workspace/gmail/api/quickstart/go), configure consent for testing, register only these test users and a staging-only web client. Register the exact approved HTTPS callback only when the new handler exists. Never reuse the legacy live redirect. Start with identity and read-only access, no send, modify or compose scope ([scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)). Keep generated messages in a non-delivering local capture transport. Check expiry and reconnect; [Google testing tokens](https://developers.google.com/identity/protocols/oauth2) can expire after seven days.
3. **Engineering.** Build and review a staging-only connector. Bind each distinct external workspace and mailbox ID to exactly one synthetic contractor, verify provider identity on connect and refresh, reject wrong IDs, revoked access and replayed state. Separate per-tenant token storage from browser, logs and worker. Keep production endpoints and all dispatchers disabled. For [Gmail notifications](https://developers.google.com/workspace/gmail/api/guides/push), configure isolated authenticated Pub/Sub with budgets approved first. Validate identity, audience, history continuity, retries and renewal. The existing single-company mailbox function requests write scopes and starts a watch: do not repoint it.
4. **Acceptance, both directions.** Own account succeeds; wrong account or swapped token, foreign callback, repeated notification and revoked session do not change records or deliver mail. Reuse project 42 and the same fictional person. Verify preview does not write. Only after separate permission, create one labelled synthetic company/person per workspace and replay the same input without a duplicate. Test reply, opt-out and suppression with fixtures. Any actual delivery needs separate consent, an exact owned recipient allowlist and account-level outbound restrictions. A real Gmail account in OAuth Testing is not a delivery sandbox.
5. **Close.** Stop watches and test subscriptions; revoke test tokens, disconnect accounts and check zero open jobs. Retain only redacted pass/fail counts and timestamps. Review deletion of test records and account retention separately. Any unexpected external delivery, historical data or cross-workspace result stops the pilot.

## Connections page · 12 December, 23:27 UTC

Workspace mode only. The default is unconfigured. After separate approval,
the isolated staging server can receive SITEFINDER_SANDBOX_ACCOUNTS through
secret injection (never VITE, terminal arguments, the preview or a tracked file).
Use both synthetic tenant UUIDs as top-level keys. Each value is an object
with optional attio {workspace, tokenId, token} and gmail {subject, address,
refreshToken}. For Gmail include a top-level google {clientId, clientSecret}.
Independently confirm these are the approved empty accounts. No live tokens.
Restart to replace or remove bindings. No browser token entry or persistent cache.

Admins open Connections and verify one provider at a time. Attio uses
[self](https://docs.attio.com/rest-api/endpoint-reference/meta/identify) with
record_permission:read and optionally object_configuration:read. Google uses a
previously granted offline refresh token with openid, email and gmail.metadata;
check verified subject, address and [mailbox](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile).
Missing scope evidence fails closed. No OAuth enrolment, watch or send.

Build passed. In the fictional preview switch from Alder to Birch: each shows
its own name and two unconfigured accounts. With injected provider responses
both matched their own identities and rejected swapped, revoked and over-scoped
credentials. Real credentials, consent, callbacks and hosted verification pending.
