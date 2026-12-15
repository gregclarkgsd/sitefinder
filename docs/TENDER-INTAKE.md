# Compare a shared enquiry with the tender board

## Direct client invitation

Open **Morning brief → Tenders → Review client invitation**. You can
start with an invitation on the estimating board even if there is no
CCS listing or CRM. Confirm the return deadline on the current pack.
Use the original UTC offset for an exact cutoff, including the sign
and minutes, for example `+01:00`. Leave the time blank if only the
date is confirmed. Date-only checks use the team calendar. On the day
of return, confirm the cutoff before relying on a recommendation.

Check the invitation, latest revisions and folder with the intake owner.
If any earlier delivery is disputed, choose **Pack changed or disputed**.
This clears a previous recommendation and its deadline. It cannot
recall text you have already copied. Check the original invitation and
any revised return date before starting a new review.
For an invitation awaiting a decision, confirm the assigned estimator.
Only choose “Assigned to me” when the board confirms this assignment.
Select Bid or Decline. A decline requires a reason. If the invitation
has changed, use **Check tender intake** before reconsidering it.
Already submitted, withdrawn, priced or declined work stays with the
current owner. A passed date needs a submission or extension check.

**Copy recommendation** copies only the internal proposal, any reason
and the need for owner approval. Verify the correct tender before using
the text. It contains no reference or deadline. The clipboard remains
under your control after closing the review. The form clears when closed
or switched. It sends nothing and cannot commit a bid or decline.

## Review one enquiry by hand

Open **Morning brief → Tenders → Check tender intake**. If the team has
no set order, choose a morning order first. A project reference from
estimating works even when there is no CCS listing.

Confirm how the enquiry arrived and who owns intake. For aliases, groups
and shared or forwarded mail, trace the original account. For referrals
and portals, use the original record. Check sending rights separately.
Keep private details in the source systems.

Compare the bidder, project, trade and invitation round. Then check the
exact version on the current board, the existing tender, folder and any
required deal. Check the intake owner's earlier records for this same
pack. Resolve any conflicting links or missing older versions first.

For example, the board may show addendum 3 while one message from the
estimating inbox is linked to both the original invitation and revision
2. Under **Pack version**, choose **Earlier pack disputed**. Ask the
owner to match the earlier messages to the documents in the existing
folder before deciding which version to price. Keep the other bidder's
invitation separate. Use **Pack and earlier versions checked** only once
the comparison is clear.

| What you found | What to do |
| --- | --- |
| The board records this exact pack | Keep the existing tender and folder. Skip duplicate logging and follow-up. |
| Someone forwarded the pack earlier, but it is absent from the board | Check with the intake owner. Avoid forwarding again. |
| A new revision or addendum belongs to the same invitation | Compare it on the existing tender with the existing folder. |
| The bidder, trade or invitation changed | Keep the enquiries separate and resolve the scope with the owner. |
| A prior record disappeared or a link changed | Pause until the owner reconciles the records. |

The form uses only your answers and the team's declared CRM practice.
Changing an earlier answer clears subsequent checks. Closing the form
clears the answers. No messages or board entries are read or changed.

## Private caller with one batch

Run [reviewTenderIntake](../mcp/tender-intake.js) in an authorised client.
The [synthetic example](../tender-intake.test.js) passes the current selection,
an ordered set of message references and a separate board snapshot. It keeps
the existing intake owner responsible for every exception.

- Independently verify the SiteFinder workspace, board, operator and intake
  owner. Repeat those IDs on the source rows. The intake owner is independent
  of the sender. Keep all prices, names, bodies, documents and links inside
  their original systems.
- Supply stable, exact IDs for project, bidder, package and invitation round.
  Omit an unverified reference on an incoming message. Never match on site
  name, subject or sender alone. Retain the same invitation and pack revision
  ID on a forwarded copy even if its message ID changes. Assign a distinct
  revision ID to each changed pack or addendum.
- Supply a complete, current, permission-filtered board with one row per
  tender, including each confirmed document folder, CRM deal and the versions
  recorded by the intake owner. Use the system's canonical IDs across the
  board so reused links can be detected. For a contractor without a CRM set
  `crm_configured: false` and supply `deal: {state:'not_configured', id:null}`.
  For a partial read supply `{state:'incomplete'}` instead of a subset.
- Each review contains zero-based `message_indices` and at most one
  `board_index` into those exact inputs. Use the confirmed tender and folder
  at that position to inspect the pack. A new revision or addendum requires
  human review against that same record. Missing or disputed matches
  withhold the index. Check with the existing owner even if delivery succeeded.

