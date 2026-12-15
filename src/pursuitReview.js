import {assignmentHold,checkedConversationReference,matchesContact,packageHold,siteCheckNeeded} from './projectInbox.js';
import {focusFor,validFocus} from './teamFocus.js';

// The same public facts drive the drawer and the agent's private comparison.
// Do not put CRM evidence, private values or reviewer decisions in this object.
export function pursuitSignal(p,focus) {
  if (!validFocus(focus) || !focus.qualification) return null;
  return {
    fit:focusFor(p,focus).fit,
    site:!!checkedConversationReference(p) && p.SiteClosed===false && !siteCheckNeeded(p),
    history:['contacted','none'].includes(p.Contact?.group) && !matchesContact(p,'queued') &&
      p.Contact.label!=='Reply received' && p.Contact.last?.label!=='Reply received' &&
      !matchesContact(p,'review') && !assignmentHold(p) && !p.Contact.projectTasks,
    package:p.Package!==undefined && !packageHold(p),
  };
}

function units(value) {
  if (typeof value!=='string' || !/^(0|[1-9]\d{0,17})(\.\d{1,4})?$/.test(value)) return null;
  const [whole,fraction='']=value.split('.');
  return BigInt(whole+fraction.padEnd(4,'0'));
}

// Both inputs are exact amounts from the same pricing basis. No rounding,
// currency conversion, project totals or implied zero for absent evidence.
export function compareMinimum(estimate,minimum) {
  const value=units(estimate?.amount), threshold=units(minimum?.amount);
  if (value===null || threshold===null || typeof estimate.currency!=='string' ||
      !/^[A-Z]{3}$/.test(estimate.currency) || estimate.currency!==minimum.currency) return 'unknown';
  return value<threshold?'below':'meets';
}

const locked={
  contact_authorised:false,creation_authorised:false,field_change_authorised:false,promotion_authorised:false,
};
export function pursuitReview(focus,signal,answers) {
  const result=(state,heading,reasons)=>({state,heading,reasons,...locked});
  if (!validFocus(focus) || !focus.qualification || !signal)
    return result('hold','Check team settings',['Ask an administrator to confirm the qualification checks.']);
  const {before_invitation,value_rule}=focus.qualification;
  const {stage,scope,owner,capacity,value,record}=answers ?? {};
  const holds=[];
  if (signal.site!==true) holds.push('Confirm the project reference and current site status.');
  if (signal.history!==true) holds.push('Resolve the assignment, contact history or pending outreach with the team.');
  if (signal.package!==true) holds.push('Check package evidence, any earlier quote and the winning contractor with estimating.');
  if (!['match','outside'].includes(signal.fit)) holds.push('Verify the missing team focus criteria.');
  if (scope!=='confirmed') holds.push('Verify the bidder, trade package and any invitation round.');
  if (owner!=='clear') holds.push('Confirm who handles this work and resolve restrictions or commitments.');
  if (!['available','full'].includes(capacity)) holds.push('Check estimating and delivery capacity.');
  if (value_rule==='private_minimum' && !['meets','below'].includes(value))
    holds.push('Compare the package estimate with the private minimum on the same basis and in the same currency.');
  if (!['listing','reply','invitation','revision'].includes(stage)) holds.push('Verify what was received.');
  const crm=focus.crm==='external';
  const records=crm ? ['none','project','task','lead','deal'] : ['none','task','tender'];
  if (focus.crm==='unknown') holds.push('Confirm how this team tracks work.');
  else if (!records.includes(record)) holds.push(crm?
    'Check current CRM access, exact project links and conflicting records. Keep verified fields unchanged.':
    'Check the team register and tender board for this work.');
  if (record==='deal' || record==='tender') {
    if (!['invitation','revision'].includes(stage)) holds.push('Reconcile the existing tender with the invitation history.');
  } else if (stage==='revision') holds.push('Find the original tender before reviewing a revision or addendum.');
  if (stage==='reply') holds.push('Review the reply with its owner. Confirm a genuine invitation through tender intake.');
  const concerns=[];
  if (signal.fit==='outside') concerns.push('Outside the team’s target criteria.');
  if (capacity==='full') concerns.push('The team has no capacity for this work.');
  if (value_rule==='private_minimum' && value==='below') concerns.push('The package falls below the team minimum.');
  const prior=record==='deal' || record==='tender';
  const note=prior?['Review the existing tender with estimating. Keep the same invitation and folder.']:
    record==='task' || record==='lead'?['Keep the existing '+record+' and check its owner before assigning more work.']:
    record==='project'?['Use the matched project. Preserve verified fields and earlier links.']:[];
  if (holds.length) return result('hold','Pause for checks',[...holds,...concerns,...note]);
  if (prior) return result('reuse','Review the existing tender',[...note,...concerns]);
  if (concerns.length) return result('watch',capacity==='full'?'Review whether to decline':'Watch for a change',
    [...concerns,...note,...(stage==='invitation'?['Refer the invitation and deadline to the intake owner.']:[])]);
  if (stage==='invitation') return result('intake','Review with the intake owner',[...note,
    'Check the board, return date and folder for this invitation before any entry.',
    ...(crm?['Only consider a linked deal after the tender is confirmed.']:[])]);
  if (record==='task' || record==='lead') return result('reuse','Review the existing '+record,note);
  if (before_invitation==='linked_task') return result('review','Review a linked task',[...note,
    'Confirm the owner and a next step before proposing a task. A listing alone does not justify a tender.']);
  if (before_invitation==='existing_lead') return result('watch','Watch for an invitation',[...note,
    'No matching lead was confirmed. Keep the listing for research.']);
  return result('watch','Watch for an invitation',[...note,'Revisit when a buyer confirms the package or requests a price.']);
}
