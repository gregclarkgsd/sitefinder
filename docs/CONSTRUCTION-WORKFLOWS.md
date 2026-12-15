# SiteFinder | Construction workflows

Design proposal for winning work, not a claim that these features are live.
The product should answer: **What changed, who owns the next step, and when
does it need attention?** A firm can start with just project discovery, a
direct enquiry or an existing price. No mandatory CRM, tender or daily order.

## Model the work, not the organisation chart

- **Project**: one site or scheme, with sourced milestones. Keep published,
  first seen, last changed, main award, start and finish dates distinct.
- **Scope of work**: whole contract, trade package, materials or service.
  Record expected buying window separately from delivery or on-site dates.
  Preserve precision (quarter versus date), source, confidence and last check.
- **Opportunity**: one scope and buying organisation, with its own team,
  owner, outcome, quote versions and next action. Multiple bidders can be
  pursuing the same contract; one organisation can buy several packages.
- **Relationship**: link people to organisations and projects with a role,
  source and date. A referrer, designer, buyer and approver can be different
  people. Keep company history distinct from contact about this job.
- **Action**: owner, due date or trigger, status, reason, authoritative system
  and stable link. Separate suggestions from assigned work and sent messages.

## Workflows a contractor can combine

| When | Shared behaviour | Company choices |
| --- | --- | --- |
| A job, referral, enquiry or invitation arrives | Match source IDs, flag possible duplicates, record first seen and show changes since last review. | Sources, area, sectors, scopes, review window. |
| Someone reviews fit | Explain why pursue, watch or decline. Unknown value is not zero. Keep package value separate from total project value. | Capacity, relationships, strategic accounts, thresholds and priority order. |
| The right person is unknown | Show verified roles, prior work, referrals and gaps across related jobs. Suggest a research step, not a blind call. | Roles by stage and scope, permitted sources and escalation route. |
| A conversation starts | Show the current owner and latest shareable outcome. If ownership conflicts, request an internal handover before chasing. | Solo owner, territory allocation, account team or shared queue. |
| A price is requested | Route scope, documents, deadline and questions to an estimator. Track acceptance, revisions and submission evidence. | Bid review, approvals, estimating tool and handover rules. |
| A quote is returned or timing changes | Record recipient, revision, review date and next decision. A promised date takes precedence over a generic reminder. | Follow-up interval, working calendar, channels and approval limits. |
| Main award changes | Flag affected bids, verify the winner and scope, then link a new opportunity if appropriate. Preserve the original quote privately. | Which packages merit further research and who takes them. |
| Work is won, lost, deferred or cancelled | Record evidence and reason. Hand over wins, set a watch trigger for deferrals and stop obsolete reminders. | Destination, handover checklist, review cadence and permitted reactivation. |

## First build: a shared next-action view

Start with **My day** in the table and the same read-only result via MCP.
Each item answers: project and scope, company, why now, last verified
activity, conversation owner, next step, due date, evidence and any hold.
Group related work by company for preparation without merging separate tasks.
Offer filters for new since review, due, waiting on team, unowned, buying
soon and award changed. Show missing information explicitly. A user advances
their own review marker deliberately, never by opening the page.

1. On setup choose work types, coverage, target roles, preferred workflows,
   owners and integrations. Offer editable examples, not one mandatory funnel.
   With no settings show unranked opportunities newest first, no automatic
   routing, contact or invented deadlines.
2. Let a manager choose the order of action groups and timing rules. Preserve
   source order within imported tasks. Only link verified external records;
   distinguish no integration, inaccessible data and an empty list.
3. Record who changed an owner, date or outcome and why. A handover stays
   pending until accepted; concurrent edits require a fresh check. Do not
   expose private correspondence just to show that another user owns a chase.
4. Use one workspace-scoped decision service for UI, agent and workers.
   Check access, suppression, ownership and freshness again before any write.
   Make retries idempotent. No template can waive isolation or contact holds.
   External writes and sends require separately enabled, authorised actions.

## Acceptance cases for the briefing and follow-ups

