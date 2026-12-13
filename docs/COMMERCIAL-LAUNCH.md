# SiteFinder commercial launch checklist

**Open · 13 December 2026.** This checklist governs commercial distribution,
not Phase 0 engineering, the rebuild, or fictional demonstrations. A green
staging run does not authorise a sale, sharing a feed or onboarding a tenant.

## CCS / Construction Map agreement

Greg reports written permission including other contractors. No new request
to CCS is planned. Before making the data available commercially:

- [ ] Review the existing agreement privately. Record reviewer, evidence
  reference, effective dates, renewal and revocation terms. Keep the agreement
  and any commercial terms out of Git.
- [ ] Confirm permitted feed/access methods, refresh limits and territories;
  distinguish markers, site details, named contacts and retained history.
- [ ] Confirm central distribution vs individual contractor licences, permitted
  uses for CRM exports, enrichment and agent access, and any attribution,
  retention, deletion and onward-sharing limits.
- [ ] Verify each workspace's entitlement and field restrictions. Start empty,
  test denial on expiry or revocation, and never seed a new tenant from GSD
  notes, contacts, correspondence or suppression data.
- [ ] Record the commercial release decision. Data access is not permission
  to contact anyone. Provider, outreach and production approvals are separate.

See [technical release gates](PHASE-0-RELEASE.md#release-order-and-stop-conditions)
and [recovery controls](PHASE-0-RECOVERY.md). Do not change runtime licence
checks to satisfy this checklist.
