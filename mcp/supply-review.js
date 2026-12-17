import { z } from 'zod/v4';
import { reviewBuyer } from './buyer-review.js';
import { instant, observed } from './evidence-time.js';
import { londonDay } from '../src/projectInbox.js';
import { supplyPlan } from '../src/supplyPlan.js';

const id=z.string().max(200).regex(/^[^\s\x00-\x1f@/?#]+$/);
const binding={
  workspace_id:z.guid(),operator_id:id,role:z.enum(['admin','member','viewer']),
  site_id:z.string().regex(/^[1-9]\d{0,63}$/),package_id:id,crm_workspace_id:id.nullable(),
};
const target=z.strictObject(binding);
const snapshot=z.strictObject({...binding,checked_at:instant,valid_until:instant,
  complete:z.literal(true),authorised:z.literal(true),pack:z.unknown()});
function requireMatch(ok) {
  if(!ok) throw Error('Discard the supply review and recheck the selected records.');
}

// All documents stay with the private caller. The purchaser is selected
// independently and must match the company on the supply record.
export function reviewSupply(expected,source,selected,buyer) {
  const scope=target.safeParse(expected), supplied=snapshot.safeParse(source);
  requireMatch(scope.success && supplied.success);
  const {pack,checked_at,valid_until}=supplied.data;
  const bound=row=>Object.keys(binding).every(key=>row[key]===scope.data[key]);
  requireMatch(bound(supplied.data) && observed(checked_at) && !observed(valid_until) &&
    pack?.checked<=londonDay(checked_at));
  let authority=false;
  if(selected!==null || buyer!==null) {
    requireMatch(selected && buyer && bound(selected) && selected.company_id===pack.purchaser);
    const assessment=reviewBuyer(selected,buyer);
    authority=assessment.decision==='approved' && !assessment.holds.length &&
      Object.values(assessment.checks).every(check=>check.state==='supported');
  }
  const now=Date.now();
  requireMatch(!observed(valid_until,now) && (!buyer || !observed(buyer.valid_until,now)));
  return supplyPlan(pack,authority,londonDay(now));
}
