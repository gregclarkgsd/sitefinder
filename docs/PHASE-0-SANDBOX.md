# SiteFinder · Phase 0 simulations and Phase 1 provider rehearsal

**Deferred · 13 December 2026:** Only simulated providers are in Phase 0.
All real account, client registration, consent and callback instructions
below are for Phase 1, subject to separate approval. Do not provision
accounts, purchase seats or connect GSD for staging.

**13 December 2026:** Greg confirmed neither pair has been provisioned.
Both providers remain disconnected. Consent to run synthetic staging tests
does not authorise creating these accounts or connecting existing GSD ones.

## Reading Connections

Team systems describes the contractor's choices for CRM, mail and tasks.
An external system can be listed even if nobody has connected a test
account. Where the team has no CRM, check the owner and recent activity in
the team's records. Missing settings need confirmation.

Only administrators can check test identities. Configured means an
operator supplied the grant. Connected for this sign-in means the
temporary pairing belongs to this session. Identity matched records a
single successful check. It cannot establish which live records a user
may access. Refresh test accounts reads the sandbox status without
calling a provider. Known deadlines clear earlier results. If a
disconnect fails, refresh to confirm the status. Disconnecting from
SiteFinder does not revoke the grant at the provider.

## Offline grant checks · 15 December 2026

Run `node --test workspace-connections.test.js` with Node 22. The synthetic
connector reserves credentials across both teams and providers before
identity reads, including concurrent pairings and refreshed Google access.
Client secrets and long-lived grants must not match each other or public
identifiers. Failed pairings and disconnects release their reservations.
This is per sandbox instance, not coordination across servers. These
tests inject responses; they do not establish live account ownership.

## Offline grant checks · 14 December 2026

