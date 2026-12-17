export const disputedPackAdvice='Compare the earlier packs with the original messages and tender folder. Ask the intake owner which version to price. Do not forward another copy.';

// Read-only guidance for the originating intake owner. A confirmed board
// entry says nothing about who may forward, send, log or create anything.
export function intakeAdvice({kind,scope,links,board,history,disputed=false}) {
  const hold=detail=>({state:'hold',heading:'Check with the intake owner',detail});
  if (disputed) return hold(disputedPackAdvice);
  if (scope==='different')
    return hold('Keep the enquiries separate. Check the bidder, trade and invitation round before using a tender.');
  if (scope!=='matched' || !['invitation','revision','addendum'].includes(kind))
    return hold('Confirm the project, bidder, trade, invitation round and pack version.');
  if (links==='changed' || history==='conflict')
    return hold('Reconcile the conflicting evidence. Keep the original tender and folder unchanged.');
  if (links!=='confirmed')
    return hold('Verify one existing tender, its folder and any required CRM deal. Avoid a second record.');
  if (!['recorded','absent'].includes(board) || !['recorded','seen','none'].includes(history))
    return hold('Check the current board and earlier copies. Missing history leaves the outcome unknown.');
  if (board==='recorded')
    return {state:'recorded',heading:'Pack already recorded',
      detail:'Use the existing tender and folder. Skip duplicate logging and follow-up.'};
  if (history==='recorded')
    return hold('The earlier record is missing from the current board. Reconcile both versions before proceeding.');
  if (history==='seen')
    return hold('An earlier copy reached intake. Check whether the owner recorded it. Do not forward it again.');
  return {state:'review',heading:'Review the '+kind+' on the existing tender',
    detail:'Compare the pack with the existing folder and confirm the changes with the intake owner. Keep one tender.'};
}
