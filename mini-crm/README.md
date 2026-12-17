# SiteFinder workspace register

This is a separate UI entry for the workspace API. It does not replace the default Render service.
Use Node 22.13+ and run these commands from the repository root:

```sh
npm ci
npm --prefix mini-crm ci
npm --prefix mini-crm run dev -- --port 5199 --strictPort
```

Open http://127.0.0.1:5199/workspace/preview.html for the **fictional** two-workspace demo.

For a double-clickable offline copy, run `npm --prefix mini-crm run demo`.
Open `mini-crm/.local/SiteFinder.html` in a browser. No server, credentials
or network required. This uses standard components even if NexaCRM is
installed. It is separate from the signed-in build and never served by it.
Pick Admin → Alder Finishes → New yesterday → Alder Mill. Edit the team
note, close the drawer and switch to Birch Roofing → Birch Hall. Both jobs
have ID 42 but separate notes. Switch back as Viewer to read the saved
note without edit or review actions. Reload to discard all changes.
The roles are simulated, not an authentication or database test.

### Reviewing deadlines

Go to **Morning brief** and select **By date** from **Morning order**.
Project actions, open project tasks with dates and quote reviews due
today or earlier appear together. Compare the dates and check the owner
and any contact restrictions before following up. Use **Use team order**
to switch back. A new team without a saved order starts in the date view.

In **Check task dates**, try these fictional rows in the offline demo.

```text
14/12/2026,17/12/2026,CCS 44
-,window,CCS 46
15/12/2026,,CCS 44
```

Open the project from either repeated row. Alder sees Foundry Court
and Birch sees Victoria Mills. Check the existing assignment and queue
before planning another call. The dates stay in this browser until you
close the check or leave the workspace. No new tasks or links are saved.

### Choosing the right company after sign-in

When two memberships show the same name, look for **Workspace code**
under each choice. Confirm the code with the administrator before
opening a company if you are unsure. The code stays visible above the
register and appears with the company name in the project drawer.
Use **Switch workspace** to reload your current memberships.

The picker reads the existing tenant ID, name and unique slug under the
signed-in user's permissions. Only the ID selects a workspace. The slug
is a display aid and grants no access. Names are compared after Unicode,
spacing and case normalisation. This cannot distinguish every possible
lookalike. Incomplete or duplicate codes prevent selection. The offline
demo has two distinct names and does not use the signed-in picker query.

