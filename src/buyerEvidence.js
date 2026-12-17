import { londonDay, siteDate } from './projectInbox.js';

// Evidence is scoped before it gets here. A team title, source confidence,
// CRM match and research decision are never substituted for a finding.
export const buyerQuestions=['employment','involvement','authority'];
export const buyerSources=['employer','project_team','tender','conversation','crm','directory'];
export const buyerHolds=['bounce','leaver','suppression','objection','ownership','identity','reply',
  'contact_hold','stale','unknown_history','project_block','other_job','project_bounce'];

// These warnings belong to the project. They do not establish that the
// selected person was the recipient of any previous correspondence.
export function projectBuyerHolds({ownership,stale,review,queued,task,packageHold,label,last,bounce}) {
  const holds=[];
  if (ownership) holds.push('ownership');
  if (stale) holds.push('stale');
  if (label==='Do not contact') holds.push('project_block');
  if (label==='Check other job') holds.push('other_job');
  if (bounce || label==='Check bounce') holds.push('project_bounce');
  if (label==='Reply received' || last==='Reply received') holds.push('reply');
  if (review || queued || task || packageHold) holds.push('contact_hold');
  return holds;
}

export function supportsQuestion(source,question) {
  return buyerSources.includes(source) && buyerQuestions.includes(question) &&
    (question==='employment' || !['directory','employer'].includes(source));
}

function requireValid(ok) {
  if (!ok) throw Error('Check the buyer, scope and dated evidence before reviewing.');
}

export function buyerEvidence(input, today=londonDay(Date.now())) {
  const {site, packageSelected, decision, holds, observations}=input ?? {};
  requireValid(siteDate(today) && typeof site==='boolean' && typeof packageSelected==='boolean' &&
    (!packageSelected || site) && ['pending','approved','investigate','rejected'].includes(decision) &&
    Array.isArray(holds) && holds.every(code=>buyerHolds.includes(code)) && Array.isArray(observations));
  const applicable=question=>question==='employment' || (question==='involvement' ? site : packageSelected);
  const byQuestion=new Map(buyerQuestions.map(key=>[key,[]]));
  for (const observation of observations) {
    const {question,answer,source,day,through,confidence}=observation ?? {};
    requireValid(supportsQuestion(source,question) && applicable(question) &&
      ['yes','no'].includes(answer) && siteDate(day) && day<=today &&
      (through===null || (siteDate(through) && through>=day)) &&
      (confidence===null || (Number.isFinite(confidence) && confidence>=0 && confidence<=1)));
    byQuestion.get(question).push({answer,source,day,through,confidence,
      freshness:through===null ? 'unknown' : through<today ? 'expired' : 'current'});
  }
  function assess(question) {
    const evidence=byQuestion.get(question).sort((a,b)=>b.day.localeCompare(a.day));
    const answers=new Set(evidence.map(item=>item.answer));
    // Expiry alone never resolves contrary evidence. Keep freshness on
    // each source so a past objection is not presented as a current fact.
    const state=!applicable(question) ? 'out_of_scope' : !evidence.length ? 'unknown' :
      answers.size>1 ? 'conflict' : answers.has('no') ? 'contradicted' :
      evidence.some(item=>item.freshness==='current') ? 'supported' : 'stale';
    return {state,evidence};
  }
  const checks=Object.fromEntries(buyerQuestions.map(question=>[question,assess(question)]));
  const restrictions=new Set(holds);
  if (decision==='rejected') restrictions.add('rejected');
  return {checks,holds:[...restrictions],decision,
    contact_authorised:false,lookup_authorised:false,field_change_authorised:false};
}

// Present the same review for manually checked records and private callers.
// Never trust this presentation as a grant or a verified source.
export function lookupWithBuyer(buyer,lookup) {
  const reasons=new Set(lookup.reasons);
  let hold=lookup.state==='hold', missing=false;
  if (buyer.holds.length) {
    hold=true;
    reasons.add('buyer_hold');
  }
  if (buyer.decision==='investigate') {
    hold=true;
    reasons.add('investigation_open');
  }
  for (const question of buyerQuestions) {
    const {state}=buyer.checks[question];
    if (state==='out_of_scope' || state==='supported') continue;
    if (state==='conflict' || state==='contradicted') hold=true;
    missing=true;
    reasons.add('check_'+question);
  }
  return {
    state:hold ? 'hold' : missing && lookup.state==='approval_required' ? 'check' : lookup.state,
    reasons:[...reasons],buyer,contact_authorised:false,lookup_authorised:false,field_change_authorised:false,
  };
}
