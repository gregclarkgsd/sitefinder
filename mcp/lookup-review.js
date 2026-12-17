// Private caller only. The authenticated client resolves exact IDs, field
// access and the complete account inventory independently of the evidence.
import { z } from 'zod/v4';
import { compareStamp, instant, observed } from './evidence-time.js';
import { lookupDecision } from '../src/lookupDecision.js';

const id = z.string().max(200).regex(/^[^\s\x00-\x1f@/?#]+$/);
const units = z.number().int().nonnegative().nullable();
const provider = z.enum(['apollo','lusha','lemlist']);
const route = z.strictObject({provider,account_id:id});
const target = {
  workspace_id:z.guid(), operator_id:id, company_id:id, person_id:id,
  field:z.enum(['email','phone']), ...route.shape, crm_workspace_id:id.nullable(),
};
const selection = z.strictObject({...target,maxCredits:units,routes:z.array(route).min(1),
  team_register_id:id.nullable().optional()});
const grant = {
  ...target, state:z.literal('checked'), authorised:z.literal(true),
  checked_at:instant, valid_until:instant,
};
const unavailable = {
  ...target, state:z.enum(['missing','stale','denied','unavailable','unknown']),
};
const fieldValue=z.enum(['known','verified','missing','conflict','unknown']);
const crm = z.discriminatedUnion('state',[
  z.strictObject(unavailable),
  z.strictObject({...target,state:z.literal('not_configured')}),
  z.strictObject({...grant,value:fieldValue}),
]);
const teamRegister = z.discriminatedUnion('state',[
  z.strictObject({...unavailable,register_id:id}),
  z.strictObject({...target,register_id:z.null(),state:z.literal('not_configured')}),
  z.strictObject({...grant,register_id:id,value:fieldValue}),
]);
const budget = z.discriminatedUnion('state',[
  z.strictObject(unavailable),
  z.strictObject({...grant,credits:units,remaining:units}),
]);
// The route identifies the initiating provider account. A waterfall may
// actually use a second provider, without a direct account there.
const event = z.strictObject({
  ...target, route, event_id:id, occurred_at:instant,
  outcome:z.enum(['available','attempted','pending','uncertain']),
  sourced_via:z.enum(['apollo','lusha','lemlist','unknown']),
});
const history = z.discriminatedUnion('state',[
  z.strictObject({...unavailable,route}),
  z.strictObject({...grant,route,complete:z.boolean(),events:z.array(event)}),
]);
const snapshot = z.strictObject({
  ...grant, identity:z.enum(['confirmed','uncertain']),
  suppression:z.enum(['clear','held','unknown']),
  ownership:z.enum(['confirmed','disputed','unknown']),
  crm, team_register:teamRegister.optional(), budget, histories:z.array(history),
});

function check(ok) {
  if (!ok) throw Error('Cannot verify lookup evidence. Discard this review and check the selected accounts and target.');
}

const routeKey = row=>JSON.stringify([row.provider,row.account_id]);

export function reviewLookup(expected,evidence) {
  const selectionResult=selection.safeParse(expected);
  const snapshotResult=snapshot.safeParse(evidence);
  check(selectionResult.success && snapshotResult.success);
  const scope=selectionResult.data, input=snapshotResult.data;
  const now=Date.now();
  const bound=row=>Object.keys(target).every(key=>row[key]===scope[key]);
  const fresh=row=>{
    check(bound(row));
    if (row.state!=='checked') return false;
    check(compareStamp(row.checked_at,row.valid_until)<0 &&
      compareStamp(row.checked_at,input.checked_at)<=0);
    return !observed(row.valid_until,now);
  };
  check(observed(input.checked_at,now));
  const current=fresh(input);
  const budgetFresh=fresh(input.budget) && current;
  check((scope.crm_workspace_id===null)===(input.crm.state==='not_configured'));
  // Missing source evidence never means that the requested field is empty.
  function fieldState(row) {
    const valid=fresh(row) && current;
    if (row.state==='checked') return valid || row.value==='conflict' ? row.value : 'stale';
    return ['not_configured','denied','stale'].includes(row.state) ? row.state : 'unknown';
  }
  const crmState=fieldState(input.crm);
  let teamState='unknown';
  if (scope.team_register_id!==undefined || input.team_register!==undefined) {
    check(crmState==='not_configured' && input.team_register &&
      input.team_register.register_id===scope.team_register_id);
    teamState=fieldState(input.team_register);
  }

  const routes=new Set(scope.routes.map(routeKey));
  check(routes.size===scope.routes.length && routes.has(routeKey(scope)));
  let incomplete=!current, unknown=false, attempted=false, pending=false, available=false, overlap=false;
  for (const source of input.histories) {
    const key=routeKey(source.route);
    check(routes.delete(key));
    const valid=fresh(source) && current;
    if (source.state!=='checked') {
      if (source.state==='stale' || source.state==='missing') incomplete=true;
      else unknown=true;
      continue;
    }
    if (!valid || !source.complete) incomplete=true;
    // Native event IDs are unique within one provider account. A replay
    // must agree on the whole outcome, including its upstream source.
    const events=new Map();
    for (const item of source.events) {
      check(bound(item) && routeKey(item.route)===key &&
        compareStamp(item.occurred_at,source.checked_at)<=0);
      const prior=events.get(item.event_id);
      if (prior) {
        check(prior.outcome===item.outcome && prior.sourced_via===item.sourced_via &&
          compareStamp(prior.occurred_at,item.occurred_at)===0);
        continue;
      }
      events.set(item.event_id,item);
      attempted=true;
      if (item.outcome==='pending' || item.outcome==='uncertain') pending=true;
      if (valid && item.outcome==='available') available=true;
      if (item.sourced_via==='unknown' ||
          (source.route.provider!==scope.provider && item.sourced_via===scope.provider) ||
          (scope.provider==='lemlist' && [item.sourced_via,source.route.provider].includes('lusha')))
        overlap=true;
    }
  }
  // Every configured account needs a bound grant or explicit negative
  // readback. Do not silently drop an inaccessible route from the check.
  check(routes.size===0);
  return lookupDecision({
    provider:scope.provider, field:scope.field, crm:crmState, team:teamState, identity:input.identity,
    restrictions:input.suppression==='held' || input.ownership==='disputed' ? 'held' :
      current && input.suppression==='clear' && input.ownership==='confirmed' ? 'checked' : 'unknown',
    history:pending ? 'pending' : available ? 'available' : incomplete ? 'incomplete' :
      unknown ? 'unknown' : attempted ? 'attempted' : 'clear',
    overlap, credits:budgetFresh ? input.budget.credits : null,
    maxCredits:scope.maxCredits, remaining:budgetFresh ? input.budget.remaining : null,
  });
}
