# Shared shortlists

A team can supply named research priorities. In **Shortlist**, choose **Use
team shortlist** to load the period and rules. Search text stays separate.
The named view remains available after refresh. Adjusting a rule affects
your current screen. **Save view** keeps that personal variation in memory
only. A view using a personal review needs an existing checkpoint.

An authorised agent can read `workspace_shortlists` from `get_bd_brief`.
When the user chooses one, pass that entry’s `new_since` and `priorities`
to the next brief along with the checked workspace, revision and original
task context digest. Discard stale pages and restart on a change. The
profile never grants access or clears a hold.

## Choosing how to rank projects

By default, a project appears under its first matching priority. Choose
**Total points** to count several reasons for investigating the same site.
Each rule starts at one point. Set a whole number from 1 to 1000 for
every rule. Each distinct rule contributes once if all its fields match.
Missing evidence earns no points. Sites with no match stay off this list.
The highest total comes first, then the most recently discovered site.

For example, a fictional team could use the following priorities in a
named view or in a brief request.

```json
[
  {"location": "Southwark", "points": 3},
  {"project_type": "Residential", "points": 5}
]
```

A residential scheme in Southwark scores 8. Another residential scheme
scores 5. To require both conditions, put them together in one rule.
The score sets research order only. It cannot override a contact hold,
clear an assignment, authorise a lookup or change an agreed callback.

The shortlist refers to the numbered rules. Save the view to see each
contribution in the morning brief. Agents receive `scoring: "points"`
on a weighted shortlist. Each result includes `score`, `contributions`
and the requested `ranking_facts`. The SDK checks the calculation and
order across pages. Restart from the first page when the priorities or
supporting evidence change. Omit points on every rule for ordered mode.

## Local configuration example

The optional server setting `SITEFINDER_SHORTLIST_VIEWS` accepts JSON in
workspace mode. The origin must match the operator’s configured database
origin. Use a canonical workspace UUID. Omit this setting when the team
has no agreed presets. No team inherits another team's priorities.

```json
{
  "origin": "https://example.test",
  "workspaces": [{
    "workspace_id": "20000000-0000-4000-8000-000000000001",
    "views": [{
      "name": "School projects",
      "new_since": "30",
      "priorities": [{"project_type": "Education", "location": "North"}]
    }]
  }]
}
```

