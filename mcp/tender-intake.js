// Private, caller-side comparison. No messages, document links or provider calls.
import { z } from 'zod/v4';
import { compareStamp, instant, observed } from './evidence-time.js';

const id = z.string().max(200).regex(/^[^\s\x00-\x1f]+$/);
const binding = {workspace_id:z.guid(), board_id:id, operator_id:id, intake_owner_id:id};
const scope = z.strictObject({...binding, crm_configured:z.boolean()});
const reference = {project_id:id, bidder_id:id, package_id:id, invitation_id:id};
const version = {kind:z.enum(['invitation','revision','addendum']), revision_id:id};
const notice = z.strictObject({
  ...binding, ...version, message_id:id,
  project_id:id.nullish(), bidder_id:id.nullish(), package_id:id.nullish(), invitation_id:id.nullish(),
});
const link = z.strictObject({
  id:id.nullable(), state:z.enum(['confirmed','missing','unconfirmed','ambiguous','not_configured']),
});
const entry = z.strictObject({
  ...binding, ...reference, tender:link, deal:link, folder:link,
  recorded:z.array(z.strictObject(version)),
});
const board = z.union([
  z.strictObject({state:z.enum(['not_configured','unavailable','denied','unknown','stale','incomplete'])}),
  z.strictObject({...binding, state:z.literal('checked'), checked_at:instant,
    valid_until:instant, rows:z.array(entry)}),
]);

function check(ok) {
  if (!ok) throw Error('Cannot verify tender intake. Discard the comparison and check the authorised sources.');
}
const key = row => JSON.stringify(Object.keys(reference).map(k=>row[k]));
const links = ['tender','deal','folder'];

// A board index is only an existing private record to inspect. A new pack
// still needs its own review, even when the underlying tender is confirmed.
export function reviewTenderIntake(expected, messages, evidence) {
  const target = scope.safeParse(expected);
  const input = z.array(notice).safeParse(messages);
  const source = board.safeParse(evidence);
  check(target.success && input.success && source.success);
  const bound = row => Object.keys(binding).every(k=>row[k] === target.data[k]);
  check(input.data.every(bound));
  const snapshot = source.data;
  let state = snapshot.state;
  const matches = new Map(), uses = new Map();
  if (state === 'checked') {
    check(bound(snapshot) && snapshot.rows.every(bound));
    const now = Date.now();
    check(observed(snapshot.checked_at,now) && compareStamp(snapshot.checked_at,snapshot.valid_until)<0);
    if (observed(snapshot.valid_until,now)) state = 'stale';
    else snapshot.rows.forEach((row,index)=>{
      const ref = key(row);
      matches.set(ref, matches.has(ref) ? null : index);
      for (const field of links) {
        const value = row[field].id;
        if (!value) continue;
        const token = field + ':' + value;
        uses.set(token,(uses.get(token) ?? 0)+1);
      }
    });
  }

  // A forwarded copy can have a different message ID. Group only by the
  // verified invitation, commercial scope and pack, never by site alone.
  const groups = new Map(), seen = new Map();
  input.data.forEach((row,index)=>{
    const complete = Object.keys(reference).every(k=>row[k]);
    const pack = complete ? JSON.stringify([key(row),row.revision_id]) : index;
    const group = groups.get(pack) ?? {row,indices:[],reasons:new Set()};
    groups.set(pack,group);
    group.indices.push(index);
    if (!complete) group.reasons.add('verify_invitation_scope');
    if (group.row.kind !== row.kind) group.reasons.add('conflicting_revision');
    const prior = seen.get(row.message_id);
    if (prior && prior !== group) {
      prior.reasons.add('conflicting_message');
      group.reasons.add('conflicting_message');
    }
    seen.set(row.message_id,group);
  });

  const reviews = Array.from(groups.values(),({row,indices,reasons})=>{
    const match = matches.get(key(row));
    let board_index = null;
    if (state !== 'checked') reasons.add('board_'+state);
    else if (!reasons.size) {
      if (match === undefined) reasons.add('check_intake_owner');
      else if (match === null) reasons.add('ambiguous_tender');
      else {
        const existing = snapshot.rows[match];
        for (const field of links) {
          const link = existing[field];
          if (field === 'deal' && !target.data.crm_configured) {
            if (link.state !== 'not_configured' || link.id) reasons.add('check_crm_configuration');
          } else if (link.state !== 'confirmed') reasons.add(field+'_'+link.state);
          else if (!link.id) reasons.add(field+'_missing');
          if (link.id && uses.get(field+':'+link.id)>1) reasons.add(field+'_reused');
        }
        const saved = existing.recorded.filter(v=>v.revision_id === row.revision_id);
        if (saved.length>1 || (saved.length && saved[0].kind !== row.kind))
          reasons.add('conflicting_revision');
        if (!reasons.size) {
          board_index = match;
          if (!saved.length) reasons.add('review_'+row.kind);
        }
      }
    }
    return {message_indices:indices,board_index,reasons:[...reasons]};
  });
  return {board_state:state,reviews};
}