Discard the comparison if access, source order, scope or freshness changes.
The caller verifies source identity, completeness, timestamps and the
relationship between an original invitation and its copies. This helper
compares one batch in memory. It cannot confirm delivery, deduplicate across
independent runs, create or promote records, forward mail or log activity.

## Private caller with earlier intake history

Use `reviewTenderBatches(expected, incoming, board, history)` from
[mcp/tender-intake.js](../mcp/tender-intake.js) when comparing across
runs. See [the runnable examples](../tender-batches.test.js). Read the
complete authorised sources again for each comparison. Earlier output,
positions or local caches cannot stand in for source evidence.

1. Independently select the workspace, board, operator, current intake
   owner, role and CRM workspace. Use a null CRM workspace only for a
   contractor working without a CRM. Repeat these six fields on each
   snapshot and row. Include all expected intake routes in the selection.
   Each route pairs a source (gmail, outlook, portal or referral) with a
   canonical account ID. Resolve aliases to their actual source account.
2. Collect the incoming references, then read earlier intake history
   covering all selected accounts up to this batch. Finally read the
   board. For each checked snapshot supply `authorised: true`,
   `checked_at`, `valid_until` and `rows`. Capture times must be in that
   order or equal. The history also supplies its independently checked
   route inventory. Use an explicit unavailable, denied, stale, unknown,
   incomplete or not_configured state for a missing board or history.
   Never supply a partial list as complete.
3. On incoming and previous deliveries include the route, message ID,
   observation timestamp, exact invitation references, kind and revision.
   An unverified incoming scope stays on hold. Each historical entry must
   have a resolved scope. Use incomplete history otherwise. Set
   `recorded` to null for a copy only seen, or supply the verified
   recording time and original tender, folder and optional deal IDs.
   The board uses the same links and recorded versions as above.
4. Interpret each group against the current input order. Message IDs are
   account-specific. Different IDs can identify copies of the same pack.
   The result supplies current message positions, a current board position
   only for an undisputed match, and guidance for the intake owner.
   A historical receipt alone never confirms today's board entry.

Both comparisons hold all versions of an affected invitation if a single
message identifies different packs, the same revision has conflicting
kinds, or the board repeats a revision. The batch comparison includes
previous deliveries even when they were only seen. Message IDs in
different accounts are independent. The single-batch comparison requires
caller-supplied message IDs that are unique across the selected accounts.
If a conflict spans two invitations, review both. Other bidders on the
same project can still use their own verified evidence. A held comparison
withholds the board position. The private bid check rejects the affected
invitation until the caller supplies fresh, reconciled sources.

A changed scope, account list, permission or source order invalidates the
comparison. A held result must stay with the intake owner. No authority to
create records, log activity, forward or contact is returned. There is no
second ledger or automatic deduplication of external writes.

## Private bid recommendation

Use `reviewClientBid(expected, incoming, board, history, request)` alongside
the private batch comparison above. Use the same four authorised sources
and a local request. Keep the inputs and the resulting deadline within
the authenticated client. The shared morning brief receives none of them.

On a verified direct invitation only, its current board row can include
`client_bid`. Supply the authoritative active `revision_id` and `kind`,
the assigned `estimator_id` or null, the `deadline` or null, and a
`status` of pending, pricing, submitted, declined, withdrawn or unknown.
Use the exact operator identity namespace. Never derive a current version
from arrival order or from the newest-looking reference.

```js
const client_bid = {
  revision_id: "issue-2", kind: "revision", estimator_id: "estimator-1",
  deadline: {day:"2027-03-31",time:"14:00",offset:"+01:00"},
  status: "pending",
};
```

For a day only, provide `{day:"2027-03-31"}`. Repeat the six selection
fields, project, bidder, package, invitation, kind and revision on the
request. Include the independently verified team `time_zone`, a local
`proposal` of undecided, bid or decline and `reason`. Supply null for
no reason or one of capacity, timing, scope, terms, risk, location or
conflict for a proposed decline. The caller verifies the current team
settings, access and source before each comparison.

Discard a failed comparison. A missing or disputed match, unresolved
change, old version or incomplete history cannot support a bid decision.
An existing decision or another estimator's assignment suppresses the
recommendation. Recheck it at use and clear the display at the cutoff,
access expiry or a change of scope. No decision, forwarding, activity,
notification, CRM update or supplier search is performed.
