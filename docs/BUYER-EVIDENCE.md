# Who buys this package?

In **Research**, open a finding and choose **Check buyer evidence**. You
can also start from a company in the Directory or from **Review potential
buyers** on a project. Where the same name covers more than one possible
company, resolve the domain first. Check the actual person and employer
before using any finding. A match by name alone can be misleading.

| Question | What to check |
| --- | --- |
| Current employment | Does the person still work for this company? A company directory or employer can support this check. |
| Project involvement | Select the relevant job. Confirm the person is involved using a project team, tender, direct conversation or verified CRM record. |
| Buying authority | Enter the trade package or select the listed trade. Check who actually chooses the supplier for this package, even when the person works on the job. |

Choose the scope first. Changing projects or packages clears the dated
entries. The project drawer fixes the job. Company-only checks cover
employment. A disputed project reference needs resolving before use.
Restrictions you add follow this person during the check. The selected
project can add its own holds. Resolve a warning about another job with
its owner. A project bounce or contact restriction does not identify
which person received a message. Closing the buyer check clears it.

Record both supporting and contrary findings, each with the original
source, date and any known validity and confidence. Validity includes the
last day in London. Missing validity leaves freshness unknown. An expired
contradiction still needs resolving even when a newer source is confident.
For example, if an employer reported that someone left, the lookup stays
paused even when that is the only finding and its validity has expired or
is unknown. Check the original report with your team. A dated positive
finding on its own needs checking again once its validity ends.
No score or job title settles a conflict. Keep original evidence in the
authorised source. These entries are temporary and private.

**Approve finding** applies only to the original research record. It
cannot resolve buyer checks, remove restrictions, change a CRM field or
authorise action. There is no submission step in the working check.

## Before spending credits

In [the lookup form](LOOKUP-REVIEW.md), enter the evidence again for the
selected person and field. The form cannot recover a closed drawer's
private entries. Missing or stale evidence requires a check before a new
purchase can be proposed. Contradictions, restrictions or an open
investigation pause the lookup. Keep any verified CRM value protected.
A contractor without a CRM can explicitly confirm that setting. Changing
person, field or provider starts a fresh review.

## Private agent review

An authorised caller can use [reviewBuyer](../mcp/buyer-review.js) with
an independently selected target and a current snapshot of records.
The caller must confirm access and resolve identity first. This is a
local helper with no network access. Keep records and identifiers out of
prompts, MCP responses and shared logs.

- Repeat workspace ID, operator ID, role, company ID, person ID, CRM
  workspace ID, site ID and package ID on the snapshot and every finding.
  Use null for no configured CRM, no selected site or no selected package.
  A package requires a site. Use the canonical site number as a string.
- Supply a checked authorised snapshot with capture and expiry timestamps,
  completeness, decision, holds and observations. Include all applicable
  restrictions. Partial history adds a hold. Use a unique observation ID,
  question, answer, source, original day, valid-through day or null and
  confidence from zero to one or null. An exact replay counts once.
- For company-only research use `reviewBuyerLookup(expected, snapshots)`.
  Both arguments contain `buyer` and `lookup` inputs. Provide the complete
  [lookup evidence](LOOKUP-REVIEW.md) independently. Discard mismatched
  selections or expired grants. The result includes buyer checks and
  reasons for the next internal step. All authority flags stay false.
- For a selected job the private review alone returns `check_project`
  before any spending decision. Use
  `await reviewWorkspaceBuyerLookup(client, expected, snapshots, options)`
  with the authenticated read-only workspace client. Select `offline_demo`
  explicitly and pin `staging_revision` for staging. Verify the buyer and
  package mapping independently. Only the workspace scope, revision and
  selected site number go to SiteFinder. The caller checks the project
  restrictions and rechecks the role and grants. If a newer import arrived
  since either review, refresh the evidence first. A valid import timestamp
  alone cannot establish how recently the contractor checked the source.

See [buyer cases](../buyer-review.test.js) and
[combined cases](../lookup-review.test.js) for synthetic examples.
