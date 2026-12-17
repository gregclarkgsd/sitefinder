// Internal review of ONE person, company and field. Provider credits are
// account-specific. Never add balances across vendors or infer consent.
export function lookupDecision(facts) {
  const {provider,field,crm,identity,restrictions,history,overlap,credits,maxCredits,remaining}=facts;
  const reasons=[];
  const manual=crm==='not_configured';
  const record=manual ? facts.team : crm;
  const result=state=>({state,reasons,lookup_authorised:false,field_change_authorised:false,contact_authorised:false});
  if (!['apollo','lusha','lemlist'].includes(provider) || !['email','phone'].includes(field))
    reasons.push('check_target');
  if (identity!=='confirmed') reasons.push('check_identity');
  if (restrictions==='held') reasons.push('contact_hold');
  if (record==='conflict') reasons.push(manual?'team_conflict':'crm_conflict');
  if (history==='pending') reasons.push('pending');
  if (reasons.length) return result('hold');

  if (restrictions!=='checked') reasons.push('check_restrictions');
  if (record==='known' || record==='verified')
    reasons.push((manual?'team_':'')+(record==='verified'?'protected':'known'));
  if (history==='available') reasons.push('previous_result');
  if (restrictions==='checked' && reasons.length) return result('reuse');

  if (record==='denied') reasons.push(manual?'team_denied':'crm_denied');
  else if (record==='stale') reasons.push(manual?'team_stale':'crm_stale');
  else if (!['missing','not_configured','known','verified'].includes(record)) reasons.push(manual?'check_team':'check_crm');
  if (history==='attempted') reasons.push('previous_attempt');
  else if (history==='recorded') reasons.push('check_recorded');
  else if (!['clear','available'].includes(history)) reasons.push('check_history');
  if (overlap!==false) reasons.push('overlap');
  const valid=n=>Number.isSafeInteger(n) && n>=0;
  if (!valid(credits)) reasons.push('check_cost');
  if (!valid(maxCredits)) reasons.push('check_limit');
  else if (valid(credits) && credits>maxCredits) reasons.push('over_limit');
  if (!valid(remaining)) reasons.push('check_balance');
  else if (valid(credits) && credits>remaining) reasons.push('over_balance');
  return result(reasons.length?'check':'approval_required');
}
