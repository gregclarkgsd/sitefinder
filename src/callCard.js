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
const selected = scope.extend({submission:submission.nullable()});
const grant = scope.extend({checked_at:instant,valid_until:instant,authorised:z.literal(true)});
const contact = grant.extend({
  name:text, job_title:text, company:text, verified_at:instant,
  direct_number:z.string().regex(/^\+[1-9]\d{6,14}$/).nullable(),
});
const quote = grant.extend({
  ...submission.shape,
  // Retain the decimal from estimating. No floating point arithmetic or FX.
  amount:z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
  currency:z.string().regex(/^[A-Z]{3}$/),
  submitted_at:instant, acknowledged_at:instant.nullable(),
});

function field(read,kind,schema,target) {
  try {
    const result=schema.safeParse(read(kind));
    if (!result.success) return null;
    const row=result.data;
    if (Object.keys(scope.shape).some(k=>row[k]!==target[k])) return null;
    return row;
  } catch {
    return null;
  }
}

// Read only the chosen task and revision, never a list of rival bidders.
// Return a safe receipt to the caller. Only present() gets private fields.
export function reviewCallCard(expected,read,present,active=()=>true) {
  const parsed=selected.safeParse(expected);
  const unavailable={state:'unavailable',contact_authorised:false};
  if (!parsed.success || typeof present!=='function') return unavailable;
  const target=parsed.data;
  const person=field(read,'person',contact,target);
  const bid=target.submission && target.board_id ? field(read,'submission',quote,target) : null;
  const now=new Date().toISOString();
  const fresh=row=>row && compareStamp(row.checked_at,now)<=0 && compareStamp(now,row.valid_until)<0;
  const buyer=fresh(person) && compareStamp(person.verified_at,person.checked_at)<=0 ?
    {name:person.name,job_title:person.job_title,company:person.company,
      direct_number:person.direct_number,verified_at:person.verified_at} : null;
  const valid=fresh(bid) && bid.quote_id===target.submission.quote_id &&
    bid.revision_id===target.submission.revision_id && compareStamp(bid.submitted_at,bid.checked_at)<=0 &&
    (!bid.acknowledged_at || (compareStamp(bid.submitted_at,bid.acknowledged_at)<=0 &&
      compareStamp(bid.acknowledged_at,bid.checked_at)<=0));
  const price=valid ? {amount:bid.amount,currency:bid.currency,submitted_at:bid.submitted_at,
    acknowledged_at:bid.acknowledged_at} : null;
  const status={
    state:'review',contact_authorised:false,
    person:buyer?'verified':'unavailable',
    submission:price ? (price.acknowledged_at?'receipt_confirmed':'submission_only') : 'unavailable',
  };
  if (!buyer && !price) return unavailable;
  try {
    if (active()===true && present({...status,buyer,price})===true) return status;
  } catch {
    // Never return a source error or partial card.
  }
  return unavailable;
}
