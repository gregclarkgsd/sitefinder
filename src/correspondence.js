// Caller-side only. The authenticated source owns the private permalink, the
// account session and all navigation. Only opaque, versioned handles enter here.
import { z } from 'zod/v4';
import { compareStamp } from './projectInbox.js';

const id = z.string().max(200).regex(/^[^\s\x00-\x1f:/?#]+$/);
const instant = z.iso.datetime({offset:true}).refine(value =>
  Number.isFinite(Date.parse(value)) && !/\.\d{7}/.test(value));
const channels = ['deal','email','folder'];
const mailbox = z.strictObject({account_id:id, provider:z.enum(['gmail','outlook'])});
export const invitation = z.strictObject({
  bidder_id:id, package_id:id, invitation_id:id,
  mailbox:mailbox.nullable(), board_id:id.nullable(),
});
const binding = {
  workspace_id:id, operator_id:id, role:z.enum(['admin','member','viewer']),
  site_id:z.string().regex(/^[1-9]\d{0,63}$/), task_id:id.nullable(),
  provider_workspace_id:id.nullable(), ...invitation.shape,
};
const selection = z.strictObject(binding);
const states = ['missing','private','ambiguous','denied','stale','unavailable','unknown','not_configured'];
const target = {...binding, channel:z.enum(channels)};
const match = z.strictObject({
  ...target, record_id:id, revision_id:id,
  authorised:z.literal(true), unique_scope:z.literal(true),
});
const source = z.discriminatedUnion('state',[
  z.strictObject({...target,state:z.enum(states)}),
  z.strictObject({...target,state:z.literal('checked'), checked_at:instant, valid_until:instant,
    matches:z.array(match).max(50)}),
]);

function current(snapshot) {
  const now = new Date().toISOString();
  return compareStamp(snapshot.checked_at,now)<=0 && compareStamp(now,snapshot.valid_until)<0;
}

function review(expected, read, channel) {
  if (!expected.success) return {state:'unavailable'};
  const scope = expected.data;
  if (!({deal:scope.provider_workspace_id, email:scope.mailbox, folder:scope.board_id})[channel])
    return {state:'not_configured'};
  try {
    const result = source.safeParse(read(channel));
    if (!result.success) return {state:'unavailable'};
    const data = result.data;
    const bound = record => record.channel===channel && Object.keys(binding).every(key =>
      key==='mailbox' ? record.mailbox?.account_id===scope.mailbox?.account_id &&
        record.mailbox?.provider===scope.mailbox?.provider : record[key]===scope[key]);
    if (!bound(data)) return {state:'unavailable'};
    if (data.state!=='checked') return {state:data.state};
    if (!current(data)) return {state:'stale'};
    if (!data.matches.every(bound)) return {state:'unavailable'};
    if (!data.matches.length) return {state:'missing'};
    // Never choose a preferred account or the first hit in a search.
    if (data.matches.length!==1) return {state:'ambiguous'};
    const [record] = data.matches;
    return {state:'verified',record,snapshot:data};
  } catch {
    return {state:'unavailable'};
  }
}

// read() checks the active user and current permissions synchronously in a
// trusted local adapter. Do not retain this object across workspace changes.
/** @param {((record: any) => boolean) | undefined} [present] */
export function correspondence(expected, read, present) {
  const scope = selection.safeParse(expected);
  const checks = new Map(channels.map(channel=>[channel,review(scope,read,channel)]));
  function status(channel) {
    const entry = checks.get(channel);
    if (entry?.snapshot && !current(entry.snapshot)) checks.set(channel,{state:'stale'});
    return checks.get(channel);
  }
  return {
    get states() {
      return Object.fromEntries(channels.map(key=>[key,status(key).state]));
    },
    // Explicit human gesture only. The agent receives states, never open().
    open(channel) {
      const first = status(channel);
      if (typeof present!=='function' || !first?.record) return false;
      const next = review(scope,read,channel);
      if (!next.record || first.record.record_id!==next.record.record_id ||
          first.record.revision_id!==next.record.revision_id || !current(first.snapshot) ||
          compareStamp(next.snapshot.checked_at,first.snapshot.checked_at)<0) {
        checks.set(channel,{state:next.record ? 'unavailable' : next.state});
        return false;
      }
      // Refreshing permission may shorten the window, never extend it.
      if (compareStamp(next.snapshot.valid_until,first.snapshot.valid_until)<0)
        checks.set(channel,next);
      try {
        if (present(next.record)===true) return true;
      } catch {
        // Keep adapter errors private.
      }
      checks.set(channel,{state:'unavailable'});
      return false;
    },
  };
}
