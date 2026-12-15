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
const handle=z.strictObject({record_id:id,revision_id:id});
function snapshot(shape) {
  const match=z.strictObject({...shape,...handle.shape,authorised:z.literal(true),unique_scope:z.literal(true)});
  return z.discriminatedUnion('state',[
    z.strictObject({...shape,state:z.enum(states)}),
    z.strictObject({...shape,state:z.literal('checked'),checked_at:instant,valid_until:instant,
      matches:z.array(match).max(50)}),
  ]);
}
const source=snapshot(target);
const dealBinding={...binding,crm_workspace_id:id};
const dealSource=snapshot({...dealBinding,channel:z.literal('deal')});
const lifetime=z.strictObject({checked_at:instant,valid_until:instant});
const correspondenceScope=selection.extend({crm_workspace_id:id.optional(),task_window:lifetime.optional()});

function current(snapshot) {
  const now = new Date().toISOString();
  return compareStamp(snapshot.checked_at,now)<=0 && compareStamp(now,snapshot.valid_until)<0;
}

function review(expected, read, channel) {
  if (!expected.success) return {state:'unavailable'};
  const scope = expected.data;
  if (!({deal:scope.provider_workspace_id, email:scope.mailbox, folder:scope.board_id})[channel])
    return {state:'not_configured'};
  if (scope.task_window && !current(scope.task_window)) return {state:'stale'};
  const result=channel==='deal' && scope.crm_workspace_id!==undefined
    ? checkedRecord(scope,read,channel,dealSource,dealBinding)
    : checkedRecord(scope,read,channel,source,binding);
  return withinWindow(result,scope.task_window);
}

function withinWindow(result,window) {
  if (!window) return result;
  if (!current(window)) return {state:'stale'};
  if (result.snapshot) {
    if (compareStamp(result.snapshot.checked_at,window.checked_at)<0) return {state:'stale'};
    if (compareStamp(window.valid_until,result.snapshot.valid_until)<0)
      result.snapshot.valid_until=window.valid_until;
  }
  return result;
}

function checkedRecord(scope,read,channel,schema,keys) {
  try {
    const result = schema.safeParse(read(channel));
    if (!result.success) return {state:'unavailable'};
    const data = result.data;
    const bound = record => record.channel===channel && Object.keys(keys).every(key =>
      key==='mailbox' ? record.mailbox?.account_id===scope.mailbox?.account_id &&
        record.mailbox?.provider===scope.mailbox?.provider : record[key]===scope[key]);
    if (!bound(data)) return {state:'unavailable'};
    if (data.state!=='checked') return {state:data.state};
    if (!current(data)) return {state:'stale'};
    if (!data.matches.every(bound)) return {state:'unavailable'};
    if (!data.matches.length) return {state:'missing',snapshot:data};
    // Never choose a preferred account or the first hit in a search.
    if (data.matches.length!==1) return {state:'ambiguous',snapshot:data};
    const [record] = data.matches;
    return {state:'verified',record,snapshot:data};
  } catch {
    return {state:'unavailable'};
  }
}

// read() checks the active user and current permissions synchronously in a
// trusted local adapter. Do not retain this object across workspace changes.
/** @param {((record: any, validUntil:string) => boolean) | undefined} [present] */
export function correspondence(expected, read, present) {
  const scope = correspondenceScope.safeParse(expected);
  return links(channels,channel=>review(scope,read,channel),present);
}

// A task may be in a different system from the CRM. A task's buyer and
// bidder IDs are never substituted for independently matched CRM handles.
export const crmHandles=z.strictObject({
  project:handle.nullable(),company:handle.nullable(),person:handle.nullable(),
});
const kinds=['project','company','person'];
const crmScope=selection.omit({mailbox:true}).extend({
  provider_workspace_id:id,crm_workspace_id:id,person_id:id.nullable(),
});
const crmSelection=crmScope.extend({links:crmHandles,checked_at:instant,valid_until:instant});
const crmSource=snapshot({...crmScope.shape,channel:z.enum(kinds)});

/** @param {((record: any, validUntil:string) => boolean) | undefined} [present] */
export function crmRecords(expected,read,present) {
  const parsed=crmSelection.safeParse(expected);
  return links(kinds,kind=>{
    if (!parsed.success) return {state:'unavailable'};
    const scope=parsed.data;
    if (!current(scope)) return {state:'stale'};
    const handle=scope.links[kind];
    if (!handle || (kind==='person' && !scope.person_id)) return {state:'unknown'};
    const result=withinWindow(checkedRecord(scope,read,kind,crmSource,crmScope.shape),scope);
    if (!result.record) return result;
    const {record}=result;
    if (record.record_id!==handle.record_id) return {state:'unavailable'};
    if (record.revision_id!==handle.revision_id) return {state:'stale'};
    return result;
  },present);
}

function links(channels,lookup,present) {
  const checks = new Map(channels.map(channel=>[channel,lookup(channel)]));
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
      const next = lookup(channel);
      if (!next.record || first.record.record_id!==next.record.record_id ||
          first.record.revision_id!==next.record.revision_id || !current(first.snapshot) ||
          compareStamp(next.snapshot.checked_at,first.snapshot.checked_at)<0) {
        checks.set(channel,{state:next.record ? 'unavailable' : next.state});
        return false;
      }
      // Always remember the newest observation and the earliest expiry.
      // A new grant may tighten either limit independently.
      if (compareStamp(first.snapshot.valid_until,next.snapshot.valid_until)<0)
        next.snapshot.valid_until=first.snapshot.valid_until;
      checks.set(channel,next);
      try {
        if (present(structuredClone(next.record),next.snapshot.valid_until)===true) return true;
      } catch {
        // Keep adapter errors private.
      }
      checks.set(channel,{state:'unavailable'});
      return false;
    },
  };
}
