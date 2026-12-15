# SiteFinder | Phase 1 build brief
14 December 2026 · Proposed engineering handover · Not a deployment or permission to connect accounts

**Outcome:** A contractor returning after a month can spot the right work, find who buys it, see whether anyone is already handling it and open the right conversation. A BD user can do that in the project register or through Claude/ChatGPT without maintaining two pipelines.

The private Win Work decision paper stays outside the repo. Use [construction workflows](CONSTRUCTION-WORKFLOWS.md) for cross-contractor acceptance cases. Do not hardcode its accounts, territories, trade, software, inboxes or follow-up order. This brief supersedes the mini-CRM direction for Phase 1. Keep the table and drawers, not a second CRM.

## Scope and ownership

| Owner | What to build or use |
|---|---|
| SiteFinder | Sourced project register, change history, buyer and trade-package research, contractor portfolio, prioritisation, review state, verified links and exceptions. |
| CRM adapter (Attio first) | Companies, people, relationships, pursuits, opportunities, owners, calls, promises and tasks stay in the CRM. Prefer existing native views, fields and workflows. |
| Mail client (Gmail or Microsoft 365 Outlook) | Personal inbox, existing thread, drafts, attachments and human sends. Link out, don't ingest entire mailboxes. |
| Research providers | LinkedIn/Sales Navigator for role checks and changes; Apollo for candidate discovery; selected enrichment provider for missing work details. Check whether Lemlist already tries Lusha before ordering a second lookup. |
| Campaign provider (Lemlist first) | Approved cold campaigns, delivery, replies, stops, bounces and opt-outs. Do not add an independent SiteFinder sender. |
| Contractor's tender process | Tender records, documents, estimating, pricing review and submission. Keep original packs and prices in authorised locations. |
| User's agent | Assemble authorised, linked facts using MCP. Distinguish commitments from suggestions; do not become the writer of every action. |

## Build in this order

1. **Map the workspace.** Configure source rights, region and time zone, trades, target accounts, roles, priority rules, CRM and permitted channels. Validate tenant, user and provider workspace. No shared credentials. CRM and inbox optional. Show connected, unavailable, access denied and not configured separately. Reconcile legacy sender and CRM links before writes.
2. **Find and prioritise.** Reuse the light/dark register with company, area, first seen, published date where supplied, main stage, trade window, contact history and owner filters. Newest first by first seen; keep changed existing sites distinct. Offer since last explicit review, yesterday and custom date ranges. Never call incomplete history “untouched”. Review suggestions in a separate ranked list with match reasons.
3. **Research the missing role.** Start from a site, an existing account without a site, or a new target company. Identify who is likely to buy each package. Compare CRM, approved historic sources and project evidence. Distinguish employment, site involvement and purchasing authority. Show prior findings, age, conflicts, exclusions, provider and maximum cost before paid lookup. Approve field changes separately; protect manually verified values.
4. **Open the conversation.** Build the link-only mail handoff below first. Show owner, last shared outcome, next commitment and evidence time. Flag bounced addresses, leavers, disputes and colleagues already handling the conversation. No competing tasks or sends.
5. **Promote deliberately.** Match first; only approved qualified work enters CRM. A source listing is not a tender. Reuse one project with separate tenders for different bidders or scopes. Route genuine enquiries through the existing intake owner. Check for a previous tender and folder before creation. An addendum is not another deal. Never share one bidder's quotation with another.
6. **Prove the loop.** Verify controlled cross-provider events before automating anything. Keep campaign proposal, creation, audience, enrolment and launch as separate permissions. Use one activity writer and one follow-up owner. Block repeat chasing on reply, objection, unclear ownership or unresolved provider state.

## Email handoff: first usable version

Example project drawer and agent card, using fictional data:

> Riverside Works · Commercial package · Main award not confirmed
>
> Account owner handling · Re-tender expected mid-January · Callback agreed for end of January
>
> **Open CRM deal** · **Open original email** · **Open tender folder**
>
> Hold: do not chase before the agreed callback. No new task required.

