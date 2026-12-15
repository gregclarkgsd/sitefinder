# Review campaign evidence locally

Call [reviewCampaign](../mcp/campaign-review.js) inside an authorised client
with the expected selection and a separate snapshot. See the [fictional
fixture](../campaign-review.test.js) for the input shape. The helper has no
network, storage, provider actions or published MCP tool. Even a review
with no holds returns `contact_authorised: false`.

1. Verify the current SiteFinder workspace, operator and provider workspace
   independently. Use stable IDs in the connected provider's namespace.
   Pin the proposal ID and revision, exact campaign ID and audience revision
   on both inputs. Use null before a campaign or audience exists. Never
   infer the provider state or identity from a name such as “Draft”.
2. If access or evidence is missing, supply just `{state:'not_configured'}`,
   `unavailable`, `denied`, `missing`, `revoked`, `stale` or `unknown`.
   These states return no decision list. A checked snapshot requires a
   complete read with its own observation time and expiry.
3. Supply at most one current decision per stage. Verify reviewer authority
   for that stage, deduplicate receipts and reconcile revocations upstream.
   Bind proposal and creation to the reviewed proposal version. After
   creation, verify the creation receipt against the resulting campaign ID.
   Audience, enrolment and launch each require that campaign ID and the
   reviewed audience revision. Change the proposal revision when copy,
   schedule, sender or other reviewed terms change. Change the audience
   revision whenever the targeted set or recipient identities change.
4. Provide all applicable holds across the entire audience, including
   competing sequences, replies and opt-outs across channels. Verify the
   sender separately from ownership. Only attest stop coverage after
   verifying propagation and stopped follow-ups. Keep names, addresses,
   messages, keys and raw records in their source systems.
5. Read every stage and every hold. A recorded decision cannot clear a
   missing, stale, held or revoked decision elsewhere. Running, unknown,
   absent or automatic campaigns remain flagged even with all decisions
   recorded. Discard the review on mismatched scope, ambiguous input,
   changed access or expiry. Refresh from the authorised sources.

The caller remains responsible for authentication, accurate source
mapping, completeness and freshness. This checks the consistency of
supplied evidence only. It cannot create or approve a campaign, enrol
a person, launch a sequence or verify live provider behaviour.

## Verify stops across systems

For a checked campaign and audience, the caller must independently supply
the intended recipient set and every system that can start a follow-up.
The private selection includes `stop_scope.recipients`, a list of stable
opaque person IDs, and `stop_scope.routes`, a list of system and account ID
pairs. Include the selected campaign account and every relevant CRM, mail
or other follow-up account. Do not invent an account for a contractor
without that integration. A complete and authorised identity map is a
prerequisite. Never use names, email addresses or unverified similarities
to combine recipients. Use a new audience revision when membership changes.

Read the current campaign and its complete active stop history, then
check each route for each recipient. The [two-person example](../campaign-review.test.js)
shows the exact inputs. Repeat the selected workspace, operator, provider
workspace, campaign, proposal and audience revisions on the history,
each event and each readback. An unavailable read must stay unavailable.
The following evidence belongs only in the authorised caller.

- `stop_history.events` contains every active objection, opt-out,
  suppression, reply, bounce, leaver, uncertain send and promised callback.
  Use a stable event ID unique across connected sources. A duplicate with
  matching facts counts once. Conflicting retries invalidate the review.
- `stop_history.readbacks` contains one result per person and account.
  Verify the current block, pending follow-ups, complete send history and
  most recent send. A null last send requires confirmed empty history.
  Use unknown state, null pending count or incomplete history for gaps.
  Never substitute a zero. Check the history no earlier than the campaign
  capture and route results no earlier than the history. Keep the actual
  observation times and the original permission expiries.
- A recipient with a stop event must be blocked everywhere with no pending
  steps. A send at or after the earliest active stop requires investigation.
  An unexplained block, pending action, stale check, information gap or
  missing route keeps `check_stops` in the review. The legacy
  `stops_verified` flag alone cannot verify any audience.
- The review returns counts and fixed reasons. Even when every system
  confirms a stop, the underlying hold remains. Check every decision,
  delivery state and reason separately. Discard on expiry or access change.
  These observations cannot stop a real delivery or approve a launch.

In the offline demo, choose **Admin**, a fictional team and **Connections**.
The **Campaign review** example shows how a campaign named “Draft” can
be running, how a launch decision can be revoked and why one unchecked
follow-up matters. Select **Message sent after a stop** to see why a
returned confirmation alone cannot settle a later delivery. This example
has no provider account or delivery control.

To carry recipient restrictions into a private morning brief, use the
[task checks](PREPARE-DAY.md#campaign-stops-on-task-cards) with a separate
read for each verified person and account. A single buyer's check cannot
establish coverage or approval for an entire audience.

### Team restrictions

When [contact rules](WORKSPACE-SHORTLISTS.md#team-contact-rules) are set,
pass the current selected workspace's `{workspace_id, channels}` to
`reviewCampaign` as the third argument. Obtain both fields together from
the authenticated identity and verify it is still current. Never take
them from the campaign. Discard the review on a workspace mismatch.
A missing or stale policy is no authority to proceed.

The resulting `campaign_review` and corresponding hold sit alongside the
five decisions and recipient stops. Even five recorded decisions cannot
remove a disabled route, supply a missing owner or override a reply.
Personal email settings do not approve a campaign sender. The older
two-argument review can still examine historical evidence and never
authorises contact.
