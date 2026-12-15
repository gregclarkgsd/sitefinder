# Compare a shared enquiry with the tender board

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