In **Connections → Compare company and person**, compare the same fictional
email and domain as each admin. Alder shows the employer link; Birch requires
manual review. A viewer has no comparison action. This offline demo makes
no provider requests. [Sandbox limits](../docs/PHASE-0-SANDBOX.md#test-contact-comparison).

In **Connections → Test inbox**, choose a package question, save it,
then simulate queue, reply and opt-out. Only the queued job shows **In queue**.
The other shows **Check other job**. The example uses one buyer across
two fictional jobs. Leaving Connections clears it. This is independent
of project drafts, the real mailbox and the contact history in the table.

**Project type** filters the exact source label in the current workspace.
Select **Type unknown** to review missing or invalid labels. The drawer shows
**Source publication** beside **First seen**. Discovery order, personal review
and new project dates still use the first import. In the demo, filter Alder
by Residential or Birch by Industrial. The newest arrival was published
earlier than the other matching project.

The optional workspace marker contract reads only `source_data.PublicationDate`
and `source_data.ProjectType` for these fields. A publication date must be
a valid YYYY-MM-DD no later than the London day of capture (today when no
capture is known). A type is an exact label of up to 80 characters starting
with a letter, with letters, combining marks, numbers, spaces, apostrophes,
ampersands, parentheses, slashes and hyphens or en dashes allowed. Leading
and trailing spaces are invalid. The word unknown is reserved. A held marker
or mismatched marker ID supplies neither field. Validation is independent
for each field. There is no fallback to detail text, visits, enrichment or
import dates. Real feed availability remains unverified.

The workspace project API omits unavailable fields. Use
`/api/projects?project_type=Residential` or `project_type=unknown`.
Workspace MCP `search_projects` takes the same case-sensitive `project_type`
filter. Search results, `get_project` and briefing cards return
`publication_date` and `project_type`, with null for missing information.
Neither filter nor publication date changes the initial baseline.

**Shortlist → Save view** remembers one period and its ordered priorities
while you navigate this workspace. Choose a period, add priorities, save,
open Companies and return to Shortlist. Results are recalculated. The view
excludes search text, draft criteria, project rows and links. **Restore view**
undoes edits, **Update view** replaces the saved settings and **Clear saved
view** resets priorities and period to their defaults. These controls work
for viewers too. They never advance the personal review or change team data.

Settings live in this open register only. Refreshing the register, leaving
the tab when it suspends the register, switching workspace, a role change,
loss of access or signing out clears them. No browser storage or provider
connection is used. In the signed-in app, the agent settings still use the
current applied priorities and period, even if edits are unsaved.

**Companies → Check project buyers** opens checked, open jobs that need
buyer verification for that company in its selected role. In the demo,
choose Alder Finishes → Companies → Greenbank Build → Check project buyers.
Tick **New jobs with no contact logged** to keep Alder Mill. A call on
Foundry Court does not count as contact on Alder Mill. Reset to leave
the company list. The demo uses site contacts; its separate illustrative
quote cards do not populate package evidence.

On refresh, both company shortcuts re-evaluate current roles and source IDs.
Name-only groups exclude jobs with reliable IDs. Name matches alone do
not confirm identity. Missing contact or package history pauses buyer checks.
For the equivalent signed-in search use `buyer_research=needs_check` with
`main_contractor_id=100` or `client_id=100` (example IDs), or workspace
MCP `search_projects` with `{"buyer_research":"needs_check","main_contractor_id":"100"}`.
Use positive decimal ID strings, not a name. Both ID filters together mean
both roles must match. Add `contact=new_uncontacted` for the narrower list.
These are read-only searches, not messages or enrichment requests.

Workspace MCP `list_contractors` groups by main contractor ID, including
previous names on that ID. A name-only match is explicitly unconfirmed.
Contact and buyer-check counts describe jobs, not named buyers or permission
to contact them. A null count means the underlying evidence is incomplete.

**Buyer research** uses sourced package evidence before site job titles.
On synthetic staging, choose Birch → Buyer research → Recheck buyer.
The recorded QS needs checking with the winning contractor. Alder must
not show Birch's QS, even though the project IDs are the same. Buyer
recorded means there is a source and no recorded contractor mismatch,
not permission to call. Both the workspace API and the search_projects
agent accept buyer_research=recorded or recheck. An award mismatch needs
a recheck even without a named buyer. Otherwise, without sourced buyer
evidence the register falls back to the listed site contact. A mismatch
or existing pricing review holds a new enquiry without counting as contact.
Check the agent's package_hold as well as the contact history.
In the fictional preview, choose Alder Finishes → Buyer research. Select
Possible buyer and open Riverside Exchange. The QS title suggests someone
to verify; the project is already queued. Switch to All research and tick
New jobs with no contact logged: Alder Mill has a general site contact,
Rosewood House has no name. Birch Roofing has only Birch Hall under the
same filter. A held, closed or unchecked site is not a prospect here.
Jobs with a scheduled team action or queued outreach are excluded from
the new, uncontacted list. An undated sent or replied status needs review;
it isn't proof of contact. A known opt-out also protects the same address
on other projects in that workspace.

**In queue** can overlap Contacted and Needs review. Try Foundry Court
in Alder or Victoria Mills in Birch: a logged call doesn't clear a pending
email. Alder's Market Yard remains **Do not contact** even in the queue.
Don't add the worklist totals together. MCP `outreach_pending` is null
when history is unavailable. Queue membership never authorises a send.

Open **Quote follow-up → Compare callback dates** to see the team time
zone and date. The comparison follows the contractor’s calendar, including
when the browser is in another time zone. Without a team profile it uses
the register’s London calendar. A dated review stays on its recorded day.
When a precise timestamp falls on a different team day, both dates appear.
The comparison updates at local midnight without moving the deadline.

In **Morning brief → Review unanswered calls**, check **Owner, replies
and commitments**. If another job has a callback for this buyer, choose
**Callback on another task for this buyer**. If the call records an
agreement but the date is absent or too early, choose **Callback missing
or older than the call**. Both choices pause retry suggestions. Check
the conversation with its owner and keep the original deadlines. This
manual check reads no external records and clears on close.

**Needs review** separates **Check other job** from **Do not contact**.
Use `contact=other_job` or `contact=do_not_contact` on the register API or
the equivalent `contact` value on `search_projects`. Both are subsets of
review, not extra leads. Unknown history pauses both filters. Only a
shared update can clarify who owns a conversation; no private mail is read.

Under **Needs review**, **Bounce checks** shows delivery problems on
this project. The same jobs also appear in **Email checks**. A recorded
send can coexist with a bounce, an unresolved reply or a contact block.
Check with the mailbox owner before any follow-up. Use `contact=bounce`
in the workspace API or agent search. When a delivery event omits the
address, a matching lead on the same project can still flag other jobs
for review without disclosing the delivery record on those jobs.

**Check other job** means a matching address has recent email or phone activity
(within 24 hours), an outstanding draft, queue entry, approval, pending
follow-up or unresolved history elsewhere in this workspace. Another
colleague's assignment or an unverified owner can also prompt this check,
including for older activity. A call can be linked by an explicit address
or a lead on the same job. Confirm whom the caller actually reached and
what was agreed. The original job keeps the call record. A pending
enquiry, failed or bounced email does not expire like a completed send.
The buyer can appear only on an email rather than a lead or site marker.
Resolve competing entries
before drafting. This job moves to Needs review, not Contacted, unless it
also has its own evidence of contact. Refresh the register to re-evaluate
the time window. Opt-outs take priority and do not expire after 24 hours.
This is a review signal, not an identity match or permission to send.
No external search, enrichment, CRM write or message is triggered.

To try it as an admin in the offline demo, open **Connections**.
Choose **Save to test inbox** and **Simulate colleague call**.
The first job shows **Call logged**. Sample Yard shows **Check other job**.
Choose **Simulate opt-out** to block both, then **Reset exercise**.

The register requires both the initial send time and a non-blank message
ID on the same lead, not a status flag or the last edit time. Separate
dated communication events still count. A scheduled date is a **Review
follow-up** task, not confirmation of sending. A missing thread, an
unconfirmed send or conflicting dates hold the lead for review. The
agent sees the same summary without mailbox identifiers.

If any project is missing contact history, **New, no contact**, **Contacted**,
**In queue**, **Due or overdue**, **Buyer research** and **Quotes to review**
pause. A dash replaces incomplete totals and cross-project contact counts
are withheld. Choose **Refresh** to retry. All projects and Needs review
stay available for inspection. The workspace API and agent can still
find projects with uncertain history using `contact=unknown`. Other contact
filters return HTTP 503 or an agent error while history is unavailable.
Never interpret a paused list as an empty worklist.

In **Morning brief → Register catch-up**, expand **Which changes to check
first** when older projects have changed. Due reviews appear first, then
quote activity, then the most recent other changes. Open a job to see
the latest change and what to check. A different main contractor listing
needs verification against the bid and award records. The site dates and
package dates can differ. Where only an update time is available, the
reason remains unknown. Use the changed projects button for the full list.

In **All projects**, select **Project contact history** to narrow the
register, including older jobs and company portfolios. Save the filters
in **My views** for this workspace selection. The same evidence is available
in the workspace API and the agent's `search_projects` tool.

In the isolated signed-in fixture, members and administrators also have
**Save for next sign-in**. Enter a name in **My views** and use this
second option to keep up to 20 views per workspace and role. Open a
private view to apply the filters and sort order to the current register.
Keep confidential text out of names and searches. The shared viewer,
offline demo and hosted application retain temporary views only.

If a different tab saves first, reload the private list before making
another change. A failed or interrupted save may already have reached
the database. Check the list before trying again. Removing a private
view requires confirmation. Removing a workspace membership clears
that person's private views in the local fixture.

| Register | Contact filter | Meaning |
|---|---|---|
| Contact unknown | `unknown` | Missing history or an unresolved record without confirmed contact. The agent reports `contact_logged: null`. Check with the team. |
| No contact logged | `no_contact_logged` | Explicitly empty project contact log and no queue entry. Includes older sites. Check existing work and other jobs separately. |
| Contacted | `contacted` | Positive project evidence, even if a hold or another pending action exists. |
| In queue | `queued` | A pending entry. This can overlap a hold or earlier contact. |

On new arrivals, **No contact logged** keeps the narrower
`new_uncontacted` research checks. Updated projects use the full history
filters. An opt-out remains in effect regardless of the history filter.
No list establishes permission to contact anyone.

### Checking incomplete import history

If the register cannot confirm arrival or update dates, open **Check
import history** in the morning brief or Projects. The list shows each
affected project once. Open the project to compare the first sighting,
publication date and latest recorded update or return. **Missing dates**
is a separate list for the site programme.

| Check | Evidence to verify |
| --- | --- |
| Check first seen | Original import date or timestamp. Invalid and future dates stay unconfirmed. |
| Check initial import status | Whether the project was already present at the first import. |
| Check last update | Most recent recorded source change or return. |
| Update before first seen | Both records, including their exact times and time zones. |

If a source supplied no change history, the whole register may appear
here. Compare the import receipts with the original source. Refresh after
the records have been checked. The list makes no edits and never marks
anything reviewed. Only confirmed arrivals count as new. Missing update
dates leave the new list available when the arrival history is complete.

### Returning after time away

Returning after a break? Tick **Since my review** alongside **New jobs
with no contact logged**. This keeps just Alder Mill in the Alder demo.
The comparison uses the exact saved import for your account in this
workspace, not a rolling month. It is only offered with complete discovery
history and a saved review. Filtering never advances that review.
For the same list via MCP include `"new_since":"review"` below.

Workspace agent equivalent: `search_projects` with
`{"buyer_research":"all","contact":"new_uncontacted"}`. Choose
`possible`, `other` or `missing` for one group; omit contact to include
already contacted and queued jobs. Add `new_since`, contractor or location
to narrow the list. A title match does not confirm package responsibility.

In **Research**, filter by quantity surveying, commercial management,
buying & procurement or other roles. Combine with a company search and
review status. The company drawer prioritises the same titles as project
search. A general surveyor is still listed but isn't assumed to be a QS.

**Since my review** is a personal catch-up list. In the demo choose
Admin → Alder Finishes → Since my review. Two new jobs, one with no
logged contact. Return to All new → Mark reviewed. That records the
whole import (including other pages); no notes, contact statuses or
other people's lists change. Switch to Birch: it still has two jobs.
The preview resets on reload. In the signed-in implementation, a
member's personal point follows their account within one workspace.
Viewers stay read-only. Start with unfiltered All projects if you
haven't set a review yet. Missing discovery or contact history,
or applying filters, prevents advancing the point in the register.

For agents, search_projects accepts `{"new_since":"review"}` optionally
with `"contact":"new_uncontacted"`. The agent cannot change the review.
Requires the [offline review overlay](../docs/PHASE-0-SECURITY.md#personal-register-reviews).

With import receipts enabled, the open register checks for new imports
and a review saved on another device during its existing 30-second access
check. A new source snapshot reloads the list automatically when no
project is open. Select **Refresh list** for a review-only change.
If editing a project, the site contact is hidden on invalidation; save
the draft before closing the drawer and the list refreshes on close.
The notice does not broadcast your personal review to the team.
Hosted 008633b has read-only receipts; automatic reload on a new receipt
is a local follow-up. No browser storage or shared team cutoff.

Open **Last import** for the time of the source snapshot, the time the
batch was recorded and the total processed before filters. These figures
are examples in the preview. In **New yesterday**, **New last week** (Monday through Sunday) or **New in last 30 days**,
compare All new, No contact logged, Contact unknown, In queue, Contacted and Needs review.
An earlier call and a later hold can put a project in both of the last two.
Do not sum the counts. For another interval, use **New, no contact** and
choose Yesterday, 7, 30, 90 days or custom dates. These views use
discovery time, not job start date or when the feed was refreshed.

In **New yesterday**, open Alder Mill (or Birch Hall). Under Outreach the
project still has no logged contact, but the same main contractor has a
call on Foundry Court (or Victoria Mills). **View all projects for this
contractor** opens that group across the full workspace. With no usable
CCS contractor ID, the button only searches by name. Site contact evidence
doesn't establish which company or individual was reached.

For an agent shortlist use `search_projects` with
`{"contact":"new_uncontacted","related_activity":true}`. Only positive
activity on a different job under the same positive numeric CCS main
contractor ID counts. No match is not proof of a new relationship.
Offline admin and viewer walkthroughs passed for both contractors. In-memory
MCP searches excluded same-name records with a different or absent ID.

For the equivalent agent search in the selected workspace, call
`search_projects` with `{"new_since":"30","contact":"new_uncontacted"}`.
Omit contact for All new, or use queued, contacted or review. Use
`new_since: "yesterday"` for the previous UK calendar day. Plain
seen_from/seen_to also search the initial import. Set exact_match to true
for a contractor or location dropdown match. Check workspace_coverage:
unknown dates and unverified history are counts across the workspace
before filtering. Missing evidence is not proof of no previous contact.

The signed-in workspace API also accepts these discovery filters. For
example, `GET /api/projects?new_since=review&contact=new_uncontacted`
returns eligible discoveries after the caller's saved import, newest first.
Combine with `contractor`, `location`, `exact_match=true`, `seen_from` and
`seen_to` (inclusive UK calendar dates). For a fixed period replace
`review` with `yesterday`, `last_week`, `7`, `30` or `90`. Invalid or repeated values
return 400. Contact history unavailable or no personal review for a
requested comparison returns 503, not an empty shortlist. The unfiltered
register remains readable. Inspect `coverage.missingDiscovery` and
`coverage.missingHistory` before concluding nothing is outstanding.

**Site finish quarter** filters by a checked open site's calendar completion
date. It does not indicate a tender outcome, package start or a callback.
Use **Finish unknown** for non-closed jobs with missing, conflicting or
unverified finishes. The 90-day list uses the same checked dates. The
quarter filter works alongside contractor, location and first seen, and
cannot advance the personal review point. Reset to see all jobs.
Workspace API: `GET /api/projects?site_finish_quarter=2027-Q2`.
Agent: `search_projects` with `{"site_finish_quarter":"2027-Q2"}`.
Use `unknown` instead of a quarter for both. No separate package date
is recorded by this filter. After building the offline demo, run
`node scripts/security/hosted/finish-preview.mjs` from the repository root
with the hosted test browser prerequisites.

For a [direct client invitation](../docs/TENDER-INTAKE.md#direct-client-invitation),
open **Morning brief → Tenders → Review client invitation**. Check the
deadline, current decision and estimator. You can prepare an internal
bid recommendation or decline reason without a CRM or project listing.
The tender owner retains the decision in the existing system.

For a materials enquiry, open a current project and choose
**[Review supply enquiry](../docs/CONSTRUCTION-WORKFLOWS.md#following-a-specification-enquiry)**.
You can start with just a package and a designer referral. Add the
installer, purchaser and delivery information as you check the records.
The review is private and clears when closed.

In a project drawer, choose **Compare tenders** and expand **Return
deadline and buying window** for each bidder or revision. Use the
documented quote deadline, the expected purchase decision and the trade
start programme independently. Select a day, range or quarter for buying
and give the source of each forecast. A report or team estimate stays
labelled. Unknown fields can stay blank.

Choose **Check awards** to see timing conflicts alongside the main award
and private package outcome. Check a possible deadline extension with
estimating. A passed window leaves the outcome open.

**Before another approach** groups the checks by trade. Compare each one
with the actual appointment and the invitation. A matching name can point
to a price already submitted or in preparation. Check with the owner
before starting more work. Several matching bids or a late receipt on an
older issue need a revision check. Each bidder retains its own evidence.

Enter the bidder, trade, optional invitation and quote reference before
the status and dates. Changing any reference clears that entry’s status,
package outcome and dates. Changing bidder or trade also clears both
references. Changing the company on a notice clears its evidence date. Closing
the comparison clears the entries. This private check creates no reminder
and cannot change a promised callback or shared register. See the
[agent workflow](../docs/PREPARE-DAY.md#return-deadline-and-buying-evidence).

**Quotes to review** lists jobs marked `quoting` and recorded package
quotes (Pricing or Returned) without a won/lost team decision. Only the
quoting stage supplies a review date. A general sales task, email date,
trade quarter or award to a different contractor cannot set one. A held
job stays in Needs review and its outbound action stays hidden. Check the
tender board for the actual return date, buyer and award. For the same
list use `GET /api/projects?quote_review=today` or workspace MCP
`search_projects` with `{"quote_review":"today"}`. Both support `overdue`,
`today`, `upcoming`, `undated`, `all` and `due` (today plus overdue).
Dates use London time. Earliest deadlines come first, undated last.
Missing history stops the filtered query; refresh before drawing conclusions.
Use this instead of `action_due_by`, which excludes held records.

Select **Overdue**, **Today**, **Upcoming** or **No date** to narrow the
quote table. Counts reflect the other filters, so you can switch between
dates without losing a contractor, main contract stage or search. Select
the same card again or **Clear date filter** to show all matching quotes.
Use **Reset** to return to all projects. A dash means history is unavailable,
not zero quotes. This is an internal review list, not permission to call.

In **Quotes to review**, filter **Quote recipient and award** by
**Different award name**. This compares a returned quote with a recorded
main award, ignoring only case and spaces. **Check contractor** is broader:
it also flags a different CCS listing even when we quoted the winner.
Check the two sources and the winner's buying team. Never automatically
change a company, mark a package won/lost or contact the winner.

For the same queue, use `GET /api/projects?quote_award=different` or
MCP `search_projects` with `{"quote_award":"different"}`. Combine with
`quote_review` for a deadline bucket. Other values are `same` (names
match, not identity proof), `pending` (returned, awaiting award),
`pricing` (not yet returned) and `unknown` (no recorded quote details).
Requires package evidence and contact history. Only open reviews are
included; a contact hold still applies.

In the signed-in synthetic pilot, Birch Hall shows Returned to Hillmere
Projects and a main contract awarded to Fenbrook Build. Confirm whether
the quote still applies. Its overdue sales task does not make the quote
overdue. Alder Mill has no quote and is absent from this list. Neither
record changes when you open the view.

**Offline table and drawer mockups only** (no live tender integration): in Quotes
to review, compare Alder's New Wharf Studios (still pricing) and Old
Library (quoted Phoenix; Westmere won the main contract). Switch to
Birch and open Civic Exchange (a separate roofing programme and named
buyer). Filter Main contract by Tender, Live, Unknown or Check contractor.
Search Westmere to find the award notice; the CCS contractor filter and
company link still refer to Phoenix. A different name prompts review,
never an automatic relink or proof that our package was lost.
New Wharf Studios and Civic Exchange both have project ID 46,
but the examples are scoped by workspace. No start quarter is guessed
from site dates. The card is illustrative, not a saved decision;
it does not edit the register, populate agent results or authorise contact.
After building the demo, run `node scripts/security/hosted/package-preview.mjs`
with the same browser prerequisites as the finish preview.

Across the register a recorded Do not contact warning also appears under
the project name and above the details in the drawer. This repeats the
existing project history status without enabling any outbound action.

Offline walkthrough, 13 Dec: as Admin and Viewer, open Quotes to review.
Alder shows Old Library overdue, New Wharf Studios today, Market Yard
upcoming with Do not contact, Station Quarter undated. Birch shows only
Civic Exchange. Open the first row and check the internal review panel.
In-memory API history and agent search with two separate fixture feeds
kept blocked quotes on hold, excluded won jobs, returned undated jobs
last and omitted private action text. These are not hosted fixtures.

The signed-in app reports unknown freshness unless the database has
workspace import receipts and the server has SITEFINDER_WORKSPACE_IMPORTS
set to enabled. Leave it off on the existing hosted environments. A receipt
is a successful batch, not proof the entire upstream catalogue was complete.
Refresh never triggers a download from CCS.

Use **Site checks needed** to find unverified sites, or ask the workspace
agent for `search_projects` with `site_check_needed: true`. Open a project
to see when its details were checked. A blank name after a check means no
name was listed. An unchecked site needs research before prospecting.
With receipts enabled, a check older than the source capture is labelled
**Recheck site**. The previous check date is retained, but the contact
is withheld from the table, drawer, People and MCP. The agent receives
previous_site_check_at. Missing from a batch does not mean closed.
The site contact is not necessarily the person buying your package.
This entry has no live sign-in or provider calls. It isn't included in the production bundle.

## UI

The standard components are the fallback. To build with the licensed NexaCRM 1.0.0
sidebar, table, cards and sheet, extract your authorised template into
`mini-crm/.local/shadcn-nextjs-nexacrm-app-template-1.0.0` or set `SF_NEXA_SOURCE`
to the absolute path of its extracted root. Run `npm --prefix mini-crm run connect:nexa`
before starting Vite or building. Never commit the template, generated vendor modules or output.
A fresh checkout without these files uses the standard UI. Provide the licensed source privately
on an authorised build host before deploying the NexaCRM version.

For the Render build, use `SF_STANDARD_UI=1 npm run build:workspace`.
The component alias and CSS scan switch together. The offline demo also
uses only standard components. Build the workspace separately from the
legacy app and compare deployed files to the matching commit.

## Walkthrough

Choose Alder Finishes → Companies → Greenbank Build → Show in project table.
In People, choose Quantity surveyor and open a person to inspect their project.
Find contact gaps returns to projects without a named site contact,
including sites still awaiting a check. Closed sites do
not count as prospects. A named site manager is not necessarily the
buyer. Research lists company-level candidates separately.
Switch workspace → Birch Roofing to see a different directory and project 42.
Collapse navigation: the header keeps the active contractor and identifies
viewers. Open a project, company or research result: the drawer names the
contractor too. On 13 Dec the offline demo showed both full fixture names
at 320, 390 and 1280px for Admin and Viewer and in all three drawer types.

On a private Mac, after the build, `node scripts/security/hosted/workspace-app.mjs`
accepts only the staging publishable key on standard input (one line) and serves the
signed-in app at http://127.0.0.1:5201/workspace/ on loopback. No passwords are
provisioned or saved. Never enter a production password or supply privileged keys.
The MCP workspace search accepts seen_from, seen_to, site_role, missing_site_contact
and contact (new_uncontacted, queued, contacted or review). No history means review.

## Signed-in entry

Run `npm run build:workspace`. On a dedicated workspace host only, configure
`SITEFINDER_ACCESS_MODE=workspace`, `SITEFINDER_WORKSPACE_UI=enabled`,
`VITE_SUPABASE_URL` (hosted project origin), `VITE_SUPABASE_PUBLISHABLE_KEY`
(modern publishable key only) and the correct `SITEFINDER_URL` at runtime.
Use `npm run start:workspace` to set both mode flags and open `/`.
The app redirects to `/workspace/`. Use a dedicated HTTPS origin, not the
legacy Render URL. No service key, provider credentials or legacy
client required. Do not point this at the single-company database. No persistent browser
login: reload requires signing in again. Access is rechecked on tab return.

When a token renews or live updates reconnect with a project drawer open,
the board and drawers are hidden
during the role check. Same session, same role: continue editing the note.
If access changes, reopen the record under the new permissions. Never rely
on unsaved notes surviving a tab switch, reload, logout or connection loss.

The [dedicated Render service](../deploy/README.md) has a synthetic history
projection, not imported CRM activity. Leave `SITEFINDER_WORKSPACE_HISTORY`
unset for basic fixtures. Outside that isolated rehearsal, only enable it on
a reviewed **full tenant schema** with complete, tenant-scoped history,
tracking, communications, leads and suppression tables.
Project timestamps use first import, not site start. New views
exclude baseline imports. Contact evidence describes logged activity, not permission to send.
Queued work remains separate. Unknown history goes to review. No write or delivery action.

“Due or overdue” includes dated team actions and enabled email follow-ups
through today in London. See the project drawer for the action type.
In the workspace API use `GET /api/projects?action_due_by=2026-07-03`
or pass `action_due_by` (YYYY-MM-DD) to MCP search_projects. Earliest
action first, unless a quote filter requests quote order. Combine with
`related_activity=true` for jobs with logged contact on another project
under the same main contractor ID in this workspace. Neither a follow-up
nor a logged call establishes permission to contact someone. Open the
fictional Alder workspace → Due or overdue → Foundry Court to review an
example. The optional isolated [history fixture](../scripts/security/hosted/README.md)
is separate from the default, empty-history hosted schema.

In Research, open a candidate and inspect the evidence. A member or admin
can confirm a decision on pending or investigating records. The existing
server and database enforce the review rules. Review is not consent to
contact or write to a CRM. If the result is unclear, reload research to
read the current decision before doing anything else. The preview stores
fictional decisions only in this tab until reload. Try approving Ella
Frost, then switch to Birch: Sid Brown is still awaiting review.

In Due or overdue, the earliest work is first. Search a site contact or
role (try “commercial manager”) and open a project to edit the team note.
The preview keeps edits in memory until reload. The signed-in app requires
the optional synthetic workspace-note.sql extension and explicit
SITEFINDER_WORKSPACE_NOTES=enabled on the server. Off on hosted staging.
Only members and admins can edit; the server compares the original text
on save. Save before switching tabs or workspaces; drafts aren't persisted.
