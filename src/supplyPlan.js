import { z } from 'zod/v4-mini';
import { siteDate, siteQuarterPattern } from './projectInbox.js';

const day=z.string().check(z.refine(value=>siteDate(value)!==null));
const label=z.nullable(z.string().check(z.maxLength(160),z.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &'’()/.+,–_-]*$/u)));
const dates=z.strictObject({
  from:z.union([day,z.string().check(z.regex(siteQuarterPattern))]),
  through:z.nullable(day),basis:z.enum(['written','estimate']),
  lead_days:z.nullable(z.int().check(z.minimum(0))),
}).check(z.refine(d=>!d.through || (!!siteDate(d.from) && d.through>=d.from)));
const facts=z.strictObject({
  checked:day,valid_through:z.nullable(day),state:z.enum(['current','disputed']),
  designer:label,installer:label,route:z.enum(['unknown','installer','direct']),
  purchaser:label,delivery:z.nullable(dates),
});

export const supplySteps={
  disputed:'Resolve the conflicting specification, appointment or delivery records with the package owner.',
  recheck:'Recheck the source documents and how long the evidence is current.',
  installer:'Check with the specification owner who will install the materials and who will buy them.',
  purchaser:'Confirm who will place the order. An installer appointment alone does not establish this.',
  mismatch:'The purchaser differs from the appointed installer. Check the buying route and both records.',
  authority:'Check the purchaser’s employment, involvement and buying authority for this supply package.',
  delivery:'Find the required delivery window in the supply records. Leave it open if unknown.',
  check_delivery:'The delivery window has passed. Check receipts, outstanding items and any revised dates.',
  precision:'Confirm delivery dates before working back from the lead time.',
  confirm:'Get the delivery timing confirmed in writing before relying on it.',
  lead:'Check the full order-to-delivery lead time in calendar days, including approvals and closures.',
  delivery_review:'Check existing orders, approvals and availability with the supply team.',
};

function subtractDays(value,count) {
  const date=new Date(value);
  date.setUTCDate(date.getUTCDate()-count);
  if (!(date.getUTCFullYear()>=1000)) throw Error('Check the lead time.');
  return date.toISOString().slice(0,10);
}

// This is a review of supply records. A dated planning calculation never
// establishes a contractual deadline, an order or permission to contact.
export function supplyPlan(input,authority,today) {
  const parsed=facts.safeParse(input);
  if (!parsed.success || typeof authority!=='boolean' || !siteDate(today) || parsed.data.checked>today ||
      (parsed.data.valid_through && parsed.data.valid_through<parsed.data.checked))
    throw Error('Check the supply evidence, dates and lead time.');
  const {state,valid_through,installer,route,purchaser,delivery}=parsed.data;
  const hold=state==='disputed'?'disputed':!valid_through || valid_through<today?'recheck':null;
  const role=route==='unknown' ? installer?'purchaser':'installer'
    : route==='installer' && !installer?'installer'
    : !purchaser?'purchaser'
    : route==='installer' && installer!==purchaser?'mismatch'
    : !authority?'authority':null;
  let timing='delivery', order_review=null;
  if (delivery && !hold) {
    const {from,through,basis,lead_days}=delivery;
    const end=through ?? from;
    const coarse=siteQuarterPattern.test(from);
    const compare=coarse?today.slice(0,4)+'-Q'+Math.ceil(Number(today.slice(5,7))/3):today;
    timing=end<compare?'check_delivery':coarse?'precision':basis!=='written'?'confirm'
      :lead_days===null?'lead':'delivery_review';
    if (timing==='delivery_review') {
      const first=subtractDays(from,lead_days),last=subtractDays(end,lead_days);
      order_review={from:first,through:last,state:last<today?'passed':first<today?'at_risk':
        first===today?'today':'upcoming'};
    }
  }
  const next=hold ?? role ?? timing;
  return {next,action:supplySteps[next],buyer_verified:!hold && !role,
    timing:hold ?? timing,order_review,contact_authorised:false,order_authorised:false};
}