| Control | Required behaviour |
|---|---|
| Open CRM | Open the exact authorised Project, Deal, Person or Company. Preserve the user's own CRM permissions. No search by a person's name alone. |
| Open original email | Only show a verified, authorised link for the correct account and tender. Gmail: a trusted thread permalink where available. Microsoft: the message's Outlook web link. Do not assume that Attio sync supplies these URLs. Never manufacture a thread URL from a subject, email address or CRM ID. |
| No link or no access | Open the CRM timeline or offer a safe copyable project reference to search in the user's own mailbox. Label missing, private or ambiguous history explicitly. No silent switch to a different account. Never expose another user's private link. |
| New email | Separate from reply. For an eligible reviewed recipient offer Copy address, Copy draft and optional **Compose in default mail app** using an encoded mailto link with recipient only. It may open another client. Always show expected sender and require the user to check From. Never insert pricing, attachments or confidential notes into URLs. |
| Reply | Open the original thread and let the person review recipients, quoted history, sender and attachments there. Do not create a fresh message and label it a reply. |
| Contact hold | Reading authorised records remains possible. Suppress new outreach and draft suggestions while a hold applies. SiteFinder cannot enforce restrictions inside an external mail app. Never treat clicking a link as sent, contacted or task completed. |

No SiteFinder mailbox OAuth is required for the basic link-only flow. Existing CRM/mail integrations are separately authorised. Only return scoped, validated HTTPS provider links from trusted records; hide private URLs from shared exports and logs. If no trusted permalink exists, ship the fallback instead.

### Personal mail, shared intake and campaigns

