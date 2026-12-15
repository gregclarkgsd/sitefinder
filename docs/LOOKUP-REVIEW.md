# Review a proposed contact lookup

In **Research → Check a company**, search the complete company name and
resolve the domain if needed. Expand **Before a paid lookup**. Select a
proposed provider, enter a maximum in its own credits and choose a recorded
finding and field. The selector includes findings hidden by other filters.
A company with no recorded findings needs an identity check first.

Use current records for the selected person, employer and field. Check
ownership and exclusions, your existing contact records, any attempts by another provider and
the remaining balance for this account. A company match or recorded work
email cannot establish a payment. A rejected finding stays excluded. Check
an investigation with the owner before considering another lookup.

If the team has no CRM, use **Field in team records**. Check the requested
field in the team's contact list, spreadsheet or register. Choose **Checked
and missing** only after reviewing that field, or **Team keeps no contact
records** only when that is confirmed. If access is uncertain, leave the
answer unknown. If the value exists, review it before paying again. Keep
verified values intact and resolve conflicts with the record owner.

| Result | Internal next step |
| --- | --- |
| Pause this lookup | Resolve identity, ownership, contact holds, disputed records or pending attempts. |
| Review existing evidence | Check the existing field and its date. Protect verified values. |
| Checks outstanding | Resolve unknown, stale or denied access, overlapping searches or credit limits. |
| Separate approval required | Verify the current source records with the budget owner. No permission has been granted. |

Add [dated buyer evidence](BUYER-EVIDENCE.md) for this person and employer.
Select the project and package first when checking a specific purchase.
A project hold, conflicting findings or a disputed current employer can
pause the lookup even if the remaining provider checks pass. An expired
or unconfirmed validity period does not resolve contrary evidence.

These are manual checks. Changing the person, field or provider clears the
corresponding evidence. Clear the selection or leave the screen when done.
No record is updated. Never use a different channel to bypass a hold.

## Authorised private callers

For a combined buyer and provider review use the [buyer checks](BUYER-EVIDENCE.md).
When a job is selected, use `reviewWorkspaceBuyerLookup` to include its
current restrictions before requesting separate approval.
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

For a workspace without a CRM, identify the existing contact register
independently in the selection with `team_register_id`. The snapshot's
`team_register` repeats the target and uses the same field evidence format
as the CRM check, plus `register_id`. A checked value of `missing` means
the field was checked. A source state of `missing` leaves the check open.
If no register exists, supply an explicit null selection and a matching
null register ID with state `not_configured`. Omitting both inputs leaves
the check outstanding. Do not substitute team records for a configured CRM.
Never include the actual field value in this review.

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
