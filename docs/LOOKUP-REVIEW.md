# Review a proposed contact lookup

In **Research → Check a company**, search the complete company name and
resolve the domain if needed. Expand **Before a paid lookup**. Select a
proposed provider, enter a maximum in its own credits and choose a recorded
finding and field. The selector includes findings hidden by other filters.
A company with no recorded findings needs an identity check first.

Use current records for the selected person, employer and field. Check
ownership and exclusions, the CRM, any attempts by another provider and
the remaining balance for this account. A company match or recorded work
email cannot establish a payment. A rejected finding stays excluded. Check
an investigation with the owner before considering another lookup.

| Result | Internal next step |
| --- | --- |
| Pause this lookup | Resolve identity, ownership, contact holds, disputed records or pending attempts. |
| Review existing evidence | Check the existing field and its date. Protect verified values. |
| Checks outstanding | Resolve unknown, stale or denied access, overlapping searches or credit limits. |
| Separate approval required | Verify the current source records with the budget owner. No permission has been granted. |

Add [dated buyer evidence](BUYER-EVIDENCE.md) for this person and employer.
Select the project and package first when checking a specific purchase.
A project hold, conflicting findings or a disputed current employer can
pause the lookup even if the remaining provider checks pass.

These are manual checks. Changing the person, field or provider clears the
corresponding evidence. Clear the selection or leave the screen when done.
No record is updated. Never use a different channel to bypass a hold.

## Authorised private callers

For a combined buyer and provider review use [reviewBuyerLookup](BUYER-EVIDENCE.md).
For the field and provider checks alone use `reviewLookup` from [mcp/lookup-review.js](../mcp/lookup-review.js)
with two independently sourced inputs. The first is the trusted selection.
The second is a snapshot supplied by the authorised adapter. Never accept
a model's claim of access or derive the required account list from returned
results. The helper has no transport, credentials, billing or write access.
For a runnable synthetic example see [lookup-review.test.js](../lookup-review.test.js).

The target consists of `workspace_id`, `operator_id`, `company_id`,
`person_id`, `field` (email or phone), `provider` (apollo, lusha or lemlist),
`account_id` and `crm_workspace_id`. Verify identity and current employer
independently. An absent CRM requires an explicit null workspace and
a matching not_configured readback. Unknown or denied access never counts
as an empty CRM field.

- The selection adds `maxCredits` and `routes`, a complete independent
  inventory of provider and account ID pairs including the proposed one.
- The snapshot and each checked nested source repeat the target, state
  checked, `authorised: true`, `checked_at` and `valid_until`. Use explicit
  UTC or offset timestamps. The snapshot carries identity, suppression and
  ownership checks. Supply the CRM field state, account budget and one
  history per route. Use the explicit negative states in the schema when
  access is missing. Never invent an empty history.
- Each event repeats the target, initiating route, native event ID, event
  time, outcome and actual upstream service. A Lemlist attempt through
  Lusha can overlap a later direct Lusha lookup. Replays must agree.
- Credits, the proposed cap and available units apply to one provider
  account. Do not pool balances. Check fresh evidence before any decision.
  No lookup, spending, field change or contact authority is returned.

Use SiteFinder's company-wide counts separately to review past decisions.
Keep individual identifiers and source records outside MCP, prompts and
shared logs. On a scope mismatch discard the review and check the source.
