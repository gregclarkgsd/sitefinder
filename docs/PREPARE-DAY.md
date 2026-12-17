# Prepare a day with the workspace SDK

Use [prepareDay](../mcp/prepare-day.js) inside an authorised agent. Choose
the order for this contractor. For example, a contractor without a CRM
could start with discovery and review tender signals next.

Read `day.source_coverage` before describing gaps. For each of `crm`,
`mail` and `tasks`, `practice` describes the team's settings. Treat
`unknown` as a reason to ask the team. The public workspace brief marks
all three as `record_access: "not_checked"`. An older release may omit
this section. Neither case establishes that any list is empty.

Only the private preparation step can report a checked task snapshot.
It must match the workspace, external account and user, and be current.
Report stale, denied or unavailable tasks as gaps. Even a checked empty
task list says nothing about mail or CRM history. No access state
authorises contact.

## Which tasks need attention today?

Open **Morning brief → Check task dates** under **Tasks** or **Due and
overdue**. Copy up to three columns from the selected team's open tasks.
Leave out headings, names, contact details and notes. The first column
is the team deadline and the second is the optional buyer callback.
The optional third column takes a reference such as `CCS 44`. Keep the
second column blank if the task has a site and no promised callback.
Use day/month/year or YYYY-MM-DD. Paste cells from a spreadsheet or
type one task per line with a comma between columns. Use a dash for
a missing deadline and `window` for a promise without an exact day.

| Deadline | Callback | What to check |
| --- | --- | --- |
| 14/12/2026 | 17/12/2026 | Review the internal deadline separately. Keep the later promise. |
| 15/12/2026 | window | Ask the owner to confirm the window. |
| - | 15/12/2026 | Keep the callback visible even without a task date. |

Pasting replaces the selection. A malformed row rejects the whole
selection. Filters keep the positions within the copied range, starting
at one. The same row can appear under both deadlines and callbacks.
The browser compares references only with the selected register. Confirm
that the task belongs to this workspace. Open a project to check the
assignment, queue and contact restrictions. Repeated sites remain flagged
even when another row is filtered out. Use **Compare rows** to see the
other deadlines and callbacks for that reference across all dates. The
warning shows the first other callback in list order. Check each promise
with the owner. The tasks may involve different buyers.

For a callback due today or already past, choose **Check callback** on
the relevant row. Confirm who owns this conversation, even if the project
is assigned to you. Check current phone calls linked to this buyer and
task from the start of the promised day in the team calendar. A missed
incoming call belongs under mixed or unclear records. An agreement could
be the original promise. Verify what was actually discussed before
planning a retry. The browser uses only your answers. Changing the owner
clears the activity. Closing the check, changing the filter or crossing
team midnight clears both answers.

A missing or disputed match leaves the row and its dates visible. Missing
history or conflicting site numbers disable project links across the list.
The same project checks apply to agent task context, which requires a
verified register before returning any project cards.

Closing the check or switching workspace clears the list. It cannot
verify ownership, eligibility to call, completion or the full task list.
It never updates the connected task source or the workspace.

### Check the same manual list in a private agent

Use the already authorised workspace connection and its independently
verified configuration. The private caller owns the selection and its
access checks. The following example uses fictional rows.

```js
const {day, reviewTaskList} = await preparePrivateDay(
  agent, {...config, when_unconfigured:'overview'}, {state:'unknown'}
);
const review = await reviewTaskList({
  workspace_id: config.workspace_id, role: config.role,
  text: '14/12/2026,17/12/2026,CCS 44\n-,window,CCS 46\n15/12/2026,,CCS 44'
});
```

For repeated references, each row's `overlap` counts other rows and their
callbacks. Its `first_callback` points to the first such promise in pasted
order using one-based row numbers. A null day means a window. Check all
rows for that reference, keeping each task's own dates. Matching references
alone cannot confirm a shared buyer or a project match.

Keep the selection and result inside the authorised caller. Neither is
a public tool input. The caller rechecks the same role before and after
the project reads. SiteFinder receives distinct site numbers in batches
of up to 25 with the verified workspace and snapshot. The pasted dates,
promises and row positions remain private. An invalid row rejects the list.

Use the one-based `row` to check the original spreadsheet. A repeated site
can involve different buyers. For matched projects only, `existing_task_indices`
points into a separately checked task list, starting at zero. Null means
no comparison is available. An empty array means no match in the supplied
linked tasks. Check `task_coverage` for missing links. No manual selection
updates the source coverage or removes a project from the morning brief.
Confirm the buyer, owner and all outstanding restrictions before acting.
Discard the results on any error or by `valid_until`, the earliest of
team midnight, UK register midnight and any checked task expiry.

### Read an authenticated task list

In an authorised private briefing, read the Tasks section's
`date_review` in original source order. Match the zero-based `task_index`
to the original task and its buyer card. Keep unknown coverage (null)
distinct from a verified empty list ([]). Even unlinked tasks have a
position. An overdue or undated task can have a future callback.
The callback state `check` means that the evidence needs resolving.
Respect all card restrictions, including those about the same buyer
on another job. Discard the review at `valid_until`. For a nonempty
list this is no later than midnight in the team's time zone, with
London as the fallback when the workspace has no setting.

For an undisputed callback due today or earlier, read `follow_up` on its
date row or under the private card's `callback_check`. It summarises the
conversation owner and the checked phone records linked to this task
since the start of the promised day. A pending transfer displays
`pending`. The card retains both owners and the handover status.

| Activity | What to verify |
| --- | --- |
| `unavailable` | Verify the buyer and access to current calls. |
| `none_recorded` | No linked native call in that period. Check other sources. |
| `attempt` | Outgoing voicemail or no answer. Check before retrying. |
| `conversation` | Confirm whether the discussion covered this promise. |
| `agreement` | Check the latest promised date. |
| `restricted` | Keep the contact hold and check the original restriction. |
| `verify` | Reconcile mixed results, unclear direction or an unknown outcome. |

