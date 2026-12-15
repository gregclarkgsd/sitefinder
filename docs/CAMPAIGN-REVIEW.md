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
