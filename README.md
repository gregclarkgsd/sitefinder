# SiteFinder

Construction opportunity management for independent contractor workspaces.
Follow the [workflow design](docs/CONSTRUCTION-WORKFLOWS.md): share the
capabilities, not a tenant's trade, territory, people, priorities or software.
The legacy GSD Decorating application reads the public Considerate Constructors
Scheme marker feed for London and selected Home Counties.

## Contractor workspace (under review)

For the [new signed-in register and fictional demo](mini-crm/README.md),
use the separate workspace build. The default commands below still run the
single-company application. Verify each hosted service and its revision
separately. Do not point either application
at the other database. The [Phase 0 release hold](docs/PHASE-0-RELEASE.md)
applies before production deployment, migration or changes to scheduled jobs.
Development continues with synthetic workspaces. The [commercial launch
checklist](docs/COMMERCIAL-LAUNCH.md) tracks the CCS agreement separately.

### New business shortlist

See the [Phase 1 brief](docs/PHASE-1-BUILD-BRIEF.md) for ownership and release boundaries.
Select **Shortlist** for new projects with no SiteFinder contact logged.
Start from your review point or the last seven UK calendar days. Add
priorities by exact CCS company IDs, location, project type, stage or trade.
By default the first qualifying priority wins. Choose **Total points** to
add the points for every matching rule. Ties show the newest project first.
When configured, choose a [shared team shortlist](docs/WORKSPACE-SHORTLISTS.md).
Administrators can compare a proposed replacement or name a new team
shortlist for private operator review. Publishing is a separate step.
Use **Save view** to keep the time window and ordered priorities while you
browse other sections of this workspace. Returning to Shortlist recalculates
the results. Search text stays separate. The view lives in memory and clears
on refresh, workspace or role change, loss of access or sign-out.
After adding a priority, clear free-text search and expand
**Use these priorities with my agent**.
Review the workspace ID, period, ordered criteria and any staging revision
before copying to an authorised agent. Verify the workspace and revision
first (below). Use the JSON as arguments for `get_bd_brief`, not as a
record export. Results use current data and the signed-in user's own review
date. Nothing is sent automatically. The shortlist never moves your review point.

When no verified link exists, the drawer and workspace `get_project` give
the same CCS reference for manual correspondence lookup. Confirm mailbox,
project and bidder before relying on a match. No inbox access or send.

