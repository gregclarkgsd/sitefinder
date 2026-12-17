import { useState } from "react";
import { Button } from "@/components/ui/button";
import { attemptReview, teamCallDay, followUpAdvice } from "../../src/attemptReview.js";
import { siteDate } from "../../src/projectInbox.js";
import { displayDate } from "./projects";
import { ChannelReview, type TeamFocus } from "./team-focus";
import { channelNeedsReview } from "../../src/teamFocus.js";

type Context = {workspace:string; focus:TeamFocus};

function Interval({label,value,set}:{label:string;value:string;set:(value:string)=>void}) {
  return <label className="grid gap-1 min-w-0">{label}
    <input className="field w-full min-w-0" inputMode="numeric" autoComplete="off"
      value={value} onChange={e=>set(e.target.value)}/>
  </label>;
}

const positive=(s:string)=>/^[1-9]\d*$/.test(s) && Number.isSafeInteger(+s) ? +s : null;

function Calculator({focus}:Context) {
  const [count,setCount]=useState("");
  const [last,setLast]=useState("");
  const [retry,setRetry]=useState("");
  const [after,setAfter]=useState("");
  const [review,setReview]=useState("");
  const [email,setEmail]=useState(false);
  const [status,setStatus]=useState("");
  const advice=Object.hasOwn(followUpAdvice,status) ? followUpAdvice[status as keyof typeof followUpAdvice] : null;
  const today=teamCallDay(new Date().toISOString(),focus.time_zone);
  const attempts=positive(count);
  const rule={retry_days:positive(retry),
    review_after:positive(after),review_days:positive(review),consider_email:email};
  const ready=rule.retry_days && rule.review_after && rule.review_days && attempts && siteDate(last) && today && last<=today;
  const result=ready && status==="clear" ? attemptReview(rule,attempts,last,focus.mail,focus.channels) : null;
  const canReview = (key:string) => !focus.channels || channelNeedsReview(focus.channels,key);
  return (
    <div className="grid gap-3 pt-2">
      {focus.channels && <ChannelReview channels={focus.channels} />}
      <p>Check one buyer and one job against your team records. Count outgoing calls with no answer or voicemail
        since the latest conversation or revised quote. Leave out imported history and duplicates.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 min-w-0">Last attempt · {focus.time_zone}
          <input type="date" max={today ?? undefined} className="field min-w-0 w-full"
            value={last} onChange={e=>{setLast(e.target.value);setStatus("")}}/>
        </label>
        <Interval label="Unanswered calls" value={count} set={value=>{setCount(value);setStatus("")}}/>
      </div>
      <fieldset className="space-y-2 min-w-0">
        <legend className="font-medium">Your team’s review intervals</legend>
        <div className="grid gap-2 md:grid-cols-3">
          <Interval label="Retry review in days" value={retry} set={setRetry}/>
          <Interval label="Switch after this many calls" value={after} set={setAfter}/>
          <Interval label="Team review in days" value={review} set={setReview}/>
        </div>
        {focus.mail==="external" && canReview("phone") && canReview("personal_email") && <label className="flex items-start gap-2">
          <input type="checkbox" checked={email} onChange={e=>setEmail(e.target.checked)}/>
          Consider asking for email approval at the team review
        </label>}
      </fieldset>
      <label className="grid gap-1 min-w-0">Owner, replies and commitments
        <select className="field min-w-0 w-full" value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">Checks outstanding</option>
          <option value="promise">Agreed callback or window</option>
          <option value="coordinate_buyer_callback">Callback on another task for this buyer</option>
          <option value="check_callback">Callback missing or older than the call</option>
          <option value="task">Existing task or deadline</option>
          <option value="compare_follow_ups">Several tasks for one invitation</option>
          <option value="coordinate_buyers">Different buyers on one invitation</option>
          <option value="verify_invitation_contacts">Unverified buyer on a shared invitation</option>
          <option value="reconcile_callbacks">Conflicting callback dates</option>
          <option value="verify_follow_up_scope">Unclear which bid a task covers</option>
          <option value="parallel_sequence">Campaign may still be running</option>
          <option value="check_intervening_send">Message sent since a missed call</option>
          <option value="check_campaign_stops">Campaign stops unconfirmed</option>
          <option value="suppression">Contact blocked across channels</option>
          <option value="send_after_stop">Send recorded after a stop</option>
          <option value="hold">Reply, team activity, hold or uncertainty</option>
          <option value="clear">All checked and clear</option>
        </select>
      </label>
      <div role="status" className="rounded-md bg-muted p-2">
        {advice ? advice : status==="promise" ? "Keep the callback. Confirm any vague date with the owner and preserve the existing task."
          : status==="task" ? "Keep the existing task and check its due date. Avoid a second reminder."
          : status==="hold" ? "Pause and check restrictions and recent activity with the owner."
          : !canReview("phone") ? "Call review on hold. Check the team’s phone rules before planning a retry."
          : !ready ? "Use a past or current date and positive whole numbers for the calls and calendar days."
          : !status ? "Confirm ownership, current history, restrictions, other tasks and promises first."
          : result?.day ? <>
            <b>{result.basis==="team_review"?"Team review":"Retry review"} · {displayDate(result.day)}</b>
            {result.day<today && " · Overdue"}
            {result.consider_email_for_approval && <p>Check whether to request approval for an email.</p>}
          </> : "Check the intervals and the team time zone."}
      </div>
      <p className="muted">Manual check only. Closing clears these entries. Nothing is saved, scheduled, sent or authorised.</p>
    </div>
  );
}

export function MissedCalls(props:Context) {
  const [open,toggle]=useState(false);
  return <div className="border-t px-3 py-2 text-xs">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={()=>toggle(!open)}>
      {open?"Close missed call check":"Review unanswered calls"}
    </Button>
    {open && <Calculator {...props}/>}
  </div>;
}
