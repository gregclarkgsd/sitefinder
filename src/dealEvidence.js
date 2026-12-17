// Normalised facts from one permission-checked deal. Never copy source
// records or free text into the summary. Each subject stands on its own.
export function dealEvidence(deal, call) {
  const evidence=[];
  function add(source,field) {
    if (field?.subject) {
      const {subject,at,outcome}=field;
      evidence.push({source,subject,at,outcome});
    } else evidence.push({source,state:field?.state ?? 'unknown'});
  }
  add('project_stage',deal.project_stage ?? deal);
  add('project_status',deal.project_status ?? deal);
  if (call) add('phone_call',call);
  const conflicts=[];
  for (const subject of ['main_contract','our_package']) {
    const outcomes=new Set(evidence.filter(item=>item.subject===subject && item.outcome!=='unknown')
      .map(item=>item.outcome));
    if (outcomes.has('disputed') || outcomes.size>1) conflicts.push(subject);
  }
  const missing=evidence.filter(item=>item.state || item.outcome==='unknown').map(item=>item.source);
  const packageDecision=evidence.some(item=>item.subject==='our_package' && ['won','lost'].includes(item.outcome));
  return {evidence,conflicts,missing,package_decision_reported:packageDecision};
}
