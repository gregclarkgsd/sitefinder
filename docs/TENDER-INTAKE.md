# Compare a shared enquiry with the tender board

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

A changed scope, account list, permission or source order invalidates the
comparison. A held result must stay with the intake owner. No authority to
create records, log activity, forward or contact is returned. There is no
second ledger or automatic deduplication of external writes.