Any linked current call in this period adds `review_existing_call` to
the buyer's checks. Imported activity and another task's calls stay
separate. Keep the original deadline and callback. Neither the manual
check nor a recorded conversation establishes completion or permission
to contact. Check the full card for all restrictions and ownership
conflicts. The private summary uses supplied records and reads no live
account. A pasted list alone contains no call evidence.

On the full workspace schema, `project_task_check` warns that a SiteFinder
project task is open (`open`) or that its completion needs checking (`verify`).
Confirm the task with the team before suggesting another reminder. Keep any
promised callback. The warning omits task text and identities and cannot
identify a buyer or prove contact. A project with this warning stays
out of the new work shortlist. The legacy synthetic overlay has no task
table. An absent warning does not establish that the team has no tasks.

Use `project_task_checks.search_projects` to find all project warnings,
including future deadlines, uncertain completions and work without dates.
`project_task_day` gives the earliest valid calendar date among confirmed
open tasks. When due, it appears as a Project task reason in `daily_review`,
even when contact is blocked. Keep a single row under Tenders if a quote
is also due. This date does not establish a buyer commitment or update
the private task list.

```js
import {prepareDay} from './mcp/prepare-day.js';

const day = await prepareDay(agent, {
  workspace_id: verifiedWorkspaceId,
  staging_revision: approvedSha, // omit for an unversioned service
  role: verifiedRole,
  order: ['discovery', 'tenders', 'tasks'],
}, {state: 'not_configured'}, {new_since: 'last_week'});
```

