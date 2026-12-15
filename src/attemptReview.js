import { siteDate } from './projectInbox.js';
import { channelNeedsReview, reviewRoute } from './teamFocus.js';

// Shared by the manual review and private task checks. No source values.
export const followUpAdvice=Object.freeze({
  check_campaign_stops:'Check the buyer’s identity, campaign history and stops across all linked accounts before another approach.',
  parallel_sequence:'Check with the campaign owner. A sequence may still run for this buyer. Avoid a second approach.',
  suppression:'Keep the contact block in place across all channels. Confirm the restriction with the owner.',
  send_after_stop:'A send was recorded at or after a stop. Keep contact on hold and investigate with the sender.',
  check_intervening_send:'A message was sent at or after an unanswered call. Check the job, sender and outcome before planning another approach. Delivery and reply remain unconfirmed.',
  coordinate_buyers:'Different buyers have tasks for this invitation. Agree who will follow up and with whom. Keep each buyer’s promises separate.',
  verify_invitation_contacts:'A buyer is unverified on this invitation. Confirm the buyers and owners before planning a follow-up.',
  compare_follow_ups:'Check the purpose and owner of each task for this invitation. Agree one next step before adding a reminder.',
  reconcile_callbacks:'Confirm the agreed callback with the conversation owner. Keep the original promises on each task until then.',
  coordinate_buyer_callback:'Check the callback on this buyer’s other task with its owner. Keep the jobs separate and use this deadline for internal review only.',
  check_callback:'Check the latest promised date against the call record. Keep the original deadline for internal review only.',
  verify_follow_up_scope:'Check the site, board, bidder, package and invitation round. Keep separate bids apart while you check for overlapping tasks.',
});

export function addDays(first,days) {
  // Add calendar days to the supplied date, including over DST changes.
  const date=new Date(first);
  date.setUTCDate(date.getUTCDate()+days);
  return Number.isFinite(date.valueOf()) ? siteDate(date.toISOString().slice(0,10)) : null;
}

export function teamCallDay(at,zone) {
  if (!zone || !Number.isFinite(Date.parse(at))) return null;
  try {
    const parts=new Intl.DateTimeFormat('en-CA',{
      timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
    }).formatToParts(new Date(at));
    const get=key=>parts.find(part=>part.type===key)?.value;
    return siteDate([get('year'),get('month'),get('day')].join('-'));
  } catch { return null; }
}

// Both callers supply a validated policy, a positive count and team day.
/** @param {Record<string,string>} [channels] */
export function attemptReview(config,count,last,mail,channels) {
  if (!siteDate(last) || ![count,config.retry_days,config.review_after,config.review_days]
    .every(n=>Number.isSafeInteger(n) && n>0) || typeof config.consider_email!=='boolean')
    return {basis:'check_policy',day:null,contact_authorised:false};
  const later=count>=config.review_after;
  if (channels!==undefined && !channelNeedsReview(channels,'phone'))
    return {basis:reviewRoute(channels,'phone')==='disabled'?'calls_disabled':'check_channels',
      day:null,contact_authorised:false};
  const day=addDays(last,later ? config.review_days : config.retry_days);
  if (!day) return {basis:'check_policy',day:null,contact_authorised:false};
  return {basis:later?'team_review':'retry_review',day,attempts:count,
    consider_email_for_approval:later && config.consider_email && mail==='external' &&
      (channels===undefined || channelNeedsReview(channels,'personal_email')),
    contact_authorised:false};
}
