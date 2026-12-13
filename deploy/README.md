# SiteFinder workspace staging · not deployed

This is a separate signed-in synthetic environment, not the fictional
preview, the production Blueprint or an invitation to use customer data.
Do not sync, deploy, create a service or rotate accounts without approval.

1. Review the approved head of codex/project-register on gregclarkgsd/sitefinder.
   Keep the private NexaCRM package off GitHub. This build uses the standard UI.
   Do not use the production service, its environment groups or its credentials.
2. After approval, create a **new** Render Web Service on that branch using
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
   Synthetic contact history is enabled. The server does not enable imports, note writes, private files,
   workers or integrations. The isolated operator walkthrough remains separate.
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