- **Individual users:** prefer [Attio's existing Gmail and Microsoft 365 sync](https://attio.com/help/reference/email-calendar/email-and-calendar-syncing) and [sharing controls](https://attio.com/help/reference/email-calendar/sharing-emails). Check automatic contact and company creation before connecting. Share an authorised outcome, not private correspondence. For Microsoft 365 only Inbox and Sent folders sync; do not infer an empty history from a moved message.
- **Shared tender intake:** discover whether the tender address is a user mailbox, alias, group, forwarded address or shared mailbox. Record the owning process and sender authority separately. Microsoft 365 shared inboxes cannot sync directly to Attio. Keep the existing intake process and link its confirmed Deal and document folder. Manual handoff is an acceptable fallback; do not enable blanket forwarding. If automation proves necessary, separately evaluate [delegated Microsoft Graph shared-folder access](https://learn.microsoft.com/en-us/graph/outlook-share-messages-folders). Use the same single-intake rule for Google Groups and aliases. Do not assume a new mailbox is required.
- **Campaign mail:** [Lemlist connects to Google and Microsoft](https://help.lemlist.com/en/articles/4536030-connect-your-email-provider-to-lemlist). Use a separately approved campaign sender. No parallel sequence for the same person. Reconcile replies, opt-outs and bounces across routes and verify stop behaviour before expanding.
- **Later only:** real mailbox draft creation, reading bodies, watches, attachments or sending require a separate decision. [Gmail metadata](https://developers.google.com/workspace/gmail/api/auth/scopes) excludes bodies; Gmail compose also permits sending. [Outlook draft creation](https://learn.microsoft.com/en-us/graph/api/user-post-messages?view=graph-rest-1.0) uses Mail.ReadWrite, not a requirement to grant Mail.Send. Never turn CRM promotion into send approval. [Gmail thread reference](https://developers.google.com/apps-script/reference/gmail/gmail-thread) and [Microsoft message webLink](https://learn.microsoft.com/en-us/graph/api/resources/message?view=graph-rest-1.0) describe possible link sources, not existing SiteFinder integrations.

## Existing workflow checks before connecting a contractor

Map current call activity, historical imports, task ownership, intake and active stage fields separately. Confirm which existing tool writes each event and what access the briefing agent actually has. A field imported from an old CRM can be in active use; an archive is not a current activity feed. Do not add another writer. If there is no CRM, keep sourced discovery available and mark external history unknown.

## Pilot acceptance and release boundary

| Test | Pass condition |
|---|---|
| Current call plus historical import and a transcript retry | One current call and one existing callback, with any older history labelled separately. If current calls are inaccessible, flag the gap rather than recommending a chase. |
| Client appointment disputed in a call | Show conflicting source and date beside the maintained fields. Preserve the callback and our separate package outcome. No automatic correction, win or close. |
| Enquiry delivered but board entry unconfirmed | Flag for the existing intake owner. Do not re-forward, infer success or create a second tender. |
| Running campaign named “draft” and a different campaign awaiting approval | Match by exact workspace and campaign ID. Separate actual provider state from approval. No enrolment or launch. Verify opt-out propagation and stopped follow-ups before expansion. |
| Two contractors, same buyer, different policies | Changing workspace drops cached cards, links and preferences. No cross-workspace record, owner or thread disclosed. |
| One Google user and one Microsoft user | Each opens the intended authorised conversation or sees the labelled fallback. Test multiple signed-in accounts, access revoked and missing thread. No email sent by SiteFinder. |
| Shared intake, forwarded copy and revised pack | One existing tender and folder reused; ambiguous cases require a human. No duplicate message activity or follow-up. |
| No CRM or no mail connected | Discovery and sourced project review still work. Unavailable CRM history is not evidence of no contact. |
| Callback promised or award contradicted | Requested callback wins over default timing. Flag a conflicting stage; never automatically close or promote. |
| Candidate already known, opted out, bounced or queued | No duplicate reveal, duplicate enrolment or alternative route around a hold. |
| Agent versus register | Same scoped evidence, freshness and hold reasons; no unsolicited writes. Replayed events do not duplicate actions. |

**Implementation checkpoint, 14 December:** The register and read-only MCP support a ranked research shortlist and manual correspondence lookup. The project drawer and linked task context share internal call checks: other-job holds, pending outreach, contractor changes, pricing versus submission, and the need to check ownership and promised callbacks. These are prompts based on SiteFinder evidence, not a live CRM comparison. The agent must keep current phone calls separate from imported history and match each commitment to the right bidder and scope outside SiteFinder. See the [agent instructions](../README.md#bd-manager-via-an-agent-workspace-candidate).

**Daily review and call preparation (staging bceca46):** The register
and `get_bd_brief.daily_review` group due internal signals by project before
limiting examples, earliest review day first. The quote date remains separate
from a team action, even when both are due. A quote on hold stays visible for
internal review only. The list pauses on incomplete history. It neither
imports nor replaces assigned CRM tasks. Node suite 208/208 and the local
workspace browser walkthrough passed for both admins and both viewer selections.

**Full agent worklist (staging 4ae71dc):** Pass the
brief's `daily_review.search_projects` arguments to the read-only search tool
with `offset` and `limit`. It checks the selected workspace and London date
and returns one row with all due reasons per site. The register API accepts
the same `daily_review=YYYY-MM-DD` date and returns the full filtered list.
Refresh after a day change or register update. Do not page through missing
history or convert a held quote into permission to call.

**Internal questions (staging 4ae71dc):** The drawer and MCP call cards
use the same prompts about tender stage, scope, submission and buying
window. A hold, pending approach or incomplete site check replaces those
prompts with an internal check. No bidder names, amounts or addresses are
interpolated. Node 22: 209 tests passed; standard workspace build passed.

**Daily review continuity (staging b8466eb):** Repeat the brief's
`daily_review_digest` on MCP daily pages. Each page checks the selected
workspace, day, source capture and ordered set of due sites, reasons and
brief summaries. A moved callback or a new hold can invalidate the list
without changing its size. Discard earlier pages and restart in that case.
No CRM tasks are created, completed or refreshed by this operation.
Node 22: 210/210 passed, including changed and missing lists for both teams.
Render confirmed daily review digests and page results for both teams.

**Ranked new business (staging b8466eb):** The agent can page beyond the
first ten matches in priority order. Each page rechecks eligibility,
workspace, London day, import and review dates, ranking rules and ordered
matches. Stop and restart if they change. Sites on hold stay excluded.
The 1,001-site fixture returned every expected ID once across 101 pages;
the same cursor on a second contractor's identical register was rejected.

**Other jobs on call cards (local follow-up):** For each distinct matched
site, show a separate register summary for the same CCS main contractor ID.
Exclude the current project. Report contact, pricing, returned quote and
review counts separately. Provide three examples at most and a scoped
search for the full listing. Missing IDs do not trigger name or client
matches. Keep same-person activity and confirmed recipients in the CRM.
Node 22: 211/211 passed, including both contractors, holds and namesakes.

**Updated since my review (local a2621da):** Compare first seen and
last changed against the user's reviewed import, preserving microseconds.
Only existing active sites changed or reactivated after review qualify.
An arrival updated again remains in the new list. The last seen timestamp,
CRM activity and a change of quote stage do not qualify. The register,
API and agent use the same rule. This is a list of affected jobs, not a
field-by-field change log. No import or review is triggered by reading it.

The local workspace importer now compares the last two accepted source
records and records only categories for the latest change. A returning site
can also carry another category. Newly available or missing details cannot
establish a change of contact or programme. Previously imported jobs may
have a date alone. The API drops stale or malformed category evidence.

The morning brief and agent show up to five examples from older changed
jobs. Due internal reviews come first by date, followed by jobs with quote
activity, then other updates. A job can already appear in Tasks or Tenders.
The agent's `catch_up.change_checks.identified` covers the whole comparison.
Use `catch_up.changes.search_projects` for the full list. A null
`latest_source_change` leaves the reason unknown. The review never
establishes a contract award, buying authority or permission to contact.
The importer extension runs only in the disconnected rehearsal. No change
categories were backfilled in the hosted service.

- Node 22: `npm test` 226 passed, including API/MCP parity for both
  memberships, the exact review boundary and missing, invalid, reversed
  or future change dates. `SF_STANDARD_UI=1 npm run build:workspace`
  passed (chunk size warning). `bash scripts/security/hosted/rehearse.sh`
  passed with a disposable PostgreSQL instance, not hosted Auth.
- `npm --prefix mini-crm run demo` then
  `node scripts/security/hosted/finish-preview.mjs` with local Chromium:
  both desktop admins and mobile viewers passed. Three Alder updates,
  one Birch update, no duplicate arrivals; marking reviewed clears
  both lists. Fictional data, local-only. Existing hosted test schemas
  without last_changed_at keep history but cannot report updates.

**Call list continuity (local b14177a):** Repeat the first
`task_context_digest` for every following batch of 25 sites. The SDK
also checks the returned digest and import timestamp to catch an older
server ignoring the new argument. A conflicting or missing digest stops
the list. Refresh before acting: this is not a lock or a CRM activity read.

**Linked task correspondence (local follow-up):** Exact matched site IDs
now return the same manual search hint as project detail, once per site
even across repeated CRM tasks. The agent still has to check the mailbox,
bidder and scope for each task. No thread, sender or contact is inferred.

**One morning briefing (local follow-up):** Linked tasks, new business
and the full worklists opened from either now share a register snapshot.
Carry the first `task_context_digest` across `get_task_project_context`,
`get_bd_brief`, `get_project` and `search_projects`, including subsequent batches.
For a workspace detail, verify the site against the full register after
loading it. Stop if the project, contact checks or register have changed.
Keep standalone details from older versions separate from the briefing.
The same check applies if a search came first. Keep the daily or discovery
digest where supplied; these check list-specific continuity separately.
If a new contact block appears between reads, start again. A fresh brief
shows the block. Do not rely on a shared import time alone. A standalone
discovery briefing needs no CRM or task IDs. This checks SiteFinder data
only; check the external task and conversation before acting.

For each contractor, keep exact task matches with the supplied tasks
through the last research page, even when all first-page jobs match.
The [SDK workflow](../README.md) advances ordinary discovery separately
from ranked results. It compares task positions locally without sending
the task list to search. No CRM means task coverage is unknown. Reject
repeated sites, inconsistent counts and changed contact holds; discard
the briefing on rollback. This requires an updated client, not a ninth
MCP tool. Raw clients must compare their own task references.

**Task overlap on daily reviews (local SDK):** Each due site shows all
matched task positions, including repeated tasks. Keep each quote check
and contact hold visible. A site match is not a bidder or scope match.
An unavailable task source stays unknown. Discard the review if a due
date or contact hold changes while paging. The SDK performs the comparison
locally. Raw MCP clients must join by verified site ID themselves.

Workspace Gmail test pairing is metadata-oriented, separate from the legacy Gmail sender. No Microsoft Graph mail connector found. Verified deep links, provider checks and live acceptance remain outstanding. Keep Phase 0 release gates, real-data approval, provider consent, external spend and commercial rights checks independent. No legacy automation changes under this brief.
