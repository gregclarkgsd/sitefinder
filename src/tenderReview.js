// One private comparison at a time. No prices, contacts, permissions,
// project writes or automatic stage decisions belong in these records.
import { z } from 'zod/v4-mini';
import { contractorNameKey, siteDate, siteQuarterPattern } from './projectInbox.js';

const label=z.string().check(z.trim(),z.maxLength(160),z.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &'’()/.+,–_-]*$/u));
const day=z.string().check(z.refine(value=>siteDate(value)!==null));
const quarter=z.string().check(z.regex(siteQuarterPattern));
export const timingSources={
  tender_document:'Tender document',buyer_written:'Buyer in writing',
  buyer_report:'Buyer report · verify',team_estimate:'Team estimate',programme:'Trade programme',
};
// Keep the board's precision. Never use a site finish or a callback as input.
export const tenderDates={
  return_by:z.optional(day),
  buying:z.optional(z.strictObject({
    from:z.union([day,quarter]),through:z.optional(day),
    basis:z.enum(['tender_document','buyer_written','buyer_report','team_estimate']),
  }).check(z.refine(w=>!w.through || (!!siteDate(w.from) && w.through>=w.from)))),
  trade_start:z.optional(z.strictObject({
    quarter,basis:z.enum(['programme','tender_document','buyer_written','buyer_report','team_estimate']),
  })),
};
const evidence=z.strictObject({
  listedAward:z.nullable(z.string().check(z.trim(),z.minLength(1))),
  award:z.nullable(z.strictObject({company:label,source:z.enum(['client_notice','report']),day})),
  today:day,
  rows:z.array(z.strictObject({
    bidder:label,trade:label,reference:label,
    round:z.optional(label),replaces:z.optional(label),
    ...tenderDates,
    submitted_day:z.optional(day),receipt_day:z.optional(day),
    status:z.enum(['pricing','submitted','received']), day,
    outcome:z.enum(['unknown','reported','disputed','confirmed_won','confirmed_lost']),
  })).check(z.minLength(1)),
});
const issue=(message)=>({issue:message,review:null});
const name=contractorNameKey;

const quarterOf=value=>siteQuarterPattern.test(value) ? value :
  value.slice(0,4)+'-Q'+Math.ceil(Number(value.slice(5,7))/3);

function tenderTiming(row,today,revision) {
  const {return_by:due,buying,trade_start:start,submitted_day:sent}=row;
  if (!due && !buying && !start) return undefined;
  // Compare using only the coarsest available precision. A programme
  // quarter cannot establish the first day of work or a precise deadline.
  const precision=value=>buying && siteQuarterPattern.test(buying.from) ? quarterOf(value) : value;
  const end=buying?.through ?? buying?.from;
  const return_state=!due?'unknown':row.status==='pricing'
    ? due<today?'passed':due===today?'today':'upcoming'
    : !sent?'check_submission':sent>due?'check_extension':'submitted';
  return {
    historical:revision.revision_state==='superseded',
    return_state,
    buying_state:!buying?'unknown':precision(today)<buying.from?'upcoming':precision(today)>end?'passed':'current',
    return_after_buying:Boolean(due && buying && precision(due)>end),
    buying_after_start:Boolean(buying && start && quarterOf(buying.from)>start.quarter),
    return_after_start:Boolean(due && start && quarterOf(due)>start.quarter),
  };
}

// Only a documented replacement in the same invitation can retire an
// issue. Never sort by reference, receipt, check date or input order.
/** @param {import('zod/v4-mini').infer<typeof evidence>['rows']} rows
 * @param {string[]} keys
 * @param {boolean} privateBoard
 * @returns {{issue:string} | {states:{revision_state:string,replaced_by:string|null,late_receipt:boolean}[]}} */
function checkRevisions(rows,keys,privateBoard) {
  const revisions=new Map(), rounds=new Map();
  /** @type {Map<number,number>} */
  const next=new Map();
  const prior=new Map(), tips=new Map();
  const error=(i,message)=>({issue:'Entry '+(i+1)+' · '+message});
  for (const [i,row] of rows.entries()) {
    const {status,submitted_day,receipt_day,round}=row;
    if (privateBoard && round) return error(i,'use the board invitation.');
    if (!privateBoard) {
      const group=JSON.stringify([name(row.bidder),name(row.trade)]);
      if (rounds.has(group) && rounds.get(group)!==Boolean(round))
        return error(i,'give every entry for this bidder and trade an invitation reference.');
      rounds.set(group,Boolean(round));
    }
    if (status==='pricing' && (submitted_day || row.replaces))
      return error(i,'a price in preparation cannot be a submitted replacement.');
    if (receipt_day && status!=='received') return error(i,'confirm receipt before adding a receipt date.');
    if (submitted_day>row.day || receipt_day>row.day)
      return error(i,'submission and receipt must be on or before the record check.');
    if (receipt_day && submitted_day && receipt_day<submitted_day)
      return error(i,'receipt is earlier than submission.');
    revisions.set(JSON.stringify([keys[i],name(row.reference)]),i);
  }
  for (const [i,row] of rows.entries()) {
    if (!row.replaces) continue;
    if (!privateBoard && !row.round)
      return error(i,'enter the invitation reference before linking revisions.');
    const older=revisions.get(JSON.stringify([keys[i],name(row.replaces)]));
    if (older===undefined || older===i || rows[older].status==='pricing')
      return error(i,'choose a different issued quote from the same bidder, trade and invitation.');
    if (next.has(older)) return error(i,'two quotes replace the same issue. Verify the revision history.');
    next.set(older,i);
    prior.set(i,older);
  }
  let visited=0;
  for (const [i,row] of rows.entries()) {
    if (prior.has(i)) continue;
    if (row.status!=='pricing') tips.set(keys[i],(tips.get(keys[i]) ?? 0)+1);
    let earliest='';
    for (let j=i;j!==undefined;j=next.get(j)) {
      visited++;
      const {submitted_day,receipt_day,day}=rows[j];
      if ([submitted_day,receipt_day,day].some(date=>date && date<earliest))
        return error(j,'check the dates. This replacement predates an earlier submission.');
      if (submitted_day) earliest=submitted_day;
    }
  }
  if (visited!==rows.length) return {issue:'Circular replacement. Check which quote replaced each earlier issue.'};
  return {states:rows.map((row,i)=>{
    const replacement=rows[next.get(i) ?? -1];
    return {
      revision_state:row.status==='pricing'?'pricing':replacement?'superseded':
        tips.get(keys[i])>1?'compare':prior.has(i)?'replacement':'single',
      replaced_by:replacement?.reference ?? null,
      late_receipt:Boolean(replacement?.submitted_day && row.receipt_day>replacement.submitted_day),
    };
  })};
}

// Group only the internal checks by trade label. Award names are clues,
// never a key for moving evidence between bidders or joining invitations.
const awardSteps={
  check_invitation:['Check for an existing invitation','No entry here matches both names. Check the tender records and scope with estimating before considering new work.'],
  pricing:['Pricing already in progress','Confirm the bidder, scope and deadline with the estimator before opening another enquiry.'],
  submitted:['Quote already submitted','Check the company, scope, latest issue and any promised callback with the owner before another approach.'],
  reconcile:['Check the current quote','Several entries could apply or an older issue was acknowledged later. Verify the invitation and revision with estimating.'],
  decision:['Review the package decision','Check the decision and scope with the owner. Keep any award or loss on its own invitation.'],
};
function awardFollowUp(rows) {
  const groups=new Map();
  for (const row of rows) {
    const key=name(row.trade);
    const group=groups.get(key) ?? {trade:row.trade,matching:0,submitted:false,reconcile:false,decision:false};
    groups.set(key,group);
    // Even a documented decision on an earlier or different bid deserves
    // review before a second approach. It never settles this bid.
    if (row.outcome!=='unknown') group.decision=true;
    if (row.comparison!=='same') continue;
    if (row.late_receipt) group.reconcile=true;
    if (row.revision_state==='superseded') continue;
    group.matching++;
    if (row.status!=='pricing') group.submitted=true;
  }
  return Array.from(groups.values(),group=>{
    const state=group.decision?'decision':group.reconcile || group.matching>1?'reconcile':
      !group.matching?'check_invitation':group.submitted?'submitted':'pricing';
    const [label,check]=awardSteps[state];
    return {trade:group.trade,state,label,check};
  });
}

// In manual mode names flag possible conflicts only. A trusted board
// supplies private keys so names alone never join two invitations.
export function tenderComparison(input, scopes=undefined) {
  const parsed=evidence.safeParse(input);
  if (!parsed.success) {
    const [section,index,field]=parsed.error.issues[0].path;
    if (section==='award') return issue('Enter the company named and the date of the main contract evidence.');
    if (section==='rows' && typeof index==='number') {
      const instruction=field==='day'?'enter the date you checked the record.'
        : field==='return_by'?'check the return deadline.'
        : field==='buying'?'check the buying dates or quarter and select the source. The end cannot precede the start.'
        : field==='trade_start'?'enter the trade start as YYYY-Q1 to YYYY-Q4 and select its source.'
        : ['submitted_day','receipt_day'].includes(field)?'check the submission and receipt dates.'
        : field==='status'?'choose the quote status.'
        : 'check the bidder, trade and revision. Use short labels without contact details.';
      return issue('Entry '+(index+1)+' · '+instruction);
    }
    return issue('Check the selected project and tender records.');
  }
  const {listedAward,award,rows,today}=parsed.data;
  if (award && award.day>today) return issue('The main contract evidence date is in the future.');
  if (scopes!==undefined && (!Array.isArray(scopes) || scopes.length!==rows.length ||
    Array.from(scopes).some(key=>typeof key!=='string' || !key))) return issue('Check the bidder and invitation references.');
  const seen=new Set(), outcomes=new Map(), labels=new Map(), keys=[];
  for (const [index,row] of rows.entries()) {
    if (row.day>today) return issue('Check the evidence date for entry '+(index+1)+'. It is in the future.');
    const label=JSON.stringify([name(row.bidder),name(row.trade)]);
    const key=scopes?.[index] ?? JSON.stringify([label,name(row.round)]);
    if (labels.has(key) && labels.get(key)!==label) return issue('Check the bidder and trade on each revision.');
    labels.set(key,label);
    keys.push(key);
    const revision=JSON.stringify([key,name(row.reference)]);
    if (seen.has(revision)) return issue('Duplicate revision for the same bidder and trade. Check entry '+(index+1)+'.');
    seen.add(revision);
    const known=outcomes.get(key) ?? new Set();
    if (row.outcome.startsWith('confirmed_') || row.outcome==='disputed') known.add(row.outcome);
    outcomes.set(key,known);
  }
  const revisions=checkRevisions(rows,keys,scopes!==undefined);
  if ('issue' in revisions) return issue(revisions.issue);
  // An unconfirmed report never settles an award, including one with the
  // same spelling as the register. Different names require reconciliation.
  const conflict=award && listedAward && name(award.company)!==name(listedAward);
  const main=conflict?'conflict':award?.source==='client_notice'?'notice':
    listedAward?'recorded':award?'reported':'unknown';
  const award_name=conflict?null:award?.source==='client_notice'?award.company:listedAward;
  const compared=rows.map((row,index)=>{
    const known=outcomes.get(keys[index]);
    const revision=revisions.states[index];
    const timing=tenderTiming(row,today,revision);
    return {...row,...revision,...(timing && {timing}),
      comparison:!award_name?'unresolved':name(row.bidder)===name(award_name)?'same':'different',
      check_outcome:known.size>1 || known.has('disputed') || row.outcome==='reported'};
  });
  return {issue:null,review:{
    main,listedAward,award,award_name,rows:compared,
    award_follow_up:award_name ? awardFollowUp(compared) : [],
    contact_authorised:false,
  }};
}

export function compareTenders(input,scopes=undefined) {
  const {review}=tenderComparison(input,scopes);
  if (!review) throw Error('Cannot verify the tender comparison. Check the selected evidence.');
  return review;
}