For a fictional new enquiry in the offline demo, choose **Admin** → **Alder
Finishes** → **Alder Mill** → **Outreach** → **Preview package enquiry** →
**Check new email**. Compare the expected sender and recipient. Change the
example review to see how an opt-out, wrong mailbox, withdrawn access or
expired review removes both addresses and the draft. The [private handoff
guide](docs/PREPARE-DAY.md#new-personal-enquiry) explains the checks and
the boundary between the demo and a live mail client.

### Check project assignments

Use **SiteFinder assignment** in the register or `tracking_assignee` on a
workspace `search_projects` call. The values are `mine`, `other`, `verify`
and `unknown`. Compare the recorded project assignment with the signed-in
account. A tracking update can concern a different field. Confirm who
owns the conversation and any promised callback separately.

Read `assignment_hold` alongside contact and package checks on each page.
Another account or an unclear assignment keeps a project out of new
outreach suggestions. A shared buyer marker can also trigger **Check other
job** within the workspace. Unknown history never gives clearance.
Opening a draft preview rechecks the project. Refresh before relying on
an existing preview because the assignment can change while it is open.

### Find a company's projects and outstanding buyer checks

In **Companies**, choose the company and its project role. Open the
project list or **Check project buyers**. Include older jobs when
checking whether someone on the team already knows the buyer.

For the same directory in a verified agent workspace, call
`list_contractors` with `portfolio_role` set to `client` or
`main_contractor`. Include `expected_workspace_id` and the verified
`expected_revision` when present. An optional `query` matches any
listed name under that role and source ID. Keep a name-only group
unconfirmed and separate from companies with an ID. Check
`projects_without_name` before claiming complete coverage.

When **Check company identity** appears, compare the name shown on
each job. Choose one listed name to review potential buyers. Changing
the name clears that research and leaves the project list unchanged.
The agent flags the same cases with `check_identity`. Compare
`listed_names`, names also used by another group in that role
(`shared_names`) and the number of unnamed projects excluded from this
ID’s portfolio (`unnamed_projects`). A shared label cannot establish
that two employers are the same.

* Read `companies` and repeat the role, query, workspace, revision and
  `task_context_digest` with `portfolio_cursor` set to `next_cursor`
  until it is null. The default contractor summary is limited to one page.
* Pass a group's `search_projects` arguments unchanged to that tool
  to see the listed projects, including held jobs. Use `check_buyers`
  for eligible projects still needing buyer checks. Null means the
  available history cannot support this check. To page either list,
  repeat the arguments with the returned `discovery_digest` and next
  `offset`. Restart on changes.
* Check each project for contact restrictions, the quote recipient and
  the actual buyer. The company counts describe the jobs. They grant
  no permission to contact people or buy data.

### Check a company without a project

In **Research → Buyer research by company**, compare all companies in
your team's research list for one trade. Select a company to inspect
its recorded findings. The overview includes results hidden by table
filters. A company with several domains requires an identity check.

Use **Compare findings since** to count findings separately for each
target title. The chosen London day is included. Earlier records stay
visible even if another person has a newer finding. Undated includes
missing, invalid and future dates. Rejections are excluded from these
counts. Open a company and expand **Review findings** to see each date.
This is a count of records. A person can appear more than once.

An agent can use `list_contractors` with `research_trade` set to one
exact package trade from the verified workspace context. Include the
workspace ID and release where applicable. Omit the other filters and
leave the default limit. Require `team_research` with every configured
company in order. Each company's `title_states` follows the order of
`titles`. Optionally supply `research_since` as YYYY-MM-DD with the trade.
Require the same date in the response and read `date_checks` in title
order. Each entry counts `before`, `since` and `undated`, or is null if
there are no retained findings. Ambiguous names have no breakdown.
Use `company_check` to
inspect one match in more detail. A reviewed finding covers a source
decision only. Verify dates, employment and buyer responsibilities,
and check existing records before proposing a lookup.

Open **Research → Check a company**. Use the exact company name and, when
known, its official domain. Narrow the table by title and decision. A matching
title is a clue. Confirm employment, job assignment and purchasing authority
separately in [Check buyer evidence](docs/BUYER-EVIDENCE.md).
Check existing records and prior provider lookups before any
authorised enrichment. A missing candidate does not prove no lookup occurred.

On a verified workspace connection, use `list_contractors` with the expected
workspace and revision plus `company_check`, for example
`{"company":"Fictional Supplies","domain":"first.test","role":"estimating"}`.
Omit the optional role for all findings, or use `qs`, `commercial`, `project`,
`procurement`, `estimating` or `other`. Omit the ordinary query. Require a
`company_check` response. An older contractor list provides no research proof.
It counts records, including separate rejected decisions, without exposing
people or source text. An ambiguous name needs a domain, and a matched firm
can have zero findings for a requested role. Treat errors as unavailable.
Check the evidence in Research before taking any action.

Expand **Before a paid lookup** to compare all findings for the match,
including rows hidden by filters. In `company_check` an optional
`"proposal":{"provider":"lusha","max_credits":2}` records the proposed
limit in that response only. Read `before_lookup.company` across roles.
Counts can overlap. A missing summary means the company history is
unresolved. Check any other domains, exclusions and previous decisions.
Confirm current CRM and provider history independently, including whether
Lemlist already used Lusha. The proposed limit is a planning input. No
pricing is retrieved, credits reserved, lookup run or change approved.
For one finding, use the [individual lookup check](docs/LOOKUP-REVIEW.md)
to review the current field, ownership, earlier attempts and account balance.

### BD manager via an agent (workspace candidate)

[Try a fictional workspace agent](docs/AGENT-DEMO.md) with
`node mcp/demo.js --brief birch viewer`. The offline demo also supports a
local stdio client. No accounts or credentials are needed.

For Claude or ChatGPT, use steps 1 and 4 for standalone discovery. Steps
2–3 are optional for authorised CRM tasks. Follow the workspace's chosen
priorities; preserve the source task list's assignee, status, order, due
date and link. Never turn SiteFinder signals into assigned tasks. If CRM
access fails, say the task list is unavailable, not empty. For a local MCP
workspace client set both `SITEFINDER_WORKSPACE_ID` and `SITEFINDER_URL`.

For SDK consumers, [openWorkspaceSession](mcp/workspace-session.js) wraps
one connected MCP client. Pass the independently verified workspace ID
and the approved full SHA for staging (omit only on unversioned servers).
Check the returned identity and role before calling `read(name, args)`.
On any failed read discard the whole briefing, including concurrent pages;
reconnect and recheck the setup before starting over. This helper does not
install itself in external chat clients or grant access to any workspace.

For an ordered briefing with contractor-specific task, tender and discovery
sections, see [Prepare a day](docs/PREPARE-DAY.md). The caller verifies its
own permissions and prepares the cards locally using the same eight tools.
Teams with a configured focus can [review unanswered calls](docs/PREPARE-DAY.md#unanswered-calls)
under **Morning brief → Tasks**. The private caller can apply the team's
intervals to checked, dated outgoing attempts.
In **Morning brief → Tenders**, [check tender intake](docs/TENDER-INTAKE.md)
before handling another copy or a revised pack. The private caller can
compare earlier deliveries against a fresh tender board.

For a combined morning review, after checking the mapping, call
`session.morningReview(references, options)`. Pass the active tasks' linked
site IDs in order (null for missing links), or undefined if no task source
is available. Only pass [] for a checked empty list. Use the verified
shortlist settings for options. Join `tasks.cards` by position when present.
In `review.new_without_contact` and `review.new_business_shortlist`,
`already_assigned` points to zero-based task positions; `research` contains
the remaining examples only. `register_total` counts the original register
matches, not the number of unassigned sites. Use the same session and
ordered references with the next shortlist cursor. Restart if the task
source, assignment or order changes. Only site references are compared,
not owners, bidders, other CRM records or commitments. Check these separately.
Raw MCP clients must perform this comparison locally on every page.

For ordinary discovery, start with `review.new_without_contact`. While
`next_offset !== null`, call `await session.nextResearchPage(references, 25)`
with the same ordered references (including undefined for no task source).
Read one page at a time. An empty `research` array can mean every row
was assigned, not that the list has ended. Later pages use search rows
(`project_name` instead of the summary's `project`); join by `site_id`.
Check `task_coverage` before describing results: only supplied links were
checked, and missing links or unavailable tasks are not proof of no owner.
Ranked pages repeat the ordinary preview. Append only the new ranked results.
Pass the latest ranked `next_cursor` once as `shortlist_cursor` to
`morningReview` with the same priorities and task references. Wait for each
page before requesting the next. A retry, skipped page or duplicate site
invalidates the session. Discard the list and start a new briefing.

For today's internal checks start with `review.daily_review.examples`,
then call `await session.nextDailyPage(references, 25)` until
`next_offset === null`. Each site keeps its due reasons and contact holds.
`task_indices` points to zero-based positions in the supplied task list:
`[0,2]` means two existing tasks reference this site, not that they are
the same tender. An empty array means no verified match in that list;
null means no list was checked. Show these signals alongside the tasks
without adding calls or replacing promised dates. Never add the totals
together. This list advances independently from research and ranking.

For task cards alone, after confirming identity and the CRM mapping, call
`session.taskCards(tasks.map(task => task.ccs_site_id ?? null))` with
the exact linked site references in task order. Keep task text, contacts
and CRM links in the caller. Join `cards[i]` to `tasks[i]`, not to a
person or bidder by name. Only distinct valid site references are sent,
25 per read. Longer lists require the same recorded import timestamp and
task context digest on every batch. A change to the visible register,
including a new hold on an earlier card, invalidates the whole list.
Refresh before acting: this does not lock the register or check CRM changes.
Unmatched cards require manual review. Never treat a card as permission
to contact anyone.

1. Call `get_workspace_context` with `{}` before sharing task IDs. Check the
   contractor name, role and workspace ID. For CRM tasks also confirm the ID
   against the intended CRM organisation's verified mapping. These systems
   have different IDs. If unsure, stop; a name alone is not a link. Carry
   that ID as `expected_workspace_id` throughout this briefing. It can
   reject a changed connection, never select or authorise a workspace.
   When the identity also returns `staging_revision`, include its full
   value as `expected_revision` on **every** subsequent call, including
   the example below. The staging brief and linked tasks require it.
   If the version changes, disappears or is rejected, discard the
   unfinished briefing, reconnect, rediscover tools and verify identity.
2. From each linked Project in the same organisation, read the exact
   `ccs_site_id` as text. Keep unlinked tasks in place for manual review.
   Never guess a match from a name, address or a CRM record ID.
3. Call `get_task_project_context` with those IDs, e.g. for an unversioned workspace:
   `{"expected_workspace_id":"20000000-0000-4000-8000-000000000001","site_ids":["site42","999999","42"]}`
   (fictional; 25 max per call). Never retry using a different workspace ID.
   Repeat the first `task_context_digest` on subsequent calls to
   `get_task_project_context`, `get_bd_brief`, `get_project` and `search_projects` in
   any order. This includes every page of a contractor portfolio, contact
   holds, quotes and buyer checks. Use the supplied search arguments; retain
   any daily or discovery digest as well. The SDK
   helper does this automatically within one session. If the server does
   not return the digest, do not combine its answer with a second read.
   A new hold can invalidate a call list even if the import date is unchanged.
   Verify that both the digest and `captured_at` are present and unchanged
   on every batch. If either changes or is missing, discard all batches.
   Results preserve order and repeats. A missing match is unresolved,
   not a reason to create a record or remove a task. Don't send task text,
   credentials or contact details. A different awarded contractor is a
   reason to verify the buyer, not proof that our quote was lost.
   If the reason is `Check project reference`, keep the original task,
   stop the lookup and ask the team to check both source records. Do not
   remove leading zeroes or try another spelling. A disputed detail or
   unavailable project history returns
   `conversation_lookup: null`; never manufacture a replacement reference.
   For each matched `results` row, look up its normalised `site_id` in
   `call_preparation_by_site`. Repeated tasks share the site checks only;
   their bidders, contacts, prices and callbacks may all differ.
   For matched tasks, `conversation_lookup_by_site[site_id]` and the
   project's `conversation_lookup` give a site reference and `manual_search`.
   The project drawer and agent use the same team instructions. Check the
   CRM and mailbox choices separately. A team can use either, both or
   neither. Register reads leave both record access fields at `not_checked`.
   Use team records and ask the owner where to check missing information.
   Verify each task's bidder, scope and original thread separately. Keep
   contact holds in place. Never build a message URL or infer a send.
   Use `other_jobs_by_site[site_id]` for a separate company section. It
   excludes the current job and disputed references and offers up to three
   examples, newest first by discovery date. The register shows these
   under **Other contractor projects** in the project drawer. For each
   matched task use `site_status` to distinguish open, closed and
   unconfirmed sites. Treat any missing status as unconfirmed.
   Pass `search_all_including_current` to `search_projects` for the full
   listing. A null section means no reliable contractor ID. Never attribute
   another project's contact or quote to this person or bidder. A zero
   count only covers this workspace's register, not the CRM.
   `get_project` returns the same checks in `call_preparation` for the
   current detail. If the evidence changed, stop and reload the list.
   `external_history: "not_checked"` always means SiteFinder has not
   verified the team's conversations. Use authorised current calls in
   the connected system, not a legacy activity import. Keep a promised
   window as given. If the deal and call disagree, report both dates and
   sources for review; do not correct a stage, reschedule or send.
   Where present, `team_questions` are internal checks for the contractor,
   not a script to send to a prospect. Do not substitute them for the
   CRM's call record or treat a buying window as a promised callback.
4. Separately ask: “Which jobs are new, which have no recorded contact,
   and which quotes need a date?” Label these as SiteFinder suggestions.

For step 4 use the signed-in workspace MCP tool `get_bd_brief` with the
same `expected_workspace_id`. It reads one
register snapshot. Report the capture time, warnings and discovery period;
without a personal review the default is seven UK calendar days. For the previous complete
UK calendar week (Monday through Sunday), use `{"new_since":"last_week"}`
in either `get_bd_brief` or `search_projects`. The rolling `"7"` window
includes today. Neither changes the personal review. An explicit
`{"new_since":"review"}` never falls back. In review mode, report
`updated_since_review` separately: already-known active sites whose source
changed or returned, latest change first. Continue with its supplied
`search_projects` arguments (`updated_since:"review"`, not `new_since`).
For other periods, `updated_in_period` uses the same window as new projects.
For an inclusive London date range use `search_projects` with
`{"updated_since":"custom","updated_from":"2026-06-01","updated_to":"2026-06-30"}`.
Both dates are required and must be through today. The register's **Updated
projects** view starts with the last 30 days. Only active projects first
seen before the window qualify. Only the latest change or return is known,
so a later update can move a project out of a past window. A missing change
date pauses the list. Viewing changes leaves your review point untouched.
For new and updated lists, retain the workspace, discovery_digest and all
filters from the supplied arguments. Change only limit and offset; advance
by the returned count. If the digest is absent, changes, or a read fails,
discard the partial list and start a fresh briefing. A review on another
device can move the boundary while you are reading.
For a custom first-seen range (`seen_from`, `seen_to` or both), start at
offset zero. Keep the returned `discovery_digest` and the verified
`expected_workspace_id` for every subsequent page. Use the same dates and
filters. A date window can include the initial import; it does not mean
all those projects are new or uncontacted.
Missing or null is unavailable, not zero. A change is not proof of a
contract award or a reason to contact someone. Marking the register
reviewed advances both personal lists. Other lists include older active jobs. Each list has a
total, up to five examples by default (`limit`: 1–10) and arguments for
`search_projects` to continue on the individual worklists. Lists overlap;
never add the totals. Use **Daily review** in the register or `daily_review`
in the brief for a distinct count of projects with dated actions or quotes
due. A project can have a quote review, a team deadline and an email
follow-up review on the same row. The register and brief show the earliest
eligible email review for that project. The earlier action is in
`sitefinder_review` (`next_action` in search), with a second date in
`additional_action` when both apply. Team deadlines take priority on a tie.
Only the reasons due by the London day belong on today's list. A later
date is still visible in the drawer.

A confirmed reply on the same project and buyer address at or after a
send cancels that email review even when recorded on a separate lead.
An unrelated bidder's reply leaves the review in place. Conflicting
project links and invalid tracking dates require review. These checks
govern the internal list only. They never send mail or change a sequence.

When the brief includes
`daily_review.search_projects`, pass those arguments unchanged to
`search_projects` with a `limit` and `offset`. Advance by the returned count
and stop at the total. Keep the verified workspace, London day and
`daily_review_digest`. For a filtered daily list, start at offset zero
without the digest, then use the digest returned for that filtered list.
If a page reports a change, discard all prior pages and restart. Do not
drop the digest to force continuation. Pages are live reads, not a frozen
snapshot. This does not check whether CRM tasks have changed. On older
builds open the two source lists and group by site within the workspace.
Keep holds visible and CRM tasks separate.

The morning brief also has a **Register catch-up** section. It covers the
whole active register since your personal review, including projects on
hold, jobs with a named owner and projects outside your shortlist.
Without a personal review it uses the last 30 UK calendar days. Opening
either list leaves your review point and saved shortlist unchanged.

If the register cannot verify the import or your personal review, refresh
before comparing projects. The source capture and any saved review must
be no later than the latest import. The register compares exact times
including database microseconds. A missing review is normal for a new
user. An invalid review cannot start a fresh 30-day window.

If a site check has an invalid date, the workspace withholds the site
contact and phone number. Check the site details again before using the
listing for buyer research. Other projects remain available.

In `get_bd_brief`, use `catch_up.arrivals` and `catch_up.changes`.
Each provides a total and `search_projects` arguments for the same
workspace and snapshot. A missing section or null count means unavailable.
Never add these counts to the selected discovery period or shortlist.
A project that first appeared in the window stays in arrivals even if its
details changed later.

For a separate research shortlist, pass optional `priorities` to
`get_bd_brief`, e.g. `[{"main_contractor_id":"42","location":"North"},{"client_id":"17"}]`
(fictional; also include the verified workspace ID). Supply only preferences
confirmed for this workspace, not guessed account IDs or CRM identifiers.
Rules can also match `project_type` (exact supplied label only),
`main_contract_stage` (tender/live) and recorded package
`trade`. Fields within a rule must all match. By default the first
matching rule wins. To add up matching rules, give every rule a whole
`points` value from 1 to 1000 and show the resulting `score` and
`contributions`. Ties use newest first. `new_business_shortlist` is a subset of
`new_without_contact` ranked before limiting; show the evidence in `matched_on`.
Null means required package data unavailable. No rules means no shortlist,
not a claim that the latest jobs are the best. Preferences are per request.
Cross-check external commitments and ownership before proposing contact.

When `new_business_shortlist.next_cursor` is present, repeat `get_bd_brief`
with the same verified workspace, discovery window and priorities, passing
that value as `shortlist_cursor`. Only the shortlist advances. Stop on null;
do not append the other lists again. A changed shortlist requires a fresh
brief. Do not save the cursor as a review marker.

Before the main award, use **Check contractor** in the register or
`search_projects` with `main_contract_stage` set to `check`. A
`tender_bidder_check` flags a difference between the listed contractor
and the firm being priced, or a recorded contractor change, including
a changed source ID behind the same name. The original invitation may
still be valid. Ask estimating
to confirm the bidder, package and buyer. Keep each price with its own
invitation and preserve every contact hold. The tender remains open.
`last_contractor_change_at` records when the importer observed a change
to the listing. It can precede `latest_source_change`. Neither gives the
appointment date. Older sources may only have the latest update. Matching
names alone cannot verify identity. The same filter also finds recorded
award conflicts.

`quote_award_checks` covers open returned quotes where the main award
names someone other than the recipient, even on older or held jobs.
It is null when package evidence is unavailable. Check `quote_status`
and `quote_award` beside linked CRM tasks: pricing is not a return and
a name discrepancy is not a lost package. Verify the buying team and
scope with estimating. Preserve all contact holds.

For multi-project calls, use the linked job's non-null `main_contractor_id`
with `search_projects` in the same verified workspace. Keep separately
verified person links in the CRM. The company drawer and `list_contractors`
show contact, review, pricing and returned-price counts on listed jobs.
They do not identify who received the price: verify `priced_for` and the
award separately. Missing package evidence gives unknown pricing counts.
The brief's `other_job`, `email_check` and `do_not_contact` are subsets of
`review`, not new tasks. **Needs review → Email checks** shows uncertain
sends and possible replies on that project. Ask the owner to verify the
original thread before any follow-up; never retry automatically. A previous
send remains in the history. A stronger block takes precedence, and a
related site alone is not evidence that the buyer replied on that site.

Use `get_project` to verify each site ID before recommending a next step.
For a briefing, pass the original `task_context_digest` and check it in the reply.
A verified workspace lookup reads the register again after loading the detail.
If you start with that lookup, keep its digest for subsequent calls. Older
versions that omit it can only provide a separate standalone lookup.
Include `expected_workspace_id` on all follow-ups: `get_project`,
`search_projects`, `list_contractors`, `list_locations` and
`sitefinder_status` (optional only for standalone lookups). Stop if any
returned `workspace_id` differs. Do not combine partial results.
Distinguish site contacts from package buyers, trade dates from completion,
and queued work from logged activity. Contact holds take priority. A task
or a quote review is not permission to call. The brief never marks a review,
changes a record, contacts a provider or sends an email. It is not available
with the legacy single-company token described below. Neither tool reads
a CRM itself. These are workspace candidates; actual Claude and ChatGPT
connections, delegated sign-in and live CRM pairing require separate tests.

## Local development (legacy)

```bash
npm install
npm run dev
```

The frontend runs at `http://127.0.0.1:5173`; the local API runs at `http://127.0.0.1:8787`.

Without Supabase environment variables the application operates in local-preview mode. For the hosted team workspace, configure:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Never expose a Supabase secret/service-role key to the frontend.

All `/api/*` routes require either a valid Supabase session belonging to an
`@gsdecorating.com` user or the server-only MCP bearer token. The browser
automatically attaches the current Supabase access token. Unauthenticated
production requests return `401`.

## Team repository workflow

GitHub is the shared source of truth:
`https://github.com/gregclarkgsd/sitefinder`. Give each laptop its own local
clone and use branches and pull requests to exchange work.

Do not let multiple laptops work from one iCloud-synchronised `.git` directory.
iCloud can sync files while Git is updating its internal database, which risks
conflicts or repository corruption. Keep working clones outside iCloud (for
example `~/Coding/sitefinder`) and use iCloud only for exported reports,
screenshots or other non-repository files.

At the start of work on each laptop:

```bash
cd ~/Coding/sitefinder
git switch main
git pull --ff-only
git status
```

Create a separate branch for each coherent change. Commit and push that branch,
then merge it through GitHub only after tests pass. Never copy a `.git`
directory between laptops, and do not delete an old laptop's clone until all of
its unpushed branches and stashes have been recovered.

## Production

The included `render.yaml` builds and serves the legacy React application and Express API as one Render web service. Do not replay the migration directory against production; the migration history and deployed functions require reconciliation.

The production Supabase project runs `sync-ccs-projects` nightly through Supabase Cron. The sync:

- records new and archived marker records;
- refreshes every eligible CCS detail record with bounded concurrency;
- pages through the complete existing project table, rather than treating rows
  after Supabase's 1,000-row response limit as new;
- fingerprints contact, address, date, closure and description fields for change detection;
- records per-run marker totals, detail totals and detail errors;
- preserves the last successful sync time for the application freshness warning.

Set the Edge Function secret `CCS_SYNC_TOKEN` to the same value stored in the
Supabase Vault secret `ccs_sync_token`; do not commit that value. In the
candidate this is for the POST importer only. The optional automatic
mirror requires a different `CCS_ATTIO_MIRROR_TOKEN` and the enable flag
on both ends. See [job separation](docs/OPERATIONAL-CRON-JOBS.md#candidate-only).

The nightly job updates SiteFinder and its outreach review queue only. Automatic
CCS-to-Attio mirroring is disabled by default so an unreviewed project cannot
enter the CRM accidentally. Keep `CCS_ATTIO_AUTO_SYNC_ENABLED` unset or set to
anything other than the exact value `true` for the approved-lead-only workflow.
Setting it to `true` is an explicit operational decision to mirror every new or
changed CCS project and should be used only after reconciling that broader CRM
model with the approved-lead handoff.

## Data source

- Marker feed: `https://ccsfilestore.blob.core.windows.net/constructionmap/live/json/sitemarkers.json`
- Detail record: `https://portal.ccscheme.org.uk/api/searchwebapi/getsiteposterdetails/{SITE_ID}/null`

Use is intended for authorised GSD Decorating employees and remains subject to CCS terms and applicable data-protection requirements.

## Legacy single-company MCP access for Codex and Claude Code

The production service exposes a read-only Streamable HTTP MCP endpoint at:

```text
https://gsd-sitefinder.onrender.com/mcp
```

The repository also includes a local stdio transport at `mcp/stdio.js`. Both
transports provide five direct SiteFinder tools:

- `search_projects`
- `get_project`
- `list_contractors`
- `list_locations`
- `sitefinder_status`

The MCP server reads through the authenticated SiteFinder API and never receives
a Supabase secret key. The hosted server stores only the SHA-256 hash of its
long random bearer credential. Do not use the bearer token in frontend code or
commit it to Git.

The hosted endpoint also publishes OAuth protected-resource metadata and uses
the Supabase OAuth 2.1 server. Claude.ai custom connectors can therefore connect
to the `/mcp` URL, sign in with an authorised `@gsdecorating.com` account and
approve the read-only connection on `/oauth/consent`. Claude Code can continue
to use the static server-only bearer token shown below.

Run its end-to-end smoke test:

```bash
npm run mcp:test
SITEFINDER_MCP_TOKEN=... npm run mcp:http:test
```

Register the hosted endpoint with Claude Code:

```bash
claude mcp add --transport http --scope user gsd-sitefinder \
  https://gsd-sitefinder.onrender.com/mcp \
  --header "Authorization: Bearer YOUR_SITEFINDER_MCP_TOKEN"
```

Then verify it with:

```bash
claude mcp get gsd-sitefinder
```

Alternatively, register the local stdio process with Codex:

```bash
codex mcp add gsd-sitefinder -- node "/absolute/path/to/gsd-sitefinder/mcp/stdio.js"
```

Or register the local stdio process with Claude Code:

```bash
claude mcp add --scope user \
  --env SITEFINDER_MCP_TOKEN=YOUR_SITEFINDER_MCP_TOKEN \
  gsd-sitefinder -- node "/absolute/path/to/gsd-sitefinder/mcp/stdio.js"
```

This first version is intentionally read-only. Saved leads, notes, lead stages
and tasks remain protected by Supabase authentication and cannot be modified
through MCP. Search results include the CCS site ID plus stable
`MainContractorId` and `ClientId` join keys. `get_project` returns the public CCS
detail record with address, dates and published contact fields.

Project search accepts start and completion date windows. SiteFinder's
completion filter includes a dedicated 3–9 month decorating window.

## Research Agent control room

The **Research Agent** tab is an operator-facing control room for the isolated
worker in `services/research-worker`. **New research run** lets an authenticated
operator select one or more contractors already present in SiteFinder, confirm
the official domain, choose approved sources and queue the reviewed request.
The browser never receives provider credentials and never starts a crawler
itself: a queued request waits for the approved local worker.

Without a signed-in cloud connection the page remains an explicitly labelled
preview. It demonstrates the company queue, live page activity, Pause/Resume,
orderly stop requests, evidence inspection and human candidate decisions
without writing to Attio.

The end-to-end company, CRM, research and Woodpecker relationship is mapped in
[`RESEARCH-AGENT-WORKFLOW.md`](./RESEARCH-AGENT-WORKFLOW.md).

The worker compiles a company-wide universe from Attio, Pipedrive, SiteFinder
contractor/client IDs and reviewed files. Cleanup decisions are mandatory:
quarantined or excluded identities are withheld before they can become normal
review candidates. Raw CRM inputs and outputs are rejected unless they live in
an explicitly configured local directory outside Git and iCloud.

Official company websites remain the evidence source. When explicitly enabled,
Apollo can add licensed business contact data for the confirmed company
hostname. Licensed email results are labelled separately and remain in human
review; they do not satisfy the stricter public-email approval gate. Reviewed
Companies House and procurement choices use the worker's existing read-only
adapters when configured.

The local operator runs `npm run queue:run` from
`services/research-worker`. It validates the approved cleanup ledger and both
CRM snapshot manifests first, conditionally claims one oldest queued run, and
publishes progress against that same run. It exits after one run rather than
remaining as an unattended daemon.

Each worker advertises the sources it can actually use from its local
credentials. A worker without an Apollo or Companies House key leaves runs
requiring that provider safely queued and may claim the oldest compatible
public-source run instead.

The production connection must preserve the same boundary:

- research runs, company tasks, source events and candidate decisions are saved;
- official source URLs and evidence remain visible to the reviewer;
- candidates require a human decision;
- approval records a review decision only. It does not authorise an Attio
  write, create a Woodpecker audience or send email.

Migration `20260728185448_add_research_agent_control_room.sql` provides the
saved read-only run, task, event and candidate-review records. All four tables
use row-level security for authenticated `@gsdecorating.com` users and publish
authorised changes through Supabase Realtime. When a saved run exists, the
control room loads it automatically; otherwise it remains visibly in preview
mode.

Migration `20260729203556_enforce_research_candidate_approval.sql` keeps the
approval gate consistent in the browser, server and database. Approval requires
an exact public work-email result that is either Pipedrive-only or absent from
both CRM snapshots, plus at least 65% evidence confidence. Unknown, conflicting,
Attio-existing and no-email states fail closed. If a later worker retry makes an
approved comparison unsafe, the database returns it to pending review.

Migration `20260730103000_add_licensed_research_email_status.sql` adds the
separate `licensed_business_email_found` evidence status without weakening that
public-email approval rule.

Research-candidate approval is not connected to the existing project Outreach
queue. The approved-lead handoff described below is a separate,
project-by-project workflow; it must not be treated as a Research Agent
writeback route.

Pause, Resume, Stop and candidate-review decisions go through authenticated
SiteFinder server routes. The browser has read-only table grants and cannot
call a privileged database function or update a research record directly.

The server-only `POST /api/research/ingest` endpoint accepts the narrow,
validated progress contract used by the enrichment worker. It requires both
the Supabase server credential and a Research Agent credential. The Research
Agent credential can be supplied as the raw token or as its SHA-256 hash:

```text
SUPABASE_SECRET_KEY
RESEARCH_AGENT_INGEST_TOKEN or RESEARCH_AGENT_INGEST_TOKEN_SHA256
```

The ingestion route accepts only bounded run/task progress, HTTPS source
events and candidate evidence. Unknown fields are rejected. These settings
must never be added to frontend variables or browser code.

Machine-generated progress rows deliberately have no human creator. Signed-in
Pause, Resume, Stop and candidate-review actions record the GSD user who made
the decision.

## Project intelligence and Attio links

SiteFinder's richer project listing is built only from data GSD already holds:
the CCS marker and detail records, SiteFinder workflow data, and the canonical
Attio record URL. Other construction products may be used as interface
references, but they are not treated as data sources and no third-party feed,
export, cookies or licence is required.

The CCS project synchronisation derives source-honest programme and sales
timing from the published start and finish dates. It classifies sector, work
type, fit-out and new-build housing only when the CCS project name or summary
contains explicit evidence; otherwise the value remains unknown.

In the disabled legacy candidate, existing mapped fields can receive the project address, postcode, map,
dates, contractor, client, site contact, CCS metrics, data-completeness score
and the exact SiteFinder project URL. SiteFinder stores Attio's canonical
record URL so users can move between the same project in either system.

## Approved lead handoff to Attio

Only a lead explicitly approved in SiteFinder is asserted into Attio's custom
Projects object, matched by the unique `CCS Site ID` attribute. SiteFinder does
not create an Attio Deal. A Deal is created later, through the normal sales
process, only when the customer sends an enquiry or invitation to price.

Before creating CRM records, `sync-approved-leads-to-attio` searches Attio for:

- an existing company by exact trustworthy email domain, falling back to an
  exact company-name check for generic email domains;
- an existing person by exact email address; and
- an existing Project by `CCS Site ID`.

Existing records are reused and linked. A company or person is created only
when no safe existing match is found; ambiguous matches are held for review.
Unreviewed CCS projects remain in SiteFinder and are never bulk-loaded into the
CRM under this handoff. The independent legacy project mirror must remain off.
The candidate requires a scoped operator and server-only configuration.
Do not configure these values on workspace staging or reuse the old shared
token. See [legacy isolation and cutover](docs/OPERATIONAL-CRON-JOBS.md#legacy-crm-bindings-candidate-only).

```text
ATTIO_WORKSPACE_ID
ATTIO_LEAD_TOKEN
ATTIO_LEAD_TOKEN_ID
ATTIO_DEFAULT_OWNER_ID
ATTIO_PROJECT_COMPANY_ATTRIBUTE    # optional explicit company relationship slug
ATTIO_PROJECT_PEOPLE_ATTRIBUTE     # optional explicit people relationship slug
```

The outreach screen presents SiteFinder's Gmail communication history alongside
the draft. Approving a draft first completes the Attio Project handoff, then
sends only when the GSD Gmail connection is active. A failed send leaves the
approved draft available to retry only when Gmail definitively rejected the
request. SiteFinder atomically moves initial and follow-up sends into `sending`
before calling Gmail. If Gmail accepted the email but SiteFinder could not
persist the result, or a network failure makes the Gmail outcome unknowable,
the lead moves to `reconciliation_required`; the function returns
`reconciliation_required: true` and keeps it non-retryable to prevent a
duplicate. Woodpecker remains separate and is used for planned bulk campaigns,
not this project-by-project workflow.

## Legacy GSD Gmail outreach · reference only

Do not follow the activation steps in Phase 0 or workspace staging. This
section describes the single-company setup, not the current state of
production mailboxes or permission to connect one. Server-only Supabase
Edge Function settings:

```text
GMAIL_CLIENT_ID
GMAIL_CLIENT_SECRET
GMAIL_PUBSUB_TOPIC
GMAIL_WEBHOOK_SECRET
GMAIL_WATCH_CRON_SECRET
FOLLOWUP_CRON_SECRET
FOLLOWUP_DISPATCH_SECRET
MAILBOX_ENCRYPTION_KEY
SITEFINDER_URL
```

Then:

1. Add the Supabase function callback URL
   `https://oihmehqrwdvajzyxvuhz.supabase.co/functions/v1/gmail-mailboxes`
   to the Google OAuth application's authorised redirect URIs.
2. Create a Google Cloud Pub/Sub push subscription for the Gmail topic. Point
   it to
   `https://oihmehqrwdvajzyxvuhz.supabase.co/functions/v1/gmail-outreach-webhook?token=GMAIL_WEBHOOK_SECRET`,
   replacing the placeholder with the configured secret.
3. Open Outreach and select **Add** under Connected GSD mailboxes. Repeat this
   OAuth flow for each authorised `@gsdecorating.com` mailbox. Each refresh
   token is encrypted independently at rest using `MAILBOX_ENCRYPTION_KEY`.
4. Production has a separate daily
   `renew-gmail-watches` target. Do not add another watch schedule, re-enable
   follow-ups or trigger sends. See [existing jobs](docs/OPERATIONAL-CRON-JOBS.md)
   and the [release hold](docs/PHASE-0-RELEASE.md#gmail-checkpoint-reconciliation).
   `connect-gmail-watch` remains a separate manual entry with a gateway JWT.

Initial messages and chasers are stored against the SiteFinder lead with Gmail
message/thread IDs. Replies, bounces and opt-outs are written to the
communication history and immediately cancel future chasers. Opt-outs also
enter the suppression list. The default sequence waits five days between
messages and stops after two follow-ups. A project's first selected sender is
retained for its complete thread and cannot be changed after the initial email.

The Gmail webhook drains every returned history page before advancing a
mailbox cursor. Each inbound Gmail message is protected by its provider message
ID, so a database failure leaves the cursor unchanged and Pub/Sub replay can
complete the work without adding duplicate communication rows. Missing or
expired Gmail history cursors are treated as reconciliation errors rather than
being silently reset. Scheduled watch and follow-up responses return
`ok: false` with per-mailbox or per-lead results when work is partial; operators
should investigate those non-success responses instead of assuming the batch
completed.
