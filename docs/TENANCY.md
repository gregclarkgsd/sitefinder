# SiteFinder | Phase 0B — membership only

**Local candidate, not deployed.** Adapted from #12 (8a3e833). Does not assign,
copy or protect any legacy business records. No second customer yet.

- Tenants have a unique slug. Membership is unique per tenant and user.
  A user can be viewer, member or admin independently in each workspace.
- A signed-in user can read only their own workspaces and fellow members.
  Admins can rename that workspace, change roles or revoke access. No browser
  can create workspaces or add users. Membership is evaluated from the
  database, not from a stale role claim.
- Keep `sitefinder_authz` out of exposed API schemas. Its membership predicate
  takes a tenant and minimum role, never another user's ID. Reference
  `sitefinder_authz.is_tenant_member` when adapting #13, not a public RPC.
- Admin removal updates a shared parent revision to serialize simultaneous
  removals. Transfer the role before deleting the sole admin's Auth account.
  A tenant deletion by an operator still cascades memberships. Soft deletion,
  bans and session termination need their own offboarding process.

## Provisioning in isolated staging

Use a restricted operator connection and a new psql session (-X, ON_ERROR_STOP=1)
per script. Never use a browser service key. Supply psql variables from a verified
request; do not put credentials, identities or tenant IDs in the repository.

1. `scripts/tenancy/create-tenant.sql`: tenant_name, tenant_slug, user_id and
   user_email for the initial administrator. Record the returned tenant_id.
2. `scripts/tenancy/add-tenant-member.sql`: tenant_id, tenant_slug, user_id,
   user_email, member_role (viewer, member or admin).

Each script checks the account UUID and confirmed email together, refuses
anonymous, banned or deleted users and aborts on duplicate records. A missing
row at the psql variable assignment means verification failed. Do not retry
with guessed values. Neither script upserts or changes an existing role.

## Release gates

- Run both disposable PostgreSQL fixtures and full Supabase reset/pgTAP in CI.
  Native tests passed for dual membership, revocation, last-admin protection
  and failed provisioning. In a two-session demotion check only one committed.
- Restore an authorised backup to isolated staging with mail, cron, webhooks,
  CRM writes and provider calls disabled. Check ownership totals before and
  after backfill. Quarantine unassigned or ambiguous rows; no default tenant.
- Split shared source material from private projects, notes, contacts, tasks,
  credentials, suppression lists and outreach. Review per-tenant source rights.
  Require tenant-matching foreign keys, scoped uniqueness and negative tests
  for browser, API, MCP, service workers, queues, storage and caches. Verify
  behaviour with a user in both companies, a revoked user and a new signup.
- Do not apply #13 unchanged or replay scheduled outreach jobs. Verify clean
  installs and upgrades separately before approving production changes.