The two injected Gmail mailboxes also exercise [time-limited Google
consent](https://developers.google.com/identity/protocols/oauth2/web-server).
Keep the earliest refresh deadline from exchange or renewal, including
time spent checking membership. A short access token limits the current
identity check, not renewal of a still-authorised grant. Invalid refresh
lifetimes invalidate an existing pairing. These are process-local checks
with synthetic responses only; no mailbox connection or delivery.

Follow-up: a shorter deadline returned on a later Attio identity check
must also shorten the paired session, not just the current request. The
server now returns remaining time for successful temporary checks. The UI
keeps the earliest deadline and refreshes the connection when it arrives.
An absent or later expiry does not extend the pairing. A repeated read at
the new deadline must not call the provider. This is local grant handling;
it does not revoke credentials at the provider.

Run `node --test workspace-connections.test.js` on Node 22. Both synthetic
contractors initially showed 30 minutes for a 10-second Attio grant and
accepted a comparison at expiry. Temporary pairing now ends at the earlier
of the provider deadline and the 30-minute local limit. Expiry during
the final admin check prevents pairing; expiry during the people lookup
discards the comparison. With no provider deadline, the owner can still
compare and disconnect. Gmail identity checks accepted each designated
mailbox and rejected a swapped profile.

The same command also exercises the fixed contact in both workspaces.
Before correction a one-element array passed as a person ID and an
upper-case reference to the same company showed a conflict. Require
string UUIDs and compare record IDs without case. Reject duplicate
identities, malformed references and foreign company records; invalid
company evidence must stop the lookup before requesting people. Alder
now reports a link, Birch a conflict for the same email. All 14 tests
passed with injected responses only. No task API, live identity, browser
or hosted proof.

## Operator HTTPS option · 13 December 2026

The [dedicated Render entry point](../deploy/staging.mjs) deliberately
discards all provider configuration. Do not add keys there. The separate
[launcher](../scripts/security/hosted/provider-ui.mjs) runs only on the
operator's computer, IPv4 loopback, one provider at a time. By default
it exposes the workspace UI, synthetic reads and temporary pairing/identity
routes only. No proxy, MCP, CRM writes, watches, outbound mail or workers.

After account and app approval, confirm the provider accepts the exact test
redirect before continuing. Do not change production registrations:

- Google: `https://localhost:5243/workspace/google/callback`
- Attio: `https://localhost:5243/workspace/attio/callback`

Use the standard workspace build and a fresh browser profile without
extensions or sync. Require a browser-trusted certificate for localhost;
do not click through certificate errors, enable debug logs, expose a tunnel
or install a trust root for this exercise. Via a private pipe from the
approved secret store, supply a single JSON object to
`node scripts/security/hosted/provider-ui.mjs` and close stdin. No terminal
input or file in the checkout. Fields:

* provider (gmail or attio), staging publishableKey, cert and key (PEM),
  client {clientId, clientSecret} of a dedicated test app.
* alder and birch, each {workspace} for Attio or {address, subject} for
  Google. Verify identifiers independently. No existing access/refresh tokens.
* Omit `compareFixture` for identity verification. Only for a separately
  authorised read-only comparison against the two isolated Attio workspaces,
  add `"compareFixture":true` at the top level. This enables the fixed
  [contact comparison](#test-contact-comparison) after pairing. The launcher
  rejects this field for Gmail. Never supply a domain, email or record ID
  to the comparison endpoint.

Open `https://localhost:5243/workspace/` on the same computer. Follow the
temporary pairing steps below. Disconnect both, sign out, stop the launcher,
revoke provider-side grants and close the disposable profile before switching.

13 Dec rehearsal: a Node 22 HTTPS client trusted a one-use certificate only
for the fixture. Intercepted Auth, membership and provider responses; both
contractors on both providers passed start, cookie-bound callback, 303
return, finish, verify, disconnect and denial after disconnect. Swapped
accounts, repeated returns, duplicate bindings, preloaded tokens, wrong
host and inactive provider routes were rejected. No real consent, hosted
session, provider registration or browser certificate trust established.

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

## Test contact comparison

13 December, 01:03 UTC · offline only. Run `npm --prefix mini-crm run demo`
and open `mini-crm/.local/SiteFinder.html`. As Admin choose Connections →
Compare company and person. Both example contractors find the same domain
and work email. Alder has a matching employer reference. Birch has a
conflicting link. Neither viewer can run this. Browser walkthrough passed.

Separate from Verify identity, disabled by default and excluded from the
Render entry point. Only on a separately approved, isolated HTTPS sandbox:
SITEFINDER_SANDBOX_COMPARE=enabled plus the bindings above. Requires both
record_permission:read and object_configuration:read. An admin with a
current session can POST /api/workspace/connections/attio/compare without
parameters. After [identity](https://docs.attio.com/rest-api/endpoint-reference/meta/identify)
verification, [queries](https://docs.attio.com/rest-api/endpoint-reference/records/list-records)
use [exact filters](https://docs.attio.com/rest-api/guides/filtering-and-sorting)
for example.test and same@example.test only. Check current values, workspace
and [company reference](https://docs.attio.com/rest-api/attribute-types/attribute-types-record-reference).
Only classifications leave the server. An empty approved workspace should
show no exact matches; that does not prove a contact is new or safe to add.

Injected provider replies for both IDs covered linked, different employer,
empty, multiple, lost admin before people lookup, missing scope, swapped
workspace and wrong email. Last four failed without returning a match.
No external read, provider writes, fixture seeding or sends authorised here.

## Package enquiries · 13 December, 00:17 UTC

In the fictional preview, open Alder Mill or Birch Hall → Outreach →
Preview package enquiry. Compare pricing and timing, save the latter to
the test inbox, close and reopen. Both kept their own timing enquiry once
on project 42 with no change to contact status. The other contractor
started with an empty inbox. Seven queued, contacted or review examples
offered no new enquiry. No external requests or writes during the walk.
This inbox is in tab memory only; reload clears it. No delivery address,
provider or send path. The signed-in UI can preview a typed trade on
eligible projects but has no inbox. Build passed; hosted run pending.

## Test inbox · 14 December · local candidate

In the local candidate, open **Connections → Test inbox** as either
synthetic admin. The two example jobs are separate from the project
drawer and live only on that screen. The hosted fixture jobs have
incomplete dates and Birch already has a call. Do not bypass their holds.

1. Select timing, save one draft. Both jobs still show No contact logged.
2. Simulate queue. Only the first job shows In queue. Sample Yard shows
   Check other job; no email was sent.
3. Simulate a buyer reply. Only the first job shows Reply received.
4. Simulate an opt-out. Both jobs show Do not contact for the shared
   address. The first still counts as contacted.
5. Reset, save, simulate queue and opt out directly: no prior reply. Leave Connections
   and return: no draft. A viewer has no test inbox.

08:51 UTC · Both fictional admins and viewer exclusions passed in the
standalone demo at 1440 and 390 pixels. Reproduce after building the demo
with `npm --prefix mini-crm run demo` by running
`node scripts/security/hosted/inbox-preview.mjs` with the Playwright
setup from the [hosted guide](../scripts/security/hosted/README.md).
This uses the same inbox assertions as the signed-in provider fixture,
but that fixture has not been rerun with the new queue step. No API mutation,
mailbox, Attio or register change. This exercises draft text and the
register classifier, not provider events or delivery. Not deployed.

## Temporary Gmail pairing · 12 December, 23:48 UTC

An alternative to importing a refresh token. Code only, disabled by default.
No account, consent, hostname or deployment has been approved by this change.
Use a single isolated HTTPS workspace instance. Suppress query strings on the
callback in proxy, hosting and access logs **before** registration. Register
exactly `<SITEFINDER_URL>/workspace/google/callback` on the approved test
web client. Set SITEFINDER_SANDBOX_GOOGLE=enabled and use the server-only
configuration above with subject and address for each mailbox, **without**
refreshToken. Independently confirm both Google IDs before setup.

1. As the correct contractor admin, choose Connections → Connect test mailbox
   → Continue to Google. Use the matching test identity. Return to SiteFinder
   within five minutes and reload status if needed. Finish connection in the
   same signed-in session. A new login or process restart requires starting over.
2. The [Google code exchange](https://developers.google.com/identity/protocols/oauth2/web-server)
   uses a one-use return, browser cookie and S256 verifier. The server verifies
   scopes, subject, verified address and Gmail profile at exchange and refresh.
   Verify test mailbox repeats the refresh. No message list, watch or send.
3. Disconnect removes the temporary token from that process only. It expires
   locally after 30 minutes or on restart. **Also revoke the grant at Google**,
   including after a failed or abandoned consent. A local disconnect isn't
   provider revocation. Repeat for the other contractor; disable pairing after.

Evidence: compiled register and Express routes with intercepted synthetic
responses, no real Google requests. Both admins paired, verified and removed
the connection. Swapped identity, wrong workspace, viewer, extra permissions,
missing cookie and repeated return failed. The browser interception did
not follow the 303 automatically; the walkthrough asserted the server's
Location and simulated navigation to it. Actual HTTPS redirect behaviour,
consent, provider revocation and callback hosting are outstanding.

## Temporary Attio pairing · 12 December, 23:51 UTC

Same isolated consent process, separate switch and callback. For the
[test app](https://docs.attio.com/rest-api/tutorials/connect-an-app-through-oauth)
allow only record_permission:read, optionally object_configuration:read.
Register `<SITEFINDER_URL>/workspace/attio/callback`. Configure
SITEFINDER_SANDBOX_ATTIO=enabled and a server-only top-level attioApp
{clientId, clientSecret} with each team's attio {workspace}. Use different
approved workspace UUIDs and no preloaded token or tokenId in this mode.
This is an alternative to the two manually provisioned tokens above.

As each admin select Connect test workspace, Continue to Attio, then
Finish connection back in the original tab. Check the consent screen and
reject any additional permissions. Verify test workspace uses only
[self](https://docs.attio.com/rest-api/endpoint-reference/meta/identify).
Disconnect locally, revoke provider access separately, and confirm denial.
Do not configure an Attio webhook, import a record or use the live GSD app.

Compiled UI and Express simulation with both workspace IDs: connect,
identify and remove passed. Swapped workspace, replay, wrong team, viewer,
missing browser binding and write permissions rejected. Same redirect
simulation limitation as Google. No real credentials used; provider tests
and any deployment still require separate sign-off.

## Temporary grant ownership · 13 December, 00:32 UTC

The temporary Attio and Gmail grants are per contractor, provider and
authenticated user/session. Refresh within that session keeps ownership.
Another admin sees In use and cannot verify or disconnect that connection.
This does not change separately provisioned workspace credentials.

Explicit sign-out (including from the picker) asks the server to clear
both pending and completed temporary grants for that session across the
two test workspaces before Auth logout. Loss of admin rights clears the
session's grants for the affected workspace when observed on a request.
Cleanup on page exit is best effort. Pending requests expire in 5 minutes,
completed grants in 30. Clearing a grant cannot recall a request already
sent. Always revoke provider consent separately.

Reproduce with synthetic responses only: start both pairings in one tab.
Sign out from the picker; expect release 204 then Auth logout, both ready
in a new session. Repeat with each provider, finish after token renewal,
then try to verify and disconnect from a second login to the same account.
Expect both denied, original still usable. Change admin to viewer, request
status, restore admin and expect no temporary credentials. Pair once more,
release and check no grant remains. Both contractors passed with intercepted
Auth and provider responses, including rejection of a return after release.
The browser covered picker logout, the API covered the grant lifecycle.
No real consent, externally hosted callback or provider revocation tested.

### Sign-out during connection setup · 13 December 02:06 UTC

Local candidate: pairing, verification and the fixed Attio comparison
re-read the session's admin membership before each provider request, not
just at the end of the operation. Recheck local pairing ownership after
the membership read. If membership is gone, discard that user's temporary
grants in the selected workspace. A failed membership lookup stops the
operation; it is not proof that consent has been revoked. There is still
a window after the last check and an in-flight call cannot be recalled.

Ad hoc rehearsal using the network-disabled local-expiry workspace
fixture with GoTrue, PostgREST, the compiled workspace, Express routes and
intercepted provider replies. Use the two test admins, different dummy
account IDs, no preloaded tokens. Return the matching cookie and state
to the callback, then finish in the same session. For each team and
provider run three fresh sessions:

1. Sign out locally from inside the first mock token response. Finish
   refused the connection; no profile request followed.
2. Finish successfully. Sign out from inside the first response during
   Gmail verify or Attio compare. Both routes returned 403; no further
   identity or record lookup followed.
3. With no interruption, finish, verify Gmail or compare the fixed
   Attio fixture and disconnect. Both returned verified results.

All 12 scenarios passed. Zero sessions or enabled workers remained.
This did not use provider accounts, real messages, or hosted sign-ins.

### Expiring setup links and temporary connections · 13 December 07:49 UTC

Local only. The pairing owner receives a remaining duration from the
server, not an account identifier. The Connections page discards the old
status and reloads it on expiry, including the 5-minute consent link.
An elapsed timer never refreshes a provider token or retries a write.
Only server checks decide whether a grant is still usable.

Rehearsal: use an intercepted provider transport for each synthetic admin
and both providers. Advance the server clock by five minutes after start;
the stale return is rejected. Pair again and verify a second actor sees
busy, no lifetime and no available credential. At 30 minutes, verify
returns no grant without a provider request. All four combinations passed.
In Chromium, return paired with a short remaining duration, verify once,
then return ready on the next status read. Confirm the verification message
and verify button clear. Start again with a short-lived URL; check it
disappears without opening it. Four combinations passed using simulated
status responses. No real consent, account access or hosted deployment.