Read `day.sections` in order. Keep the original capture date, warnings,
daily work and site holds from `day.morning.review`. Tender entries are
internal reviews. A task, review and quote about one job may overlap.
Use `nextDailyPage()` and `nextResearchPage()` until their respective lists
end. For ranked pages supply ordered priorities in the fourth argument,
then use `nextRankedPage(latest.next_cursor)` once for each non-null cursor.
Follow the same [paging rules](../README.md#bd-manager-via-an-agent-workspace-candidate).
Discard the whole result on any failed read or change of identity or access.

## With an approved task source

The caller must independently verify the SiteFinder selection, signed-in
operator and CRM workspace pairing before reading CRM data. A role or
matching account name alone cannot identify a person. Pin the authenticated
client for the entire review. Supply a complete, permission-filtered snapshot
of relevant open tasks in source order. Do not put a CRM response, access
token or mail body in an MCP argument. These are local SDK inputs.

- Set `provider_workspace_id` and `operator_id` on the configuration.
  Use stable opaque IDs in this connection's namespace. Repeat those IDs and
  `workspace_id` on the checked source and every row. Declare the actual
  `checked_at` time and `valid_until` from the authorised source. Expired
  input gives discovery without task coverage. Expiry during a read ends it.
- Use `{state:'checked', ...binding, checked_at, valid_until, tasks}` only
  after all pages are accounted for. Only a checked empty list gives zero
  cards. Otherwise pass just a state of `not_configured`, `unavailable`,
  `denied`, `stale` or `unknown`. Do the same for inaccessible current calls
  on an individual task. Imported activity cannot substitute for those calls.
- Follow the [fictional example](../prepare-day.test.js) for the exact task
  fields and hold codes. Use null for unverified associations. Retain a
  promised day or the actual window separately from the existing due date.
  A disputed appointment requires review. Main contract and package awards
  remain separate. No evidence changes any stage or task.
- One card groups verified person IDs and combines their review reasons.
  Use each `task_index` to open the original authorised task and the matching
  `day.morning.tasks.cards` entry. Keep unlinked tasks separate. Check the
  bidder, scope and revision before displaying any price or submission date.
  Retrieve authorised names, roles, numbers, dated outcomes and quote details
  inside the source client. Never share one bidder's information with another.

The caller is responsible for source completeness, identity, freshness,
revocation and field permissions. The helper checks consistency of supplied
evidence, workspace and role. It cannot authenticate an external account,
detect a different operator with the same workspace role or establish
real provider coverage. No result grants permission to contact anyone.

## To check

Read each buyer card's `to_check` in order. Each item gives a reason, the
original task positions that raised it and one internal verification.
Show a repeated issue once and keep all the affected tasks. The private
call card retains these checks even when the selected task looks clear.
None of the checks changes a deadline, releases a hold or starts contact.

### Comparing deal fields with a call

If your CRM has separate stage and status fields, use `deal` on the task.
Keep the original values in the CRM. Map each field independently to a
subject (`main_contract` or `our_package`), an outcome (`won`, `lost`,
`expected`, `pending`, `disputed` or `unknown`) and its own evidence time
`at`. Use the team's verified field definitions. Where access or mapping
is missing, supply the relevant state instead. Never turn a likely
appointment into a confirmed win.

Use the [dealFor example and tests](../prepare-day.test.js) for the exact
private inputs. A checked deal requires a stable ID and version, a grant
for the task, buyer, site, operator and account, and the same invitation
scope as the task without mailbox details. Match the snapshot time and
cover the full review lifetime. Keep the original bidder and package
separate. A conflicting version or scope requires a fresh review.
For unavailable deals give just the source state. Use either this
comparison or the earlier `crm_award` and `call_award` fields on a task.

- Supply `project_stage` and `project_status` independently. Supply
  `latest_statement` only for a verified award statement in the latest
  linked native conversation. Use its original `record_id`, subject and
  outcome. The caller takes the date from the call itself. A missed call,
  ambiguous timestamp or imported activity cannot supply this statement.
- Use null when there was no verified statement. Show the actual
  `call_comparison` coverage, which can be `linked`, `no_statement` or
  `unavailable`. Never infer agreement from silence.
- Present the dated rows in `deal_review.evidence` alongside missing
  fields and conflicting subjects. Check an appointment with the client
  notice and a package decision with estimating. Keep the agreed callback
  even when the decision is disputed. Never promote or close a deal from
  this comparison.

The offline demo shows a fictional disputed appointment at New Wharf
Studios. Civic Exchange shows a separate quote receipt without a CRM.

## Conversation ownership

The person assigned to a project, the owner of a task and the owner of
the buyer conversation can all differ. Check the private task card's
`project_assignment.status` against the SiteFinder login, then check
`ownership.task`, `ownership.conversation` and `ownership.handover` against
the private task account. The project assignment is null for an unmatched
site. Its `tracking_updated_at` records the project tracking update, which
may have changed for reasons other than assignment. Keep any
`project_task_day` separate from the external deadline and buyer promise.
Discard and rebuild the brief when the project assignment, task status or
earliest task date changes. The manual date comparison on the project
asks for task and conversation owners separately and saves neither.
For instance, if the task is yours but a colleague still owns the
conversation, ask them to confirm the next step internally. Keep the
original task, due date and any promised callback.

Omitted `conversation_owner` evidence leaves a check on the buyer card
and prevents a default quote follow-up suggestion. A source that cannot
confirm ownership can report a state of `not_configured`, `unavailable`,
`denied`, `stale`, `unknown` or `disputed`. Never copy the task owner into
the conversation owner field just because the task is assigned.

For checked evidence, follow `ownerEvidence` in the [local test](../prepare-day.test.js).
Use the authorised snapshot for this exact task, verified person, site
reference, workspace, operator and provider account. Include the same
invitation scope without the mailbox, or null when absent. Align the
check instant and limit the whole brief to the shortest source lifetime.
Keep identifiers, names, permissions and transfer history private.

Use a conversation ID and current record version from the source.
Report a missing owner as null. A pending transfer retains the previous
owner and version until the named recipient accepts. Acceptance requires
the recipient's identity, a time at or after the request, a changed
version matching the current record and confirmation of the new owner.
Conflicting claims on the same conversation require a fresh check.
Acceptance never removes another hold. The caller must recheck the live
source before acting. This review cannot assign, accept or contact.

## Campaign stops on task cards

When a contractor has campaign accounts, include the complete account
selection in the private caller's `campaign_accounts`, even when new
campaigns are disabled. Check historical holds before suggesting a retry.
Only omit this option when no campaign comparison is being made. Omission
leaves the original task checks in place and proves nothing about campaigns.

Use the [campaignTask example](../prepare-day.test.js) for the two inputs.
The authenticated caller must check every relevant account, permission,
identity mapping and source page. Never put either input in an MCP request.

1. Pin `workspace_id`, `role`, `operator_id` and the task system's
   `provider_workspace_id` on every selection and account receipt. For
   each campaign `account_id`, supply its complete follow-up `routes`
   and independently verified `people`. Map each task `person_id` to
   exactly one account `recipient_id`. Include all relevant `campaigns`
   with campaign ID, audience revision, proposal ID and proposal revision.
   Leave an unresolved person out of the map to request an identity check.
2. On the checked task source pass `campaign_checks` for each account
   and person. Repeat both IDs and the account binding. For missing access
   give only that binding and a state of `denied`, `revoked`, `stale`,
   `unavailable`, `unknown` or `not_configured`. A checked result requires
   `authorised: true`, the task capture time, an expiry covering the task
   snapshot, a `complete` flag and an independent account suppression
   check (`clear`, `held` or `unknown`). Check suppression even with no
   matching campaigns.
3. Supply one [campaign snapshot](CAMPAIGN-REVIEW.md) per expected
   campaign in `records`. Inside each record `provider_workspace_id` is
   the campaign account. Project events, holds and readbacks to the
   selected recipient only. Include all routes. Never pass an audience's
   combined restrictions as one person's history. Read no earlier than
   the tasks and limit the task lifetime to the shortest source grant.
4. Keep each hold and its affected task positions. A running sequence,
   missing readback or unconfirmed stop pauses new suggestions across
   that buyer's jobs. Confirmed stops preserve the underlying restrictions.
   Preserve any agreed dates. The private review grants no consent to
   call or send. Review campaign approvals separately for the full audience.

When the route checks are current and complete, compare the latest
confirmed send with outgoing unanswered calls and voicemails since the
last recorded conversation. A send at the same time or later raises
`check_intervening_send` even when the campaign is now paused. Another
missed call cannot clear it. A later conversation ends that run of
attempts. Imported activity cannot start or end it. Check the sender,
job and outcome with the owner. This is a buyer-level precaution because
the message may concern another job or an earlier quote. Keep delivery,
reply and any agreed callback separate. The send time stays private.

For a manual check in **Morning brief → Review unanswered calls**, choose
the matching campaign or contact restriction in **Owner, replies and
commitments**, including **Message sent since a missed call**. Review
the original evidence with the account owner. This
form cannot inspect a campaign or change a queue.

## Call history and retries

For a checked source, optionally supply `call_records` from the authorised
client. See the [synthetic examples](../prepare-day.test.js). Each record
requires the exact workspace, provider workspace, operator, task and verified
person. Keep free text, recordings, phone numbers and prices in the source.

- Map current native phone calls to `phone_call` with both the original event
  ID and the canonical provider record ID. Keep a single writer in the CRM.
  A matching retry collapses into one entry. A different record for the same
  event or conflicting information requires reconciliation at source.
- Use `imported_activity` only for distinct archive records. Keep those rows
  separate even if dates coincide. Inaccessible current calls stay unknown
  and have no list of current results. An omitted history conveys no coverage.
- Read each task's dated outcomes and all holds on the grouped card. Check a
  missing callback or one predating the promise. Acknowledgement of a price
  calls for an internal outcome check. It proves neither appointment nor loss.
  This helper never schedules a task, writes a call or changes a deadline.

Each task's `latest_conversation` reports the newest native call with
a recorded conversation, callback agreement or price acknowledgement.
`unanswered_since` counts later no-answer and voicemail records. Where
there is no such conversation, it counts those attempts across the
supplied current records. Other outcomes still appear in the dated list.
Omit `call_records` for unknown coverage. Supply an empty array only
when the authorised history check found no entries. Unknown coverage
and inaccessible current calls give null for the count. Imported records
remain separate even when more recent. Counts never trigger a retry.

If distinct native records share a timestamp at or after the most recent
conversation, `check_call_order` asks the owner to reconcile the entries.
Both records stay visible. The count is unknown and a tie involving that
conversation leaves the latest outcome unknown too. The same rule applies
to tied attempts when no conversation is recorded. Existing deadlines and
callback promises stay in place. Check the source before planning a retry.

## Matching the register's Morning brief

A [workspace morning profile](WORKSPACE-SHORTLISTS.md#morning-brief)
appears as `workspace_morning` in the verified workspace context and
`get_bd_brief`. Check it before reading external tasks. Omit the SDK
configuration's `order` to use that profile, or set the user's explicit
order. Without either order the SDK stops by default. Provide the actual task
coverage separately. A checked CRM list conflicts with a team configured
without one. The SDK rejects it before asking for any task sites.
Use the saved shortlist's period and priorities as the fourth argument
to match a personal New work view. Browser preferences remain local.

To support first use, include `when_unconfigured: 'overview'` in the
private configuration. This is a local presentation choice. It only
applies when both orders are absent. Invalid settings still stop the
review. Existing team and personal orders keep their normal behaviour.

When `day.order_source` is `unconfigured`, the sole section is named
`overview`. A user can also select this view with `order: 'date'` in
the private configuration, in which case `day.order_source` is `caller`.
The team profile still contains its original order. In the overview,
keep `daily.examples` in chronological order and continue
with `nextDailyPage()`. Each project keeps all due reasons together.
Follow with `undated.examples` and `nextUndatedPage()` for additional
quotes needing dates. Read `tasks` separately for private deadlines
and coverage. Preserve `award_checks` and `discovery` as in the ordered
brief. Do not infer priority from an absent setting or assume a task
system is connected. Raw readers can use the same `daily_review` and
`morning_undated` lists from `get_bd_brief`.

For an ordered brief, use the section names as follows.

- Read the original grouped task cards separately from SiteFinder checks.
  Use `tasks.sitefinder` and `tenders.due` for the two parts of the same
  first daily page. Counts cover the complete feed. One part can have
  zero examples on a page even when it has outstanding work.
- Call `nextDailyPage()` until null. Group each example by
  `morning_section`, preserving all dates, holds and task indices.
- Add `tenders.undated` and call `nextUndatedPage()` until null. The raw
  MCP equivalent is `morning_undated` and its scoped search. Do not add
  the overlapping `quotes_undated` or `quotes_due` totals again.
- `morning_counts.research` covers the register before comparing external
  tasks. Use the SDK's research and already-assigned groups for review.

A changed plan or workspace invalidates the session. A failed check
requires discarding the brief, including any earlier pages.

## Reviewing original correspondence

Pass an optional `invitation` with a task only after independently confirming
its bidder, package and invitation IDs. Include the selected mailbox
(provider and opaque account ID) and tender board ID. Use null for an
unconfigured mailbox or board. Never infer these values from a subject,
recipient, company name or the first deal at this site.

`await day.correspondenceFor(task_index, read)` checks the original task,
SiteFinder snapshot, current role and evidence lifetime. It returns a manual
reference and the states of the deal, email and folder. Missing invitation
evidence gives null states. Keep existing holds. A verified match grants
no authority to send, create a draft, complete a task or record contact.

The private day review skips CRM and mail lookups unless the team has
declared each corresponding system external. Missing settings give an
unknown status and a manual reference. Folder checks remain separate.
For deals, verify and supply `crm_workspace_id` on the caller configuration,
the deal response and each match, even when the task account is also the
CRM. Older callers without that setting keep the manual reference. An
explicitly unconfigured system retains its own status.

The private [matcher](../src/correspondence.js) takes a synchronous
`read(channel)` from a trusted local client. That client checks the active
operator and account, permissions, uniqueness across tenders, original
record and current revision. Supply the complete binding on the result
and each candidate, including zero-result responses. See the
[examples and failure cases](../src/correspondence.test.js).
Never accept a URL, a user-entered assertion or a model-selected account.
Discard the review on sign-out, switch or permission change.

Only the human client can supply a presentation callback. Recheck access
and the current revision before displaying the record. Any future live
adapter must validate an original HTTPS provider destination and account
inside the authorised source. Keep private destinations there. Missing,
private, conflicting or expired evidence means manual search in the
operator's own account. No alternative mailbox is selected.

The offline demo simulates this at New Wharf Studios and Civic Exchange.
Choose Admin, open **Find correspondence**, then open the original email.
Under **Fictional mailbox access** choose the other account, revoke access
or remove the example thread. The previous message disappears. A viewer
keeps the project reference without the owner's private link.
The signed-in workspace has no live adapter and retains manual lookup.
No link or message is added to the server, MCP output or shared storage.

### New personal enquiry

The [personal enquiry check](../src/personalEnquiry.js) belongs in a trusted
human client. Replies stay in the original mail thread. Never pass an
address, message body, approval or callback to the model, the MCP server or
shared storage. No mailbox, contact or task is updated by a copy.

The caller supplies the selected operator, workspace, site, contractor,
package, buyer, mail account, expected From and To addresses and the exact
text. The current account and project must still match. The private reader
must independently verify the required owner or manager review, sender
rights, recipient, history including other jobs, outstanding promises,
campaign stops and all contact holds. Return an explicit hold or unknown
result whenever any check is unresolved. Never derive approval from a
blank register history or a site manager's name.

Each copy rechecks current access and review evidence. An older observation,
a revised message, an intervening hold or a switch of account stops the
handoff. A longer permission window cannot extend the original one. Discard
the view on sign-out, navigation, loss of access or a source change. Ask
the human to check From in their own mail client before copying. The
clipboard is outside SiteFinder and a later revocation cannot recall a copy.

Only the offline Alder Mill example supplies fictional reviewed records.
Its example selector has no authority outside the demo. No mailbox link,
compose action or live recipient source is installed in the signed-in
workspace. A verified provider trial still needs separate authorisation.

### Private human handoff from the briefing

An authorised local client can use `preparePrivateDay` once in place of
`prepareDay`. Keep the returned selector and the trusted adapter in the
human client. Never send them, the source response or a record handle to
a model. The existing agent tools and `prepareDay` expose no selector.

```js
import {preparePrivateDay} from './mcp/prepare-day.js';

const {day, selectRecord} = await preparePrivateDay(agent, config, checkedTasks);
const selection = await selectRecord(taskIndex, 'email', {
  active: () => sameAuthenticatedView(),
  read: channel => readAuthorisedRecord(channel),
  present: (record, validUntil) => displayInSource(record, validUntil),
});
```

Use the original task index. Choose one of `email`, `folder`, `deal`,
`project`, `company` or `person`. Only the requested source is read.
The synchronous callbacks belong to the authenticated provider client.
The active check must cover the current account, operator, workspace and
view. The reader must check live permissions and return the exact records
specified above. Its observation must be at least as recent as the task.
The presenter must verify the provider destination and account, honour
the supplied deadline, clear the display on revocation and return true
only if it displayed the authorised record.

Offer an open button only while `selection.state` is `verified`. In its
human click handler call `await selection.open()` once. This checks the
workspace and role again, then checks the source and revision. A second
click cannot reopen it. A fresh observation never extends the original
permission window. On a false result offer the manual reference. If a
workspace check throws, discard the entire briefing. A missing match or
inaccessible account does not imply a lack of previous correspondence.

Call `selection.discard?.()` when leaving the view. Choosing another
record cancels the previous selection, even during a workspace check.
The selector cannot send messages, create drafts or mark a task complete.
Keep every existing contact restriction in force.

### Project, company and person

Set the independently verified `crm_workspace_id` in the private
configuration. Use `day.crmRecordsFor(task_index, read)` for a task
with a confirmed invitation, buyer and authorised CRM mapping. The
team must have declared an external CRM. Otherwise use the manual
reference. This helper returns states only, alongside the reference and
the contact hold. A team without a CRM can keep using its own records.

Provide `crm_links` on the task using the same checked grant as
conversation ownership, including the verified task, operator, workspace,
source account, buyer, site and invitation without the mailbox. Record
the CRM account separately. Each member of `links` must be an exact
provider record and revision pair or null.

```js
const crm_links = {
  ...checkedTaskGrant,
  crm_workspace_id: verifiedCrmAccount,
  links: {
    project: {record_id: projectId, revision_id: projectVersion},
    company: {record_id: bidderCompanyId, revision_id: companyVersion},
    person: null,
  },
};
```

Verify the original CCS reference and the linked project. Confirm the
bidder independently of the listed contractor and use a verified buyer
record. A missing handle skips retrieval. Keep competing or incomplete
matches unresolved. Never identify a person by display name alone.

The [private matcher](../src/correspondence.js) rechecks the CRM account,
operator, role, task, person, site, board, bidder, package, invitation
and exact record revision when a human opens an item. Use canonical
site numbers here. Supply a fresh read and keep all navigation within
the authenticated source. Discard the selection after an account change
or a failed check. The shorter permission or task lifetime applies.
See [private reader examples](../src/correspondence.test.js) and
[agent checks](../prepare-day.test.js).

## Private call review

Use `await day.reviewCall(task_index, read, present)` in the authorised
source client. Keep all three inputs local. Use the original task index,
never a grouped card number. Include the verified person and invitation
on the task. To review a submission, also include its board ID on the
invitation and its independently confirmed `submission` with `quote_id`
and `revision_id` on the task. Omit unverified links.

Set `call_fields` in the private workspace configuration passed to
`prepareDay` to limit retrieval for the selected operator. For example,
an estimating team can share submission dates without sharing a price.

```js
const config = {
  ...verifiedScope,
  call_fields: {person: 'identity', submission: 'dates'},
};
const day = await prepareDay(agent, config, checkedTasks);
```

| Source | Skip lookup | Limited request | Request if authorised |
| --- | --- | --- | --- |
| Person | `none` | `identity` | `with_number` |
| Submission | `none` | `dates` | `with_price` |

With these limits the reader receives `read(kind, requestedFields)`.
Both choices are required. A skipped source receives no call. The
source must enforce its current permissions and the requested limit
before returning any fields. The card rejects a broader response.
Existing callers without this setting still use `read(kind)` and rely
on source permissions. No setting grants access. Rebuild the briefing
if the workspace, operator or limits change.

An opt-out, objection, suppression or project marked “Do not contact”
limits the person request to identity across the same verified buyer’s
tasks in this snapshot. The card skips legacy person readers in that
case. A leaver report skips the person lookup entirely because the
recorded employer and job title may be wrong. Disabled fields stay
disabled. A buyer permission check older than the task snapshot is
rejected. An email bounce alone still requires review but does not
establish a phone restriction.

The discovery section includes `bounce_check` for project delivery issues.
An attached task gets `review_project_bounce` even when a stronger block
is present. The project may involve more than one person. Confirm the
failed address with the mailbox owner before follow-up and keep existing
contact restrictions in place. Never infer a buyer opt-out from a bounce.
Related projects receive only a general review warning.

When a private card is available, show its `number_hold` to the reviewer.
Keep any promised date on record. A callback never overrides the hold.
Independently authorised quote evidence remains available. These checks
cover only the supplied records and never authorise outreach.

After a fresh workspace, task capture and role check, the synchronous
reader supplies a permission-filtered buyer record and, where applicable,
a separate submission record. See the [example](../prepare-day.test.js)
and [field requirements](../src/callCard.js). Use a direct, verified
number or null for an unverified number. For identity only, omit
`direct_number` entirely and return `direct_number_access: 'withheld'`.
Never substitute the site office number. For dates only, omit `amount`
and `currency` and return `price_access: 'withheld'`. Keep the matching
revision and scope, submission date and any verified receipt. The
presenter can use `submission_dates` even when `price` is null. For a
permitted price, retain the original decimal and currency.
A receipt must identify this buyer
and this submitted revision. Keep it separate from delivery status,
the main contract and the outcome of the package.

On the private submission record the authorised estimating reader can
include `revision_state` as `current`, `superseded` or `unknown`. Confirm
the latest issue for that exact invitation against the board. Never
assume a revision is current from a receipt or its number. An omitted value
leaves the issue unverified. A claim of `current` also needs a check at
least as recent as the task snapshot.

Show the presenter's private `revision_check.advice` with the submission.
An unknown issue adds `check_quote_revision`. A replacement adds
`superseded_quote` to the older issue. These holds apply to this private
card and suppress new quote and missed-call suggestions. Keep existing
task dates, agreed callbacks and contact holds visible. Verify the next
step with the owner. Neither the shared task list nor the receipt
contains the private revision check. In the offline demo, open Civic
Exchange as Birch's administrator and choose the superseded quote in
the fictional call card access menu to see the historical record.

The trusted synchronous presenter receives permitted fields only for
that review. Render them privately and return true on success. Keep them
out of MCP requests, model history, shared exports and logs. Clear the
display on access change or at the earliest expiry of any contributing
record, including the task snapshot. The presenter receives that
deadline in `valid_until`. Fail closed on an account switch.
The returned status carries no direct number, price or source identifiers.

The task retains buyer-wide holds, agreed callback, dated calls, separate
historical activity and opposing award evidence. Related task indices
identify other tasks for that verified person. The site listing is
separate and its bidder match is unverified.

Check `to_check` for overlapping tasks before adding a reminder. Within
one buyer and matched site, compare tasks only for the same board,
bidder, package and invitation round. Each matching group retains its
own task positions, even if two groups need the same check. Missing
links need verification. Preserve separate work and every original task.

An invitation can also have tasks for a surveyor and a commercial
manager. With an exact site, board, bidder, package and invitation match
in the authorised task list, `coordinate_buyers` asks the team to agree
who will follow up with whom. If any buyer on that invitation is unknown,
`verify_invitation_contacts` asks the team to check identities first.
Each card keeps only its own task positions, calls, restrictions and
promises. Both checks pause new review dates and retry suggestions.
On the manual form choose **Different buyers on one invitation** or
**Unverified buyer on a shared invitation**. The form has no CRM access.

If promises differ, the call card returns `check_callback` without a
suggested date. It does the same for a task with no promise when another
task for that invitation has one. Keep the original deadlines visible and
confirm the next step with the conversation owner. The manual equivalent
is **Morning brief → Review unanswered calls → Owner, replies and
commitments**. Neither path updates the task list.

When a native or imported call records an agreement but the callback
is missing or predates that call, `check_callback` withholds the timing
date. For the same verified invitation, even matching task dates need
reconciliation if a call contradicts them. Keep the original dates on
the tasks so the owner can check them against the conversation.

For another task with the same verified buyer, `coordinate_buyer_callback`
flags a missing promise on the selected task when a different task has
a callback or an unresolved agreement. Check with the owner even if the
other job is unverified. The selected card keeps its own deadline for
internal review. No date, window, bidder or call history is copied across.
Distinct jobs with their own promises keep their respective dates.
The check covers only the tasks supplied in this account snapshot.

The private presenter also receives `buyer_projects` when buyer access
and the tender board are verified. These are other sites with open tasks
linked to the same person, board and bidder in this snapshot. Each site
appears once, in original task order, with its `task_indices`. Null means
access or scope is insufficient. An empty list covers these tasks only.
Show only `open` sites as confirmed open, with `closed` and `check` kept
separate. An open site may still have `review_required` because a linked
task needs a check. Keep buyer-wide holds in place.

Use the separate company section in the register or morning review for
other projects listed against the same main contractor. Never treat that
company match as evidence of the buyer's involvement.
All actions remain internal review. No task, stage or contact history changes.

### Comparing a callback with a task and an internal review

Open a project with a verified reference. In **Jump to section**, choose
**Project follow-up** or **Quote follow-up**, then **Go** and **Compare
callback dates**. Verify the owner, buyer and scope against the conversation.
For quotations, check the package and revision against one invitation. An agreed
window stays a window. If two promises conflict, keep both and check
with the owner. Enter a precise date only when you have one. Add the
existing task date if known. The comparison uses the recorded SiteFinder
review date without changing it. It never fills in a missing date.

The panel lists scheduled project actions separately, even before a quote
exists. Check each with its owner before adding a reminder. The action
could concern a different buyer or bid. Enter the date of an existing
task only if it belongs to the conversation being reviewed.

For example, a review on 15 December can be an internal check while
the buyer expects a call on 27 January. A task dated 28 January does
not move the promise. If the callback date has passed, check what
happened and who handled it. Contact holds still apply on the day.
Closing the check or switching records clears these private entries.

Enter promised dates and CRM task dates in the contractor’s agreed team
calendar. The drawer displays the zone and updates the comparison at
local midnight. A review timestamp is converted to the team’s day for
comparison. If this differs from the register’s London date, both are
shown. A date without a time keeps its original date. Project discovery,
quote deadlines and the register’s daily worklist retain the UK calendar.

The private Tasks section and selected call card include
`callback_calendar` with the time zone, day, source and next date change
in `refresh_at`. With no team profile the existing London calendar is
labelled `register`. A known team zone uses `workspace`. The caller
compares a dated call agreement in that same zone. Do not turn a window
into a date or infer a buyer’s time zone from their employer.

Use the task section’s `valid_until` to clear and rebuild the checked
list. An earlier provider expiry still applies. If the list includes a
promise, its validity ends no later than the next team midnight. A call
card may expire earlier. Discard an interrupted read and refresh before
presenting a new comparison. No private dates are sent to SiteFinder.

In the private `prepareDay` result, `callback_check` compares the original
task with its own promise. `task_vs_callback` can be `earlier`, `later`,
`same_day` or null. A site number cannot establish the bidder, package
and revision. The agent therefore leaves `review_vs_callback` null.
For conflicting promises on the same invitation, check the original task
positions and keep each date. An elapsed promise needs an outcome check
unless a conflicting call record already requires a callback check.
When a matched site has scheduled actions, `check_project_actions` pauses
default retry and quotation review suggestions. `project_action_checks`
shows their team dates and calendar positions relative to the promise.
No position is shown for a missing, disputed or imprecise callback.
These actions stay separate from the task and never identify its buyer.
These private values stay outside workspace requests. No task, send or
new reminder is authorised.

### Quote review timing in the private call card

The authorised caller can supply an optional contractor preference in the
second argument to `prepareDay`. Use `quote_review: { workspace_id:
verifiedWorkspaceId, calendar_days: selectedInterval }` only with an
explicitly chosen positive whole calendar-day interval for this team.
Omit the preference when unknown or when the team uses working days.
Mismatched selections fail before contacting SiteFinder.

Only the private presenter for `reviewCall` receives `timing`. Always
show `task.agreed_callback`, `task.due` and `task.holds` alongside it.

- A specific callback takes precedence. Keep a window verbatim for
  confirmation with its owner. Never turn “late January” into a date.
- An existing task keeps its deadline. If it falls before the callback,
  use it for internal review only.
- With no commitment or deadline, the caller may calculate an internal
  check from the London date of a verified current submission. A receipt or
  later award does not start a new interval. Unresolved contact holds,
  a related task, missing buyer evidence or a concluded package suppress
  the calculation.

The result cannot authorise contact, create a reminder or alter an existing
task. The workspace API and model do not receive the private interval or
the calculated day. Review the original source again before any action.

### Unanswered calls

Open **Morning brief → Tasks → Review unanswered calls** in a workspace
with team focus. Check one buyer and job at a time. Enter the last attempt
in the displayed team time zone and the number of unanswered outgoing
calls, counting voicemails once. Use your team's own calendar-day intervals
and threshold. No values are preselected. Confirm ownership, restrictions,
team activity, replies and commitments in the source records first.

For example, a team might review a retry two days after one unanswered
call, then wait 21 days for a team review after two. For a last attempt
on 14 December, those dates would be 16 December and 4 January respectively.
A callback, task or hold takes priority. Close the form to clear it. Teams
without a CRM can use their own records. This working check has no access
to call sources and saves nothing.

For a private caller, set the optional `missed_call_review` in the second
argument to `prepareDay` using the selected workspace ID, positive integer
`retry_days`, `review_after` and `review_days`, and a boolean
`consider_email`. Omit this preference to retain ordinary quote timing.

- Provide current native calls with verified `direction` and the complete
  event history. Incoming and unknown attempts cannot set a review date.
  Only outgoing unanswered calls and voicemail since the last conversation
  and selected revision count. A replay counts once. Imported activities
  stay separate. An unresolved order or outcome requires a check.
- Supply `follow_up_checks` on the task with the same checked grant as
  conversation ownership, including task, invitation, person, source
  account and capture time. Supply `complete`, `replies` (clear, received
  or unknown) and `team` (clear, active or unknown). Use an inaccessible
  state if needed. Replies or team activity add holds across related tasks.
- Read `timing` only in the private presenter. Preserve the task, callback
  and restrictions. Without a commitment, a verified attempt may yield
  `retry_review` or `team_review` based on the team day of the latest
  call. Missing team time zone or coverage requires verification. With
  no qualifying attempts use ordinary quote timing in the UK calendar.
- Only the team review can suggest considering a request for email approval.
  This needs an explicit preference and a declared external mail system.
  No result approves contact, drafts a message or schedules a follow-up.

See [synthetic briefing cases](../prepare-day.test.js) for grant and
event examples.

### Compare a private tender board

Use an authenticated caller with a verified operator ID. A CRM is optional.
Select a single canonical CCS site number and a trusted board independently.
Never source those permissions from a model response.

```js
const receipt = await day.reviewTenders(siteId, boardId, readSnapshot, presentPrivately);
```

The caller rechecks the site, workspace role and briefing snapshot before
calling the local synchronous reader. The reader supplies only records the
operator may view **together**. The reader owns live source authorisation.
Every board snapshot, award and bid must carry the same six fields
`workspace_id`, `operator_id`, `role`, `board_id`, `site_id` and
`authorised: true`. A missing or foreign grant rejects the comparison.

| Record | Additional fields |
| --- | --- |
| Snapshot | UTC or offset timestamps `checked_at` and `valid_until`, nullable `award` and nonempty `rows` |
| Main contract evidence | `company`, `source` of `client_notice` or `report`, and `day` |
| Each tender entry | Verified `bidder_id`, `package_id`, `invitation_id`, plus `bidder`, `trade`, `reference` including revision, `status`, `outcome` and `day` checked |

Use calendar dates in YYYY-MM-DD form, through the London date of the
snapshot. Status is `pricing`, `submitted` or `received`. Package outcome
is `unknown`, `reported`, `disputed`, `confirmed_won` or `confirmed_lost`.
Use confirmed outcomes only for documented package decisions. Send no
prices, contact details, documents or links to this comparison.

For a submission, include `submitted_day` if verified. Only a row with
status `received` can also carry `receipt_day`. Omit unknown dates.
Neither can be later than the day checked. A receipt before submission
is inconsistent. Include `replaces` with the earlier row's full quote
reference only when replacement is explicit in the authorised record.
Both rows must be issued within the same verified bidder, package and
invitation. Never send a manual invitation label as an ID.

The private result keeps every row and its own dates. `revision_state`
can be `pricing`, `single`, `replacement`, `superseded` or `compare`.
The last means several issues remain unresolved. `replaced_by` identifies
the immediate successor when supplied. `late_receipt` flags a receipt
for the old issue after the successor's submission day. Verify which
version reached the buyer. Do not chase a superseded issue. A reference
loop, two successors for the same issue or an out-of-scope link withholds
the comparison. None of these fields changes the package outcome.

The private presenter receives `award_follow_up` when the register or
client notice gives a main award name. An unresolved or disputed name
leaves the list empty. The rows are internal checks grouped by trade
label. Compare the actual company, invitation and scope independently.
The list contains no bidder references or prices.

| State | Internal check |
| --- | --- |
| `submitted` | A matching name and trade already have an issued quote. Confirm the current version with the owner. |
| `pricing` | Check work in progress with estimating. |
| `reconcile` | Several records could apply or an old revision has a later receipt. Check the source records. |
| `decision` | Check the package evidence in its original invitation, including disputes. |
| `check_invitation` | Check the board for existing work. The supplied entries may be incomplete. |

Keep these prompts with the private comparison. They create no task,
merge no invitations and cannot establish a win or authorise an approach.

#### Return deadline and buying evidence

Each authorised tender row can include the following independent fields.
The existing `day` records when this issue and its evidence were checked.
The dates below can refer to future events. Omit unknown fields.

```js
const programme = {
  return_by: "2026-12-03",
  buying: { from: "2027-01-05", through: "2027-01-22", basis: "buyer_report" },
  trade_start: { quarter: "2027-Q2", basis: "programme" },
};
```

- Use `return_by` for a documented date by which the quotation is due.
  Check the time of day and any extension in the original invitation.
- For buying, supply a calendar day, an inclusive pair of calendar days,
  or a single quarter such as `2027-Q1` under `from`. A quarter stays a
  quarter. A second date requires the first value to be a day.
- Use `tender_document`, `buyer_written`, `buyer_report` or `team_estimate`
  for the basis of each forecast. A trade start can also cite `programme`.
  A site completion date cannot supply either forecast.
- The private result includes `timing` only for rows with timing evidence.
  `return_state` separates an open pricing deadline from a submission.
  A submission after the documented date requires an extension check.
  A receipt alone cannot establish the submission date.
  `buying_state` uses the current London day or quarter. Treat
  `return_after_buying`, `return_after_start` and `buying_after_start`
  as reasons to reconcile the records. Only disjoint dates trigger these
  warnings. Overlapping quarters leave the precise order unverified.
- A superseded issue has `timing.historical` set. Keep those dates for
  context only. Do not carry its buying assumptions into a replacement,
  another invitation, the shared morning briefing or a callback.

Only the local presenter sees the comparison. Keep the original order
for matching the reviewed rows and clear the presentation on expiry,
revocation or selection change. Return true synchronously on success.
A receipt reports only `review` or `unavailable` and denies contact.
On a failed workspace read discard the entire briefing. Do not place the
snapshot, bidder names or results in shared messages, model input or logs.
This private helper adds no MCP tool, connector or persistence.

### Team rules on private call cards

When a team has [contact rules](WORKSPACE-SHORTLISTS.md#team-contact-rules),
`prepareDay` includes `channel_review` in the day and the private call
presenter. Keep the original callback or task on record even if the phone
route is disabled. Confirm a suitable next step with the owner. A blocked
phone route cannot generate a retry date. A disabled or unknown personal
email route cannot suggest requesting email approval. Team contact rules
remain visible to members while attempts, intervals and commercial
amounts stay in the caller.

## Find gaps in the register

Use `search_projects` in a verified workspace with `import_check` set to
`any` for the full list, `discovery` for first-seen or initial import
issues, or `changes` for an update that cannot be verified. The workspace
API accepts the same filter on `/api/projects`. Leave date and contact
filters off to include every affected project.

Read `import_checks` on each matching agent result, or `ImportChecks` on
the filtered API rows. The codes are `first_seen`, `baseline`,
`last_change` and `change_order`. A missing first sighting also prevents
checking the update sequence. Do not add the two counts together.
Keep the same workspace, filters and `discovery_digest` when paging.

When first-seen dates or baseline flags are missing, `prepareDay` keeps
verified task cards, tender reviews and contact holds available. Show
`discovery_unavailable: incomplete_dates` as “Check import history”.
New work, changes, catch-up, rankings and related company totals are
unknown. Do not page research or substitute zero. Use the discovery
section’s `import_checks.search_projects` to find affected sites once
each. If only change history is incomplete, the link covers changes
and verified arrivals stay available. Refresh after any correction.

The SDK opts in with `allow_partial_discovery: true` only when the
workspace advertises `supports_partial_discovery`. Older servers and
direct brief calls without opt-in still stop on discovery gaps.
Missing contact history and invalid review requests still stop the
brief. These checks cannot prove every project was imported.

## Check a supply enquiry

Use [reviewSupply](../mcp/supply-review.js) inside the authorised private
client. This helper adds no hosted tool or connector. Select the workspace,
operator, role, CRM workspace (null without a CRM), canonical site number
and package independently. Use the same field names as
[buyer evidence](BUYER-EVIDENCE.md), omitting company and person from this
first selection. Verify that the correct enquiry and revision are current.

Pass four arguments to `reviewSupply(expected, source, selected, buyer)`.

- `expected` holds the six selection fields.
- `source` repeats those fields and supplies `complete: true`,
  `authorised: true`, `checked_at` and `valid_until` timestamps and a
  `pack` like the one below. Map company references to stable IDs in the
  same namespace as buyer evidence. Use null for unknown parties.
- Use null for both remaining inputs until a purchaser is identified.
  Then supply the independent target and original evidence snapshot for
  `reviewBuyer`. The company must match the purchaser. A supported result
  requires a current approved record, all three findings and no holds.

```js
const pack = {
  checked: "2026-12-14", valid_through: "2026-12-20", state: "current",
  designer: "studio-7", installer: "trade-4", route: "direct",
  purchaser: "client-3",
  delivery: {from: "2027-01-03", through: "2027-01-07", basis: "written", lead_days: 20}
};
```

Use UK calendar dates. Set `valid_through` to the earliest documented
validity date, or null if unknown. Use `state: "disputed"` for conflicting
records. Choose `unknown`, `installer` or `direct` for the route. Use null
for missing delivery evidence. A quarter such as `2027-Q1` or a single
day requires a null end. Use `estimate` for an unconfirmed forecast and
null for unknown lead days.

Read the internal `action` and `timing` together. The optional
`order_review` compares both delivery endpoints with the calendar lead
time. Do not treat timing as approval to buy or contact. Keep source
references and results private. Discard the result on an error, changed
source, selection change, access expiry or change of UK day.
