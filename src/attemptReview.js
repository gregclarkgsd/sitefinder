import { siteDate } from './projectInbox.js';
import { channelNeedsReview, reviewRoute } from './teamFocus.js';

// Shared by the manual review and private task checks. No source values.
export const followUpAdvice=Object.freeze({
  check_project_actions:'Check existing project actions with their owners before adding another reminder. They may concern a different buyer or bid.',
  check_project_tasks:'Check the existing project task with the team before adding another reminder. It may concern another buyer.',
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

function dayReader(zone) {
  if (!zone) return null;
  try {
    const formatter=new Intl.DateTimeFormat('en-CA',{
      timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
    });
    return time=>{
      const parts=formatter.formatToParts(time);
      const get=key=>parts.find(part=>part.type===key)?.value;
      return siteDate([get('year'),get('month'),get('day')].join('-'));
    };
  } catch { return null; }
}

export function teamCallDay(at,zone) {
  const time=Date.parse(at);
  return Number.isFinite(time) ? dayReader(zone)?.(time) ?? null : null;
}

// A calendar day may end earlier or later than 24 hours after it began.
// Locate its actual boundary, including fractional offsets and DST.
export function callbackCalendar(zone,now=Date.now()) {
  const time_zone=zone===undefined?'Europe/London':zone;
  const read=dayReader(time_zone);
  if (!read || !Number.isSafeInteger(now) || !Number.isFinite(new Date(now).getTime())) return null;
  const day=read(now);
  let lo=now,hi=now+36*3600000;
  if (!day || read(hi)===day) return null;
  while (hi-lo>1) {
    const mid=lo+Math.floor((hi-lo)/2);
    if (read(mid)===day) lo=mid;
    else hi=mid;
  }
  return {time_zone,day,refresh_at:new Date(hi).toISOString(),source:zone===undefined?'register':'workspace'};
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
