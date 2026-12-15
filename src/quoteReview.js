// Private review of a specific verified submission. Never infer a promise
// from the receipt date, a site milestone, or an earlier bidder's quote.
import { z } from 'zod/v4';
import { londonDay, siteDate } from './projectInbox.js';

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
  // Add calendar days to the London date, including over DST changes.
  const date=new Date(first);
  date.setUTCDate(date.getUTCDate()+parsed.data.calendar_days);
  const day=Number.isFinite(date.valueOf()) && siteDate(date.toISOString().slice(0,10));
  return day ? result('internal_review',day) : result('check_policy');
}
