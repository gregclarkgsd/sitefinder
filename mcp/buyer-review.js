// Private caller only. The authenticated client independently maps the
// employer and person, and attests access to the complete selected scope.
import { z } from 'zod/v4';
import { lookupWithBuyer, buyerEvidence, buyerHolds, buyerQuestions, buyerSources, supportsQuestion } from '../src/buyerEvidence.js';
import { londonDay, siteDate } from '../src/projectInbox.js';
import { compareStamp, instant, observed } from './evidence-time.js';
import { reviewLookup } from './lookup-review.js';

const id=z.string().max(200).regex(/^[^\s\x00-\x1f@/?#]+$/);
const day=z.string().refine(value=>siteDate(value)!==null);
const target={
  workspace_id:z.guid(), operator_id:id, role:z.enum(['viewer','member','admin']),
  company_id:id, person_id:id, crm_workspace_id:id.nullable(),
  site_id:z.string().regex(/^[1-9]\d{0,63}$/).nullable(), package_id:id.nullable(),
};
const selection=z.strictObject(target).refine(row=>row.package_id===null || row.site_id!==null);
const observation=z.strictObject({
  ...target, observation_id:id,
  question:z.enum(buyerQuestions),
  answer:z.enum(['yes','no']),
  source:z.enum(buyerSources),
  day, through:day.nullable(), confidence:z.number().min(0).max(1).nullable(),
});
const snapshotSchema=z.strictObject({
  ...target, state:z.literal('checked'), authorised:z.literal(true),
  checked_at:instant, valid_until:instant, complete:z.boolean(),
  decision:z.enum(['pending','approved','investigate','rejected']),
  holds:z.array(z.enum(buyerHolds)),
  observations:z.array(observation),
});

function check(ok) {
  if (!ok) throw Error('Cannot verify buyer evidence. Discard this review and check the selected workspace and buyer.');
}

export function reviewBuyer(expected,snapshot) {
  const selected=selection.safeParse(expected);
  const parsed=snapshotSchema.safeParse(snapshot);
  check(selected.success && parsed.success);
  const scope=selected.data, input=parsed.data;
  const bound=row=>Object.keys(target).every(key=>row[key]===scope[key]);
  const now=Date.now();
  check(bound(input) && observed(input.checked_at,now) && !observed(input.valid_until,now) &&
    compareStamp(input.checked_at,input.valid_until)<0);
  const captured=londonDay(input.checked_at);
  const site=scope.site_id!==null, packageSelected=scope.package_id!==null;
  const observations=new Map();
  for (const row of input.observations) {
    const {observation_id,question,answer,source,day,through,confidence}=row;
    check(bound(row) && day<=captured && (through===null || day<=through) &&
      (source!=='crm' || scope.crm_workspace_id!==null) &&
      supportsQuestion(source,question) &&
      (question!=='involvement' || site) && (question!=='authority' || packageSelected));
    // IDs are unique within this snapshot, including across sources. Keep
    // distinct and expired observations, even if they contradict newer ones.
    const fact={question,answer,source,day,through,confidence};
    const prior=observations.get(observation_id);
    if (prior) check(Object.keys(fact).every(key=>prior[key]===fact[key]));
    else observations.set(observation_id,fact);
  }
  const holds=[...input.holds];
  if (!input.complete && !holds.includes('unknown_history')) holds.push('unknown_history');
  return buyerEvidence({
    site, packageSelected, decision:input.decision, holds, observations:[...observations.values()],
  },londonDay(now));
}

// Join private evidence only after the caller has selected the intended
// person and company independently in both systems. Never accept a client
// assertion of the result (or an earlier receipt) instead of the records.
export function reviewBuyerLookup(expected,snapshots) {
  const buyer=reviewBuyer(expected?.buyer,snapshots?.buyer);
  const lookup=reviewLookup(expected?.lookup,snapshots?.lookup);
  check(['workspace_id','operator_id','company_id','person_id','crm_workspace_id']
    .every(key=>expected.buyer[key]===expected.lookup[key]));
  const now=Date.now();
  check(!observed(snapshots.buyer.valid_until,now) && !observed(snapshots.lookup.valid_until,now));
  return lookupWithBuyer(buyer,lookup);
}
