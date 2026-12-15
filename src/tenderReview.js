// One private comparison at a time. No prices, contacts, permissions,
// project writes or automatic stage decisions belong in these records.
import { z } from 'zod/v4-mini';
import { contractorNameKey, siteDate } from './projectInbox.js';

const label=z.string().check(z.trim(),z.maxLength(160),z.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &'’()/.+,–_-]*$/u));
const day=z.string().check(z.refine(value=>siteDate(value)!==null));
const evidence=z.strictObject({
  listedAward:z.nullable(z.string().check(z.trim(),z.minLength(1))),
  award:z.nullable(z.strictObject({company:label,source:z.enum(['client_notice','report']),day})),
  today:day,
  rows:z.array(z.strictObject({
    bidder:label,trade:label,reference:label,
    status:z.enum(['pricing','submitted','received']), day,
    outcome:z.enum(['unknown','reported','disputed','confirmed_won','confirmed_lost']),
  })).check(z.minLength(1)),
});
const issue=(message)=>({issue:message,review:null});
const name=contractorNameKey;

// In manual mode names flag possible conflicts only. A trusted board
// supplies private keys so names alone never join two invitations.
export function tenderComparison(input, scopes=undefined) {
  const parsed=evidence.safeParse(input);
  if (!parsed.success) {
    const [section,index,field]=parsed.error.issues[0].path;
    if (section==='award') return issue('Enter the company named and the date of the main contract evidence.');
    if (section==='rows' && typeof index==='number') {
      const instruction=field==='day'?'enter the date you checked the record.'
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
    const key=scopes?.[index] ?? label;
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
  // An unconfirmed report never settles an award, including one with the
  // same spelling as the register. Different names require reconciliation.
  const conflict=award && listedAward && name(award.company)!==name(listedAward);
  const main=conflict?'conflict':award?.source==='client_notice'?'notice':
    listedAward?'recorded':award?'reported':'unknown';
  const award_name=conflict?null:award?.source==='client_notice'?award.company:listedAward;
  return {issue:null,review:{
    main,listedAward,award,award_name,
    rows:rows.map((row,index)=>{
      const known=outcomes.get(keys[index]);
      return {...row,comparison:!award_name?'unresolved':name(row.bidder)===name(award_name)?'same':'different',
        check_outcome:known.size>1 || known.has('disputed') || row.outcome==='reported'};
    }),
    contact_authorised:false,
  }};
}

export function compareTenders(input,scopes=undefined) {
  const {review}=tenderComparison(input,scopes);
  if (!review) throw Error('Cannot verify the tender comparison. Check the selected evidence.');
  return review;
}
