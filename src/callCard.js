// Private caller only. Never add this reader or its arguments to the MCP server.
// The source client owns authentication, identity mapping and field permissions.
import { z } from 'zod/v4';
import { compareStamp } from './projectInbox.js';
import { invitation } from './correspondence.js';

const id = z.string().max(200).regex(/^[^\s\x00-\x1f]+$/);
const text = z.string().max(160).refine(v=>v.trim().length>0 && !/[\x00-\x1f]/.test(v));
const instant = z.iso.datetime({offset:true}).refine(value =>
  Number.isFinite(Date.parse(value)) && !/\.\d{7}/.test(value));
export const submission = z.strictObject({quote_id:id,revision_id:id});
const scope = z.strictObject({
  workspace_id:id, operator_id:id, role:z.enum(['viewer','member','admin']),
  provider_workspace_id:id.nullable(), task_id:id.nullable(), person_id:id,
  site_id:z.string().regex(/^[1-9]\d{0,63}$/),
  ...invitation.omit({mailbox:true}).shape,
});
// Private caller limits apply before consulting either source. They are a
// maximum request, never a grant, and never travel through the agent tools.
export const callFields=z.strictObject({
  person:z.enum(['none','identity','with_number']),
  submission:z.enum(['none','dates','with_price']),
});
const selected = scope.extend({submission:submission.nullable(),call_fields:callFields.optional(),
  number_hold:z.enum(['leaver','objection','opt_out','suppression','do_not_contact']).optional(),
  task_checked_at:instant.optional()});
const grant = scope.extend({checked_at:instant,valid_until:instant,authorised:z.literal(true)});
// Permission-filtered providers can return a narrower record. Never accept
// a withheld marker alongside the field it is supposed to exclude.
const identity = grant.extend({
  name:text, job_title:text, company:text, verified_at:instant,
});
const contact = z.union([
  identity.extend({direct_number:z.string().regex(/^\+[1-9]\d{6,14}$/).nullable()}),
  identity.extend({direct_number_access:z.literal('withheld')}),
]);
const dates = grant.extend({
  ...submission.shape,
  submitted_at:instant, acknowledged_at:instant.nullable(),
  revision_state:z.enum(['current','superseded','unknown']).optional(),
});
const quote = z.union([
  // Retain the decimal from estimating. No floating point arithmetic or FX.
  dates.extend({
    amount:z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
    currency:z.string().regex(/^[A-Z]{3}$/),
  }),
  dates.extend({price_access:z.literal('withheld')}),
]);

function field(read,kind,schema,target) {
  let request=target.call_fields?.[kind];
  if (request==='none') return null;
  if (kind==='person' && target.number_hold) {
    // Legacy readers have no way to request a record without the phone.
    if (!request || target.number_hold==='leaver') return null;
    request='identity';
  }
  try {
    const result=schema.safeParse(request ? read(kind,request) : read(kind));
    if (!result.success) return null;
    const row=result.data;
    if ((request==='identity' && row.direct_number_access!=='withheld') ||
        (request==='dates' && row.price_access!=='withheld')) return null;
    if (Object.keys(scope.shape).some(k=>row[k]!==target[k])) return null;
    return row;
  } catch {
    return null;
  }
}

// An exact quote ID and receipt can identify an old issue. Only the
// estimating source can attest which issue is current for the invitation.
function revisionCheck(bid,taskTime) {
  if (bid.revision_state==='superseded') return {
    state:'superseded',hold:'superseded_quote',
    advice:'Historical quote. Do not chase this revision. Check the replacement and any agreed callback with estimating.',
  };
  if (bid.revision_state!=='current' || (taskTime && compareStamp(bid.checked_at,taskTime)<0))
    return {state:'unknown',hold:'check_quote_revision',
      advice:'Confirm the current revision with estimating before planning a follow-up.'};
  return {state:'current',hold:null,advice:'Estimating confirmed this revision was current at the last check.'};
}

// Read only the chosen task and revision, never a list of rival bidders.
// Return a safe receipt to the caller. Only present() gets private fields.
export function reviewCallCard(expected,read,present,active=()=>true) {
  const parsed=selected.safeParse(expected);
  const unavailable={state:'unavailable',contact_authorised:false};
  if (!parsed.success || typeof present!=='function') return unavailable;
  const target=parsed.data;
  const allowed=()=>{
    try { return active()===true; } catch { return false; }
  };
  if (!allowed()) return unavailable;
  const person=field(read,'person',contact,target);
  if (!allowed()) return unavailable;
  const bid=target.submission && target.board_id ? field(read,'submission',quote,target) : null;
  const now=new Date().toISOString();
  const fresh=row=>row && compareStamp(row.checked_at,now)<=0 && compareStamp(now,row.valid_until)<0;
  const buyer=fresh(person) && (!target.task_checked_at || compareStamp(person.checked_at,target.task_checked_at)>=0)
    && compareStamp(person.verified_at,person.checked_at)<=0 ?
    {name:person.name,job_title:person.job_title,company:person.company,
      direct_number:person.direct_number ?? null,verified_at:person.verified_at,
      ...(person.direct_number_access && {direct_number_access:person.direct_number_access})} : null;
  const valid=fresh(bid) && bid.quote_id===target.submission.quote_id &&
    bid.revision_id===target.submission.revision_id && compareStamp(bid.submitted_at,bid.checked_at)<=0 &&
    (!bid.acknowledged_at || (compareStamp(bid.submitted_at,bid.acknowledged_at)<=0 &&
      compareStamp(bid.acknowledged_at,bid.checked_at)<=0));
  const submissionDates=valid ? {submitted_at:bid.submitted_at,acknowledged_at:bid.acknowledged_at} : null;
  const price=valid && !bid.price_access ? {amount:bid.amount,currency:bid.currency,...submissionDates} : null;
  const status={
    state:'review',contact_authorised:false,
    person:buyer?'verified':'unavailable',
    submission:valid ? (bid.acknowledged_at?'receipt_confirmed':'submission_only') : 'unavailable',
  };
  if (!buyer && !valid) return unavailable;
  const valid_until=buyer && (!valid || compareStamp(person.valid_until,bid.valid_until)<=0)
    ? person.valid_until : bid.valid_until;
  try {
    if (allowed() && compareStamp(new Date().toISOString(),valid_until)<0 &&
        present({...status,buyer,price,valid_until,submission_dates:submissionDates,
          ...(target.number_hold && {number_hold:target.number_hold}),
          ...(valid && {revision_check:revisionCheck(bid,target.task_checked_at)}),
          ...(valid && bid.price_access && {price_access:bid.price_access})})===true) return status;
  } catch {
    // Never return a source error or partial card.
  }
  return unavailable;
}
