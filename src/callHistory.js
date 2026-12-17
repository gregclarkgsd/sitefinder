// Caller-only projections of already permission-checked records. Never
// treat an imported activity or a missed attempt as a conversation.
import { compareStamp } from './projectInbox.js';
import { teamCallDay } from './attemptReview.js';

// Input is deduplicated native history for this task and verified person.
// Only inspect activity since the start of the agreed local calendar day.
export function callbackActivity(calls,day,zone) {
  if (!Array.isArray(calls)) return 'unavailable';
  const evidence=new Set();
  for (const {at,outcome,direction} of calls) {
    const date=teamCallDay(at,zone);
    if (!date) { evidence.add('verify'); continue; }
    if (date<day) continue;
    if (['objection','opt_out','leaver'].includes(outcome)) return 'restricted';
    if (['spoke','price_acknowledged'].includes(outcome)) evidence.add('conversation');
    else if (outcome==='callback_agreed') evidence.add('agreement');
    else if (direction==='outgoing' && ['no_answer','voicemail'].includes(outcome)) evidence.add('attempt');
    else evidence.add('verify');
  }
  return evidence.size>1?'verify':evidence.values().next().value ?? 'none_recorded';
}

export function callSummary(state, history) {
  const calls=state==='checked' && Array.isArray(history?.calls) ? history.calls : null;
  const imported=Array.isArray(history?.imported) ? history.imported : null;
  /** @param {{at:string,outcome:string}[] | null} rows */
  const entries=rows=>rows?.map(({at,outcome})=>({at,outcome}))
    .sort((a,b)=>compareStamp(b.at,a.at)) ?? null;
  const current=entries(calls);
  const conversation=current?.find(item=>['spoke','price_acknowledged','callback_agreed'].includes(item.outcome)) ?? null;
  // Exact retries have already been collapsed by native identity. Distinct
  // records at the same instant cannot be sequenced by their input order.
  const tied = current?.find((item,i)=>i>0 && compareStamp(item.at,current[i-1].at)===0 &&
    (!conversation || compareStamp(item.at,conversation.at)>=0));
  const disputed = conversation && current?.some(item=>item!==conversation &&
    compareStamp(item.at,conversation.at)===0);
  const unanswered=current?.filter(item=>['no_answer','voicemail'].includes(item.outcome) &&
    (!conversation || compareStamp(item.at,conversation.at)>0));
  return {
    source:state, current, imported:entries(imported),
    latest_conversation:conversation && !disputed ? {...conversation} : null,
    unanswered_since:tied ? null : unanswered?.length ?? null,
    check_call_order:Boolean(tied),
  };
}

// Compare only authorised tasks linked to the same verified person within
// this provider account, board and bidder. Never join by title or company.
export function buyerProjects(selected, linked) {
  const {board_id,bidder_id}=selected.invitation ?? {};
  if (!selected.person_id || !board_id || !bidder_id) return null;
  const sites=new Map();
  for (const {row,site,index} of linked) {
    if (!site || row.person_id!==selected.person_id || row.invitation?.board_id!==board_id ||
        row.invitation.bidder_id!==bidder_id || site.site_id===selected.site_id) continue;
    if (!sites.has(site.site_id)) sites.set(site.site_id,{
      site_id:site.site_id, project:site.project ?? null, task_indices:[], review_required:false,
      status:site.site_status==='open' && site.site_check_needed===false ? 'open' :
        site.site_status==='closed' ? 'closed' : 'check',
    });
    const job=sites.get(site.site_id);
    job.task_indices.push(index);
    if (job.status!=='open' || site.review_required!==false) job.review_required=true;
  }
  return [...sites.values()];
}
