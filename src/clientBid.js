import { z } from 'zod/v4-mini';
import { teamCallDay } from './attemptReview.js';
import { siteDate } from './projectInbox.js';
import { disputedPackAdvice } from './intakeAdvice.js';

export const declineReasons = Object.freeze({
  capacity:'Estimating or delivery capacity', timing:'Insufficient time to return',
  scope:'Outside our scope', terms:'Commercial terms', risk:'Delivery risk',
  location:'Outside our area', conflict:'Conflict of interest',
});

const day=z.string().check(z.refine(value=>siteDate(value)!==null));
export const bidDeadline=z.nullable(z.union([
  z.strictObject({day}),
  z.strictObject({day,
    time:z.string().check(z.regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
    offset:z.string().check(z.regex(/^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/),z.refine(s=>s!=='-00:00')),
  }),
]));
export const bidStatus=z.enum(['pending','pricing','submitted','declined','withdrawn','unknown']);
export const bidChoice={
  time_zone:z.string().check(z.regex(/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/)),
  proposal:z.enum(['undecided','bid','decline']),
  reason:z.nullable(z.enum(Object.keys(declineReasons))),
};
const evidence=z.strictObject({
  ...bidChoice, deadline:bidDeadline, status:bidStatus,
  estimator:z.enum(['mine','other','unassigned','unknown']),
  pack:z.enum(['current','unconfirmed','changed']),
});

function deadlineState(deadline,zone,now) {
  if (!deadline) return 'unknown';
  const today=teamCallDay(new Date(now).toISOString(),zone);
  if (!today) return 'unknown';
  if (!deadline.time) return deadline.day<today?'passed':deadline.day===today?'check_time':'upcoming';
  // Exact returns use the offset printed on the invitation, even when
  // the team views the cutoff on a different local day.
  const cutoff=deadline.day+'T'+deadline.time+':00'+deadline.offset;
  if (Date.parse(cutoff)<=now) return 'passed';
  return teamCallDay(cutoff,zone)===today?'today':'upcoming';
}

const existing={
  pricing:'Pricing is underway. Check the existing estimate and owner before any change.',
  submitted:'Already submitted. Verify the receipt on the same tender.',
  declined:'Already declined. Keep the recorded reason and avoid a second decision.',
  withdrawn:'Invitation withdrawn. Verify any replacement before reconsidering.',
};

// This is a private recommendation only. The original board owns the
// decision, authority, audit history and any response to the client.
export function clientBidPlan(input,now=Date.now()) {
  const parsed=evidence.safeParse(input);
  const timing=parsed.success ? deadlineState(parsed.data.deadline,parsed.data.time_zone,now) : 'unknown';
  const result=(state,heading,detail,reason=null)=>({
    timing,state,heading,detail,reason,decision_authorised:false,contact_authorised:false,
    recommendation:state==='recommend_bid' || state==='recommend_decline'
      ? 'Internal bid review · '+heading+(reason?' · '+declineReasons[reason]:'')+'. Tender owner approval pending.'
      : null,
  });
  const hold=detail=>result('hold','Check before deciding',detail);
  if (!parsed.success) return hold('Verify the date, cutoff, time zone and decision details.');
  const {pack,estimator,status,proposal,reason}=parsed.data;
  if (pack==='changed') return hold(disputedPackAdvice);
  if (pack!=='current') return hold('Check the current invitation, revisions and original folder with the intake owner.');
  if (status==='unknown') return hold('Check the current decision on the tender board.');
  if (status!=='pending') return result('existing','Use the existing decision',existing[status]);
  if (estimator==='other') return hold('Another estimator owns this bid. Coordinate with them before preparing a decision.');
  if (estimator!=='mine') return hold('Ask the intake owner to confirm who is assessing this invitation.');
  if (timing==='unknown') return hold('Verify the submission deadline and time zone in the original invitation.');
  if (timing==='passed') return hold('The recorded deadline has passed. Check for a submission or a confirmed extension.');
  if (timing==='check_time') return hold('Due today. Verify the exact cutoff and UTC offset before relying on this date.');
  if (proposal==='decline' && reason) return result('recommend_decline','Recommend declining',
    'Review the reason with the tender owner. Keep the decision on the existing tender.',reason);
  if (proposal==='bid' && !reason) return result('recommend_bid','Recommend bidding',
    'Review capacity, scope and sign-off with the tender owner before starting the estimate.');
  return hold(proposal==='decline'?'Choose a reason for declining.':'Check the scope and capacity, then choose a recommendation.');
}
