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
