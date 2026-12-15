// Private review of a specific verified submission. Never infer a promise
// from the receipt date, a site milestone, or an earlier bidder's quote.
import { addDays, attemptReview, teamCallDay } from './attemptReview.js';
import { z } from 'zod/v4';
import { compareStamp, londonDay, siteDate } from './projectInbox.js';

const timestamp=z.iso.datetime({offset:true});
export const quoteReviewPolicy=z.strictObject({
  workspace_id:z.string().min(1),
  calendar_days:z.int().positive(),
});

export function quoteReview({workspace,policy,submittedAt,callback,due,held}) {
  const result=(basis,day=null)=>({basis,day,contact_authorised:false});
  // Keep the original task date alongside this result. No date returned
  // here can move, close or duplicate a task, or lift a contact hold.
  if (callback?.window) return result('confirm_window');
  if (callback!==null) return siteDate(callback?.day) ? result('callback',callback.day) : result('check_callback');
  if (due!==null) return siteDate(due) ? result('existing_task',due) : result('check_task');
  if (held!==false) return result('held');
  if (policy===undefined) return result('no_policy');
  const parsed=quoteReviewPolicy.safeParse(policy);
  if (!parsed.success || parsed.data.workspace_id!==workspace) return result('check_policy');
  const first=timestamp.safeParse(submittedAt).success ? siteDate(londonDay(submittedAt)) : null;
  if (!first) return result('check_submission');
  const day=addDays(first,parsed.data.calendar_days);
  return day ? result('internal_review',day) : result('check_policy');
}

export const missedCallPolicy=z.strictObject({
  workspace_id:z.string().min(1), retry_days:z.int().positive(),
  review_after:z.int().positive(), review_days:z.int().positive(),
  consider_email:z.boolean(),
});

// One private timing recommendation per task. The caller verifies access,
// event identities, coverage and task scope before supplying native calls.
export function callTiming(input,{policy,checks,calls,mail,zone,channels}) {
  const base=quoteReview(input);
  const stop=basis=>({basis,day:null,contact_authorised:false});
  if (input.callback!==null || input.due!==null) return base;
  if (input.checkCallOrder) return stop('check_activity');
  if (policy===undefined || input.held!==false) return base;
  const parsed=missedCallPolicy.safeParse(policy);
  if (!parsed.success || parsed.data.workspace_id!==input.workspace) return stop('check_policy');
  if (checks?.state!=='checked' || checks.replies!=='clear' || checks.team!=='clear' ||
      checks.complete!==true || !Array.isArray(calls)) return stop('check_activity');
  if (input.submissionExpected && !timestamp.safeParse(input.submittedAt).success)
    return stop('check_submission');
  // A new revision or a later conversation ends the previous attempt run.
  // Equal timestamps cannot establish which event happened last.
  const recent=[...calls].sort((a,b)=>compareStamp(b.at,a.at));
  let count=0;
  for (const [index,call] of recent.entries()) {
    if (input.submissionExpected && compareStamp(call.at,input.submittedAt)<0) break;
    if ((input.submissionExpected && compareStamp(call.at,input.submittedAt)===0) ||
        (recent[index+1] && compareStamp(call.at,recent[index+1].at)===0)) return stop('check_activity');
    if (call.outcome==='spoke') break;
    if (!['no_answer','voicemail'].includes(call.outcome) || call.direction!=='outgoing')
      return stop('check_activity');
    count++;
  }
  if (!count) return base;
  const day=teamCallDay(recent[0].at,zone);
  if (!day) return stop('check_time_zone');
  return attemptReview(parsed.data,count,day,mail,channels);
}