These are product requirements, not live integrations. Keep source assertions
with timestamps and provenance; never silently pick the newest stage.

| Evidence | What the briefing should show | What must not happen |
| --- | --- | --- |
| Expected appointment, future re-tender and a later agreed callback | Award pending; watch for revised documents, preserve the later callback | Promote to won, chase early or create two call tasks |
| Recipient acknowledges the price and expects news next year | Received, outcome unknown; suggest an internal review if undated | Treat it as no reply, a win, or a precise appointment |
| CRM says won but current conversation disputes it | Flag which award is disputed, preserve both sources and callback window | Automatically change stage, close, launch follow-ups or erase a promise |
| Colleague handling buyer, address bounced, or person has left | Show the relevant hold and route a check to the owner | Chase via an alternative channel to bypass the hold |

For a call card, separate verified direct contact details from site details,
show price and submission date, dated attempts, outcomes and open questions.
Group other jobs by verified person, not employer alone. Show company-wide
pricing separately. A transcript retry must not duplicate activity or tasks.

Automate identifying due work first. Require confirmation before campaign
creation, independently of approval to launch. Preparing a draft or selecting
a template is not authorisation to send. Do not close on silence.

## Acceptance walkthroughs

Run these independently, then switch workspaces as the same user. No priorities,
names, records, personal review markers or provider connections should carry over.

- **Groundworks firm without a CRM:** a tender arrives. The owner prioritises
  early works and prices two bidders. One loses. Both quotes remain intact;
  an award check appears, not a package loss or a forwarded price.
- **Main contractor:** a direct client invitation goes straight to bid review.
  The estimator sees the submission deadline first and can decline with a
  reason. No subcontract buyer search or prospecting email is required.
- **Supplier:** a specification enquiry precedes appointment of the installer.
  Track the designer as a referrer, then verify the purchaser and delivery
  window. Do not convert the project completion date into an order date.
- **Finishing specialist with a CRM:** a submitted quote is due for review,
  but an account manager owns the conversation. Show an internal check, not a
  second chase. If the CRM is offline, still show sourced job updates and
  mark ownership unavailable.

Measure time to an owned next step, overdue submissions, unresolved handovers,
duplicate chases and conversion by scope. Compare within a workspace, not
across unrelated trades. Do not count multiple bidders as separate project wins.

## Following a specification enquiry

Open the project drawer and choose **Review supply enquiry**. You can
also jump to **Supply enquiry**. Refresh first if the source has changed.

1. Enter the supply package and designer or referrer. Use company labels
   only. Leave the installer and buying route open while appointments are
   outstanding. Check the original specification for any amendments.
2. When the installer is appointed, check who places the order. If the
   client buys directly, choose **Separate purchaser**. Verify employment,
   project involvement and authority to buy this package independently.
3. Enter the required delivery date, range or quarter from the supply
   documents. Keep estimates labelled. For a written date or range, use
   the full lead time in calendar days. Include approvals and closures.
   Leave it blank if the source only gives working days.
4. Enter when you checked the records. Use the earliest supported
   validity date across those records. Leave it blank if unknown.
   Mark disagreements so the team can resolve them before relying on dates.
5. Choose **Review supply plan**. Read the next internal check alongside
   the timing. If the day changes, review the sources again.

For example, delivery on 3–7 January with a 20-calendar-day lead time
gives 14–18 December for planning. To meet the earliest delivery the
team needs to check the 14th. Waiting until the 18th risks missing it.
This calculation can flag time pressure while the purchaser is unknown.
It sets no contractual deadline and gives no permission to place an
order or contact anyone. Project completion never enters the calculation.

