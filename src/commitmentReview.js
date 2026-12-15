import { recordedAt, siteDate } from './projectInbox.js';
import { teamCallDay } from './attemptReview.js';

// An explicit date has no time of day to convert. Preserve the calendar
// label and only translate a timestamp carrying an offset.
export function callbackReviewDay(value,zone) {
  if (value===null || siteDate(value)) return value;
  return recordedAt(value,Infinity) ? teamCallDay(value,zone) ?? '' : '';
}

// Compare calendar days only after the caller has established the scope.
// The task caller has no verified link to a particular SiteFinder quote,
// so it supplies only its own task date. No task or promise is rewritten.
/**
 * @param {{today:string, callback:{day?:string,window?:string|true}, taskDay?:string|null, reviewDay?:string|null}} input
 * @returns {{state:string,advice:string,task_vs_callback:string|null,review_vs_callback:string|null,contact_authorised:boolean}}
 */
export function commitmentReview({today,callback,taskDay=null,reviewDay=null}) {
  const result=(state,advice,dates={})=>({state,advice,task_vs_callback:null,review_vs_callback:null,
    ...dates,contact_authorised:false});
  if (!siteDate(today) || !callback ||
      (taskDay!==null && !siteDate(taskDay)) || (reviewDay!==null && !siteDate(reviewDay)))
    return result('check','Verify the dates with the owner before planning a follow-up.');
  if (callback.window && !callback.day)
    return result('window','Keep the agreed window. Confirm a precise day with the owner before planning another call.');
  const day=siteDate(callback.day);
  if (!day || callback.window!==undefined)
    return result('check','Confirm one agreed callback with the owner. Keep the existing dates.');
  const compare=date=>!date ? null : date<day ? 'earlier' : date>day ? 'later' : 'same_day';
  const dates={task_vs_callback:compare(taskDay),review_vs_callback:compare(reviewDay)};
  if (day<today) return result('past',
    'The callback date has passed. Check who handled it and what happened before adding another task.',dates);
  if (day===today) return result('today',
    'The callback is due today. Confirm the owner, any reply and the agreed time before acting.',dates);
  return result('future','Keep the promised date. Use earlier deadlines for internal checks only.',dates);
}
