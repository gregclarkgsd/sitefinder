# SiteFinder workspace staging · live, synthetic only

[Workspace](https://sitefinder-workspace-staging.onrender.com/workspace/) ·
[Health](https://sitefinder-workspace-staging.onrender.com/health) ·
[CI for deployed code](https://github.com/gregclarkgsd/sitefinder/actions/runs/49103131232)

First deployment 13 December 2026, 00:53 UTC. Free Frankfurt service,
manual deploy, not managed by Blueprint. **Do not create another service.**
Read the health revision, not the latest branch tip, to identify the release.

## Fictional team profiles

This candidate leaves profiles off by default. A separately approved
staging change can select `SITEFINDER_STAGING_PROFILES=synthetic-v1`.
The launcher rejects other values, ignores ambient shortlist configuration
and loads [two fixed examples](staging-profiles.mjs). Alder starts with
tasks and uses an external CRM workflow. Birch starts with discovery and
works without a CRM or mailbox. Neither connects a provider.

Check the revision and the optional `stagingProfiles` version in
`/workspace/config`. Criteria are available only after workspace selection.
Use the [profile verification steps](../scripts/security/hosted/README.md#fictional-team-verification)
for the chosen version. To return to the default, remove the setting in
an approved configuration change and verify its absence after redeployment.
Changing the setting or deploying a previous build requires release approval.

## Earlier deployments

13 December 2026, verified at 12:13 UTC: [manual deploy](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf8da6tlv9c73cntk60)
of ace4abb8d8a14a01f69dbf44ccef3f3518399dc6. Both admins and both viewer
selections passed the signed-in walkthrough. Workspace history, catch-up
and private fixtures read-only; external connections off. The legacy
cache and Edge candidates are not running in this service.

Earlier, 13 December 2026, 08:32 UTC: [manual deploy](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf5fiom7kps73d9hda0)
of 008633b6e77299a6a38b81f7c406282dce549426. Health and configuration
matched, read-only history, catch-up and files enabled, provider setup off.
See the [release record](../docs/PHASE-0-RELEASE.md) for acceptance status.

Earlier, 13 December 2026 07:36 UTC: [manual deploy](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf4lftg1s2s739eed6g)
of 5c17ff17ad4d70a5443363b7a388250d63b81854 succeeded. Health and
config matched. Both staging options below are read-only; temporary
connections are off. All four signed-in selections passed the combined
[staging walkthrough](../scripts/security/hosted/README.md#combined-render-walkthrough).

### Combined candidate · earlier isolated rehearsal

13 December 2026 02:19 UTC · 5c17ff17ad4d70a5443363b7a388250d63b81854
passed an isolated walkthrough with both opt-ins. The hosted health
revision at 02:17 was dd4df8e and draft #25 was f938c91. Keep the
candidate pinned: neither a later documentation commit nor the tip of
the branch is evidence of the tested version.

* Exported only this commit with git archive. On Node 22.23.2, used the
  offline lockfile installs below and SF_STANDARD_UI=1. No licensed UI or
  pre-existing node_modules. JS index-BX66ZE4b.js (643505 bytes, size
  warning), CSS index-CS2bwu8T.css (45244 bytes). Not a Linux build.
* In the network-disabled local-expiry stack, after register-history
  and before worker activation, applied register-catchup.sql. Ran one
  research workflow per team; used deploy/staging.mjs with local Auth
  and PostgREST transport and both staging flags set to read-only.
  Render identity and project origin simulated. Intercepted Edge fetches
  used the real privateFixture handler with simulated Storage bytes.
  Direct and API writes to personal reviews were denied.
* Used the Render API/MCP visit and workspace-walkthrough visit with
  catchup and files enabled. Admin results: Alder Mill (one new,
  no logged contact), Birch Hall (zero since review, earlier call).
  Both viewer selections had no personal review, no edit access and
  only the selected private file. Each selection recovered from a
  simulated list outage. Final Auth sessions and live worker bindings: 0.
  WebSockets were deliberately blocked, so the offline screenshots can
  show interrupted live updates. No hosted socket or delivery claim.

The combined offline run used a temporary request bridge, not the hosted
operator. The separate hosted run above used staging Auth, Edge and
private Storage. Verified SHA-256 of register-catchup.sql:
54cf58753daece5b75584584154417f00dcd9707e679fe9600620b75cb3dd678
and staging-private-file/handler.js is
8fcb78338413e96c8d4e108ed0acfb5b3ef725b418ad8e5d0986ce392821ee1b.

### Optional catch-up demonstration

13 Dec 02:08 UTC · exact local candidate 52d9eb790257b1abdfad20624d8c76bf32e02b65.
Used git archive into a new private temporary directory, Node 22.23.2,
SF_STANDARD_UI=1, root npm ci --omit=dev --ignore-scripts and mini-crm
npm ci --include=dev --ignore-scripts, both offline from the npm cache.
No ignored UI package or existing node_modules. npm run build:workspace
passed (643 kB JS, 186 kB gzip; bundle size warning). In the network-disabled
[rehearsal](../docs/PHASE-0-SECURITY.md#personal-register-reviews), both
admins and both shared viewer selections passed the API, MCP, browser,
research and outage walkthrough with this standard bundle. Direct and
API review writes were denied. No enabled workers or sessions remained.
Not Linux Render build proof, not hosted login, not evidence for later
commits. Keep the proposed revision pinned when pushing and deploying.

Only after the [two read-only tables](../scripts/security/hosted/README.md#synthetic-catch-up)
are approved and verified on the existing staging project, set
SITEFINDER_STAGING_CATCHUP to read-only on the existing staging web service
for the approved revision. Absent or any other value keeps it off.
Do not add import credentials, the general reviews flag, or any provider
settings. Verify /workspace/config returns stagingCatchup true. To disable,
remove the one setting and redeploy the reviewed version with approval;
the two synthetic tables remain. Never use these tables in a real import.

For private viewer access on a trusted Mac with the staging operator's
Supabase CLI login, run from the repository root:

```sh
node scripts/security/hosted/operator.mjs viewer 5c17ff17ad4d70a5443363b7a388250d63b81854 --files
```

This checks the deployed revision and staging project before prompting
twice for a new, unique **test** password without echo. It changes only
the synthetic viewer password and prints the matching fictional email.
Treat this account as private. Further authorised operator rehearsals
rotate test passwords and can invalidate this login.

### Private file bridge

Deployed v1 on 13 December, JWT verification enabled. Further changes
or password rotations require separate approval. The
only target is Site Finder Staging (ezkqrrufvstfvbtrdjao). With no sessions
or active workers, confirm the two existing private text fixtures in
sitefinder-phase-zero, zero Storage policies and the session expiry gate.
Do not change any of these. Review the isolated [function](supabase/functions/staging-private-file/handler.js)
and [gateway setting](supabase/config.toml). Deploy only staging-private-file
from this deploy directory with gateway JWT verification on. Do not sync
project config, deploy the root functions, link a project or supply keys.
The Edge runtime must provide default publishable and secret key dictionaries.
If missing, stop. No secret goes to Render or the client. The endpoint
itself permits authenticated members of these two workspaces even before
the UI is enabled; disabling Render alone does not remove the function.

After approval, set SITEFINDER_STAGING_FILES=read-only on the existing
staging service only, deploy the reviewed SHA and confirm the /workspace/config
syntheticFile flag is true, temporaryConnections false. Use the
[combined operator run](../scripts/security/hosted/README.md#private-staging-files).
Confirm zero sessions and enabled workers. If unsuccessful, with rollback
approval remove that Render option and redeploy, then remove only the
staging-private-file function and verify it is no longer listed. Never
change production, existing objects or database grants as a fallback.

### Reproduction and recovery settings

This is a separate signed-in synthetic environment, not the fictional
preview, the production Blueprint or an invitation to use customer data.
Do not sync, deploy, create a service or rotate accounts without approval.

1. Review the approved head of codex/project-register on gregclarkgsd/sitefinder.
   Keep the private NexaCRM package off GitHub. This build uses the standard UI.
   Do not use the production service, its environment groups or its credentials.
2. For initial creation only, after approval, create a Render Web Service using
   the settings in deploy/render-staging.yaml. Use manual configuration
   when Blueprint sync cannot be disabled before creation.
   Expect only sitefinder-workspace-staging, one free Frankfurt web service.
   Stop for a charge, unavailable free plan, rename, existing resource change,
   preview environment or automatic deploy. Initial creation is a deployment.
3. Set SITEFINDER_STAGING_PUBLISHABLE_KEY in the Render prompt only, using
   the modern publishable key for Site Finder Staging (ezkqrrufvstfvbtrdjao).
   No other keys or scopes. Do not enable automatic Blueprint sync.
4. On the assigned onrender.com URL, /health should show mode workspace,
   workspaceUI ready, markerCacheStatus disabled and stagingRevision equal
   to the approved full SHA. Open / and compare the first seven characters
   on the staging sign-in form. This proves the build, not a database login.
5. Use only separately authorised synthetic human accounts. Never enter
   production credentials. Confirm the correct contractor selection,
   project 42, team note, research results and viewer separation. Log out.
   The email restriction in the form is guidance, not authorisation.
   The UI and /api are read-only here; direct database grants are unchanged.
   Synthetic contact history is enabled. Defaults exclude import receipts
   and private files; the two opt-ins above are independent. Keep note
   writes, workers and provider integrations disabled.
6. If the revision is wrong or any tenant data is mixed, stop testing.
   Suspend **only** the new staging web service under the approved rollback
   scope. Do not roll back the live app or change either database.

13 Dec 00:21 UTC: standard UI compiled. Exercised the entry on loopback with
simulated Render metadata, dummy publishable key and no external requests.
Revision matched, sign-in showed read-only, non-fixture identity stopped
before Auth, unsigned project GET returned 401, research POST and note PUT
returned 403. No hosted deployment, remote login or platform validation yet.

[Blueprint fields](https://render.com/docs/blueprint-spec) ·
[Render metadata](https://render.com/docs/environment-variables) ·
[Supabase API keys](https://supabase.com/docs/guides/api/api-keys)