Keep the actual enquiry and evidence in the existing authorised system.
Changing the package, closing the review or switching workspaces clears
the form. [Private agent review](PREPARE-DAY.md#check-a-supply-enquiry)
uses independently selected records.

## Keeping several register filters to hand

In Projects, choose a list, narrow the results, then open **My views**.
Name the search and select **Save filters**. For example, keep one view
for yesterday's arrivals in your area and another for returned quotes
where the main award went elsewhere. Reopen either from **My views**.
Reset clears the active filters and restores the default order. The cross beside a name removes just
that saved view.

Each view reapplies its filters and sort order to the current list from
the first page. Click a column heading to sort. Hold Shift and click a
second heading to break ties. The number beside each arrow shows which
column comes first. A missing package column pauses a view
sorted by main contract or trade start until refresh or reset.
“New yesterday” follows the calendar. A date entered in First seen stays
fixed. Changing the review point changes the results of “Since my review”.
Saving or opening a view never marks a project reviewed. If required
package evidence disappears, refresh the register or reset the filters.

These personal filters live in memory for the selected workspace.
They survive a register refresh and navigation within it. Switching
workspaces, signing out, reloading the page, changing roles or losing
access clears them. They are separate from the team's shared shortlist.
Agents can apply the underlying search filters in `search_projects`.
They cannot read a person's saved names or search text from the browser.

## Researching a different main contractor

If the main award differs from the CCS listing or the firm you priced
for, open **Buyer research** in the project drawer. Check the source of
the award and use **Check buyers at award company**. The results come
from existing research in this workspace. Confirm the domain if the name
is ambiguous. Verify employment, involvement on this job and authority
to buy this package separately.

Keep the quote, correspondence and listed contractor's other projects
with the original company. A new main contractor does not settle the
trade package. Confirm any change with estimating and check existing
relationships, replies and holds before considering another approach.

For a workspace agent, read the row's `award_research` in the brief,
task context or project search. Pass its `company_check` to
`list_contractors` with `award_site_id` set to that row's canonical site
number. Include the original `task_context_digest`, workspace ID and
revision when present. A workspace SDK session reuses the current digest.
The server checks the register before and after the research read.
Discard results and refresh if the evidence changes. These counts cover
findings only. No candidate identity, provider lookup, CRM change or
permission to contact is returned.

Try **Old Library** in the fictional Alder workspace. Phoenix Projects
received the decorating price. Westmere Build appears on the main
award. The recorded staff listing does not verify who buys decorating.

## Checking several tender returns on one project

Open the project and choose **Compare tenders**. Use only records you
can review together privately. Enter a bidder, trade or scope, invitation
reference if available, quote
reference including revision, status, package outcome and date checked.
Add an entry for each further bidder or revision. Keep references distinct
within each bidder and trade. When two invitations share a label, include
their separate tender references. Leave amounts, personal data and links
in the authorised source. This manual comparison is available without a CRM.

Open **Invitation, dates and revisions** for each entry. Keep the day you
checked the record separate from submission and receipt. Leave unknown
dates blank. Give each invitation a distinct reference. If the board says
a new submission replaces an earlier one, choose the earlier issue under
**Replaces quote**. The list only includes issued quotes for that bidder,
trade and invitation. A price still in preparation cannot replace a quote.

If several issued versions remain unlinked, verify which one is current
before following up. A late receipt belongs to the version acknowledged.
Check which revision the buyer has and keep the older record for history.
Recheck links after editing a reference or removing a row. When a bidder
or trade changes, re-enter both references. Changes to the bidder, trade
or either reference clear the status, outcome and dates on that entry.

**Check awards** compares the register's main award with any additional
evidence you entered. A report alone leaves the appointment unconfirmed.
Different names require a client check, even when one record is newer.
A name match still needs verification. If the appointment names someone
else, check the winning firm's package buyer, scope and buying deadline
separately. Never forward the original quote.

Read **Before another approach** with the owner of each trade. For
example, if two bidders received groundworks quotes and the successful
bidder's name matches one of them, check that submission first. A
drainage quote for the same company stays separate. A tender round
with several possible matches needs a manual check. Use the firm's
actual records to verify company identity and whether the work is
still available.

A receipt describes delivery. Only record a documented win or loss from a
decision on that package. Check conflicting revisions with the owner.
The comparison never alters a record, starts a chase or counts project
wins. The register keeps its existing single package summary. Closing the
comparison or drawer discards the entries. The tender board remains the
record of each invitation, revision and decision. See the
[private caller equivalent](PREPARE-DAY.md#compare-a-private-tender-board).
