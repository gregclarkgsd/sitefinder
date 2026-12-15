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
operator-managed configuration. The staging launcher does not enable it.
No hosting change, database migration or user settings write is included.

## Morning brief

**Morning brief** shows one line per project. A team action and a quote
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
order the user chooses their own. See [agent use](PREPARE-DAY.md).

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