Use up to eight distinct names per team and ten distinct rules per view.
Every member of that workspace, including viewers, can read the criteria.
Use only agreed team-visible source values. Never insert personal data,
tokens or customer correspondence. Invalid profiles stop startup. This is
operator-managed configuration. The staging launcher ignores this input.
Its separate, optional [fictional team profiles](../deploy/README.md#fictional-team-profiles)
contain only reviewed examples for Alder and Birch.
No hosting change, database migration or user settings write is included.

## Morning brief

Before anyone chooses a morning order, **Due and overdue** shows dated
actions and quotes together, earliest deadline first. A project appears
once with all due reasons and contact restrictions. Quotes without a
review date appear separately unless the project already has another
action due. New work remains available. Select **By date** to see this
view with any team. **Use team order** restores an existing team order.
**Clear order** returns to dates when there is no team order. These choices do
not set company policy or connect a task system.

With a selected order, **Morning brief** shows one line per project. A team action and a quote
due on the same site share one line under Tenders with both dates. A
team action due on a quote with no date stays under Tasks with a reminder
to check the quote date. The full quote register still includes both.
External tasks and the tender board require a separate check.

Use the order selector for a personal variation. It lasts for the current
board session. Reset with **Use team order**. In **Shortlist**, choose the
period and rules and select **Save view** to use them for New work. With
no saved choice the brief uses the personal review point, or seven UK
calendar days if there is no review. Opening the brief never advances it.

A workspace entry in the same operator configuration may include a
`morning` object alongside `views`. For a contractor without a CRM or
team shortlists the entire workspace entry can be

```json
{
  "workspace_id": "20000000-0000-4000-8000-000000000002",
  "views": [],
  "morning": {
    "order": ["discovery", "tenders", "tasks"],
    "task_source": "not_configured"
  }
}
```

Use each section exactly once. Choose `external` when the team uses a
separate task system, `not_configured` for no configured CRM task source
or `unknown` when undecided. This describes team practice. It cannot
establish today's access or authorise reading the source. Without a team
order the user can keep the date view or choose a personal order.
See [agent use](PREPARE-DAY.md).

Under New work, expand **Contractors to check**. The list uses exact
CCS main contractor IDs in priority order. Each firm opens the whole
matching portfolio in this workspace. A missing ID or conflicting name
requires an identity check. Logged contact and pricing totals describe
activity on projects. Verify the actual recipient on the source record.

In the agent brief, `morning_companies` shows the first matching firms
up to the requested example limit. Use `search_all_projects` on an
example to read the full register for that ID with the same briefing
snapshot. The counts precede local comparison with external tasks. Use
them for research without creating extra calls or assuming an existing
relationship. A null list means the ranked selection could not be verified.

## Contractor research preferences

In **Morning brief**, open **Team focus**. The team can narrow New work
by fit without changing rank, hiding an existing action, or dropping a
tender review. **In focus** requires a match for each configured dimension.
**Check fit** means evidence is missing with no known mismatch. **Outside
focus** identifies a mismatch and still shows any gaps. All eligible
projects remain visible until you choose a filter. Fit does not indicate a
buying decision or authorise contact.

In **Research**, use **Target titles by trade** to narrow recorded findings.
A target title is a reason to investigate. Confirm employment, involvement
in this project and purchasing authority separately. A company check still
counts earlier research across all trades and decisions before a proposed
lookup. Changing trade clears any previous lookup proposal.

The optional team-visible `focus` field sits alongside `views` and
`morning` in the operator settings. Example for a team without a CRM or
connected mailbox

```json
{
  "workspace_id": "20000000-0000-4000-8000-000000000002",
  "views": [],
  "focus": {
    "locations": ["North", "East"],
    "project_types": ["Education"],
    "contractor_ids": [],
    "packages": [
      {"trade": "Groundworks", "roles": ["Senior estimator", "Buyer"]}
    ],
    "time_zone": "Europe/Dublin",
    "crm": "not_configured",
    "mail": "not_configured"
  }
}
```

Use exact local authority names, source project types, CCS main contractor
IDs as strings and recorded package trades. An empty list leaves that
dimension open. Fill at least one. Project type is case-sensitive. Titles,
locations and trades use trimmed, case-insensitive equality. Missing package
evidence never selects a target role or substitutes a guessed trade.
Use up to 100 locations, 40 project types, 100 IDs, 20 packages and 20
titles per trade. Names must be distinct. Use a region-based time zone or
UTC. The zone records team practice. The UK register, date filters, daily
review and overdue calculations retain their existing UK day boundary.

Set each system to `external`, `not_configured` or `unknown`. These
describe team practice only. The settings grant no rights or account
access. An external task list can exist independently of a CRM. An
authorised caller must report actual access, including denied, stale and
unavailable states, separately.

Agents read `workspace_focus` from the workspace context and brief.
Use `team_fit` set to `match`, `check` or `outside` in the brief,
`prepareDay` options or project search. The brief's `research_fit.counts`
cover the eligible shortlist before this filter. The full arrivals list
and existing obligations stay intact. Use the same filter on later pages,
including both `task_context_digest` and `discovery_digest` after the
first search page. For an existing company, use the configured trade
label in `list_contractors` under `company_check.trade`. This reports
matching findings without disclosing names or source job titles.

### Keep a team list of companies to research

In **Morning brief → Team settings**, an administrator can add an
existing contractor name or type a company with no listed project.
Review the proposed team settings before passing them to the operator.
All workspace members and authorised agents can read these names. Keep
private information, personal details and account links out of the list.

The optional `focus.research_companies` array holds 1–25 distinct
names of up to 120 characters. Omit the key to remove the list.
Use at least one project criterion in team focus as before. Example
names in the Alder offline workspace are `["Kitebridge Construction",
"Northwick Build"]`. These searches leave CCS contractor IDs, project
fit and scoring unchanged. The administrator preview does not publish
the list. Existing settings work without this field.

Keep the prior settings with the corresponding server version. Older
versions that validate a fixed set of fields can reject the new key.
For an authorised rollback, restore the matching settings and server
together and check both workspace selections before reopening access.

Under **Research**, select a name in **Team companies**. Selecting
another name clears the company domain, relationship and lookup plan.
The toolbar filters still apply to the table. Agents can start with
`get_workspace_context.workspace_focus.research_companies` after
checking the workspace. Treat every name as a search term. Verify
the company and domain before relying on any finding.

### Check which target titles have evidence

In **Research**, choose **Check a company** and enter its exact name.
Resolve any domain ambiguity first. Choose one of the team's suggested
trades. **Review findings** opens the list of matching records for
that title. Select a name to inspect its source. The table filters have
no effect on these totals. Rejected records count separately and the
latest date excludes them. Counts refer to findings, which may describe
the same person more than once.

Agents can call `list_contractors` through a verified workspace session
with `{"company_check":{"company":"Kitebridge Construction","trade":"Decorating"}}`
in the Alder demo. Read the trade from the selected workspace first.
`title_checks` covers each exact configured title across the company
match, even when `role` narrows the main count. A null list means the
company needs disambiguation. A missing title or a rejection alone
does not establish a vacancy, an available contact or a reason to spend.
Check current employment, package involvement and buying authority
separately. No paid lookup or outreach is authorised by these results.

## Propose a team shortlist

In **Shortlist**, choose a period, add one to ten distinct priorities
and clear any search. Check the matching sites and their order.
Administrators can expand **Propose a team shortlist** to name a new
view or select an existing one to replace. Compare the current and
proposed criteria before choosing **Prepare shortlist proposal**.
Selecting a replacement keeps the original name and position. A team
can have up to eight views. There is no delete action here.

Only include information the whole team may see. The proposal contains
the chosen name, window, priorities, action, workspace ID and settings
fingerprint. It omits results, notes, search text and personal review
dates. A review-based shortlist uses each member's own checkpoint.
Changes to the criteria clear the prepared output. Leaving the page
clears the proposal. The demo shows only the comparison.

Use the private review command below with the selected workspace and
current configuration. A shortlist proposal changes a single named
view in the preview and preserves morning order, focus and other views.
Review the administrator's identity and authority separately. Sharing a
proposal does not publish the view.

## Preview team changes

In **Morning brief → Team settings**, a workspace administrator can set
up or replace the morning order, task source and focus. Choose a value
from this workspace or enter it manually. Use CCS identifiers for
contractors. Do not enter secrets, personal notes or contact details.
The comparison uses the administrator's selected new-work window and
shortlist. Expand the change count to see which projects moved group.
Previewing a brief leaves existing obligations, personal order and
published settings intact. Leaving the page clears the draft.

**Prepare proposal** rechecks administrator access, the selected team,
current settings, import, review state, project list and UK day. It shows
JSON for private operator review. The offline demo supports preview only.
No save, email, connector, database change or deployment occurs.

An authorised operator can inspect a proposal against an independently
selected database origin, workspace and current configuration on disk.

```sh
node scripts/review-team-settings.mjs https://first.test 20000000-0000-4000-8000-000000000001 current.json proposal.json
```

Supply the whole current shortlist configuration as current.json. Use
`--empty` in its place only when there is no configuration at all. Output
is the proposed entry for **one** workspace. A morning and focus
proposal retains all named views.
A null result means removal of the last settings for this team. Keep
other entries intact. Never replace the whole configuration with this
output. A different selection or stale version requires fresh review.
The fingerprint detects changes and provides no proof of identity or
authority. Verify the requesting administrator independently and obtain
separate release approval before any application.

### Prepare the complete configuration privately

After reviewing the single entry, the operator can prepare the full
`SITEFINDER_SHORTLIST_VIEWS` value and its original for rollback.
Keep all files outside the repository and sync folders. They contain
settings for every team and must stay with the authorised operator.
Never give another team the package. Neither command connects to
the service or publishes the change.

Use the same origin, workspace and original proposal as above. The
following example assumes a private local working directory. Keep
the printed fingerprint separately with the review decision.

```sh
origin=https://first.test
team=20000000-0000-4000-8000-000000000001
tool=/absolute/path/to/sitefinder/scripts/prepare-team-settings.mjs
pin=$(node "$tool" prepare "$origin" "$team" current.json proposal.json review-1)
printf '%s\n' "$pin"
```

The command creates a new private directory. It refuses to overwrite
an earlier package. `before.json` retains the exact original input.
`after.json` is the complete candidate. Recheck the selected team and
its named views. When a side has no configuration the corresponding
file is an empty `.unset` marker. That means the setting is absent.
Never use the marker as a JSON value.

Before a separately approved release, compare an independently
obtained fresh copy of the entire current setting against the original.
If a later rollback is approved, compare a fresh copy with the candidate
instead. Use `--empty` in the current-file position only for a confirmed
absent setting. Do not substitute the package files for fresh evidence.

```sh
node "$tool" verify-forward "$origin" "$team" fresh-before.json proposal.json review-1 "$pin"
node "$tool" verify-rollback "$origin" "$team" fresh-after.json proposal.json review-1 "$pin"
```

These checks require the original proposal and fingerprint. A change
anywhere in the configuration, even a different team's edit or a
formatting difference, stops comparison. Reconcile differences before
preparing another package. A fingerprint does not authenticate the
operator, prove the state of a hosted service or grant release rights.
The synthetic staging launcher still uses its own reviewed profiles.

## Check an opportunity before handoff

In **Morning brief → Team settings → Team focus**, an administrator can
select **Add qualification checks**. Choose the step before an invitation,
the value rule and the reviewer. Preview and prepare the proposal for
separate operator review. The shared profile contains only these choices.
For example, this optional field inside `focus` suits a team without a CRM.

```json
"qualification": {
  "before_invitation": "watch",
  "value_rule": "none",
  "reviewer": "account_owner"
}
```

The alternatives are `linked_task` or `existing_lead` (external CRM only),
`private_minimum`, and `commercial` or `manager`. No setting creates a task
or assigns its reviewer. Keep private thresholds outside shared profiles.

Open a project and choose **Check opportunity fit**. Confirm the bidder,
package, invitation round, ownership, capacity and current records. Use
only the result of a private comparison. Leave missing figures unverified.
A low value suggests watching the job. A confirmed invitation still needs
a deadline check. Check a reply with its owner and a revision against the
original tender. Changing the stage or scope clears earlier answers.
Closing the check discards them. No answers enter team notes or proposals.

In the fictional example, try Alder Mill and Birch Hall. For each choose
a listing, confirm scope and ownership, and select available capacity.
Check the relevant register for a match. With no match and the minimum met,
Alder suggests reviewing a linked task. Birch can watch the listing without
a CRM or a value check. Neither result authorises action.

### Private agent comparison

Use [reviewPursuit](../mcp/pursuit-review.js) only inside a trusted caller.
[Executable examples](../pursuit-review.test.js) show both teams. The
caller must authenticate the operator and independently confirm the account
mapping, permissions, currency, pricing basis, source coverage and validity
window. Supply the selected CCS site, bidder, package and optional invitation
with the current readback. Use a null CRM workspace only for teams with
no CRM configured. Leave both amounts null when no value rule applies.

The SiteFinder client reads the workspace and task context, then checks the
role and profile again. Only the public workspace scope and CCS site number
go to SiteFinder. Private record IDs, amounts and basis stay in the caller.
Compare decimal strings with up to four fractional digits. Project totals
cannot substitute for the package estimate. A confirmed related project
takes precedence. A conflicting older link, an incomplete search, competing
matches or uncertain invitation linkage requires review. A different
bidder or documented round can have its own work. Discard failed checks.
Recheck current evidence before any separately approved action. No CRM
or tender board connection is bundled with this comparison.

### Team contact rules

An administrator can propose separate rules in **Morning brief → Team
settings → Team focus → Add contact rules**. Preview the brief and
review the proposal against the current workspace version. The existing
operator process still controls application. A rule change grants no
permission to send messages, call anyone or use a provider.

This optional member of `focus` uses three required fields when present.

```json
{
  "channels": {
    "phone": "owner_review",
    "personal_email": "manager_review",
    "campaign": "disabled"
  }
}
```

| Value | Team instruction |
| --- | --- |
| `unknown` | Hold this route until the team confirms its policy. |
| `disabled` | Do not use this route. |
| `owner_review` | Ask the verified owner to review this route. |
| `manager_review` | Ask a manager to review this route. |

Omitting the block on an existing installation preserves its earlier
review workflow. No permission can be inferred from missing settings.
An administrator proposal cannot silently clear a configured block by
removing team focus. Shortlist changes preserve all three rules.

The project drawer and task calculator show the rules for the selected
company. With a configured block, disabled or unknown email prevents a
project enquiry preview. So does a missing or unknown mailbox setup.
Disabled or unknown phone rules suppress retry dates and requests for
a call in new enquiry text. The separate Test inbox exercise uses invented
jobs solely to demonstrate queue, reply and suppression states.

The agent reads `workspace_focus.channels` on identity and briefing.
When configured, search, detail and task context include `channel_review`
with the same three rules and `contact_authorised: false`. The session
client rejects missing or inconsistent rules and discards the briefing.
CRM, personal mailbox and campaign sender access remain separate checks.
