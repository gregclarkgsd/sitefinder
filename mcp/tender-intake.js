// Private, caller-side comparison. No messages, document links or provider calls.
import { z } from 'zod/v4';
import { compareStamp, instant, observed } from './evidence-time.js';
import { intakeAdvice } from '../src/intakeAdvice.js';
import { bidChoice, bidDeadline, bidStatus, clientBidPlan } from '../src/clientBid.js';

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
const packKey=(row,ref=key(row))=>JSON.stringify([ref,row.revision_id]);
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
  return compareIntake(target.data.crm_configured, input.data, source.data, bound, row=>row.message_id);
}

// A single disputed delivery can change which pack should be priced.
// Scope the hold to the invitation, never to every bidder on the site.
function revisionDisputes(messages,history,rows,identity) {
  const conflicts=new Map(), deliveries=new Map(), kinds=new Map();
  function flag(ref,reason) {
    if (!conflicts.has(ref)) conflicts.set(ref,new Set());
    conflicts.get(ref).add(reason);
  }
  function version(ref,row) {
    const pack=packKey(row,ref);
    if (kinds.has(pack) && kinds.get(pack)!==row.kind) flag(ref,'conflicting_revision');
    kinds.set(pack,row.kind);
    return pack;
  }
  for (const row of rows) {
    const ref=key(row), recorded=new Set();
    for (const entry of row.recorded) {
      if (recorded.has(entry.revision_id)) flag(ref,'conflicting_revision');
      recorded.add(entry.revision_id);
      version(ref,entry);
    }
  }
  function observe(row) {
    const ref=key(row), pack=version(ref,row), message=identity(row);
    const prior=deliveries.get(message);
    if (prior && prior.pack!==pack) {
      flag(prior.ref,'conflicting_message');
      flag(ref,'conflicting_message');
    }
    deliveries.set(message,{ref,pack});
  }
  history.forEach(observe);
  messages.forEach(observe);
  return conflicts;
}

function compareIntake(crmConfigured, messages, snapshot, bound, identity, history=[]) {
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
  const disputes=revisionDisputes(messages,history,state==='checked'?snapshot.rows:[],identity);
  const groups = new Map();
  messages.forEach((row,index)=>{
    const complete = Object.keys(reference).every(k=>row[k]);
    const ref=key(row);
    const pack = complete ? packKey(row,ref) : index;
    const group = groups.get(pack) ?? {row,indices:[],reasons:new Set(disputes.get(ref))};
    groups.set(pack,group);
    group.indices.push(index);
    if (!complete) group.reasons.add('verify_invitation_scope');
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
          if (field === 'deal' && !crmConfigured) {
            if (link.state !== 'not_configured' || link.id) reasons.add('check_crm_configuration');
          } else if (link.state !== 'confirmed') reasons.add(field+'_'+link.state);
          else if (!link.id) reasons.add(field+'_missing');
          if (link.id && uses.get(field+':'+link.id)>1) reasons.add(field+'_reused');
        }
        if (!reasons.size) {
          board_index = match;
          if (!existing.recorded.some(v=>v.revision_id===row.revision_id)) reasons.add('review_'+row.kind);
        }
      }
    }
    return {message_indices:indices,board_index,reasons:[...reasons]};
  });
  return {board_state:state,reviews};
}

// Compare successive batches against the intake owner's independently
// checked history. There is no local ledger or state shared across calls.
const route = z.strictObject({
  source:z.enum(['gmail','outlook','portal','referral']), account_id:id,
});
const batchBinding = {
  ...binding, role:z.enum(['viewer','member','admin']), crm_workspace_id:id.nullable(),
};
const routes=z.array(route).min(1);
const batchTarget=z.strictObject({...batchBinding,routes});
const grant={
  ...batchBinding, state:z.literal('checked'), authorised:z.literal(true),
  checked_at:instant,valid_until:instant,
};
const delivery=notice.extend({...batchBinding,route,observed_at:instant});
const previous=delivery.extend({
  ...reference,
  recorded:z.strictObject({
    at:instant, tender_id:id, folder_id:id, deal_id:id.nullable(),
  }).nullable(),
});
const arrivals=z.strictObject({...grant,rows:z.array(delivery)});
const priorRead=z.strictObject({...grant,routes,rows:z.array(previous)});
const clientBid=z.strictObject({...version,deadline:bidDeadline,status:bidStatus,estimator_id:id.nullable()});
const boardRead=z.strictObject({...grant,rows:z.array(entry.extend({
  ...batchBinding,client_bid:clientBid.optional(),
}))});
const gaps=z.strictObject({...batchBinding,state:z.enum(['denied','stale','unavailable','unknown','incomplete','not_configured'])});
const routeKey=row=>JSON.stringify([row.source,row.account_id]);
const messageKey=row=>JSON.stringify([routeKey(row.route),row.message_id]);

function parse(schema,value) {
  const parsed=schema.safeParse(value);
  check(parsed.success);
  return parsed.data;
}

function verifyRead(target,read,now) {
  const bound=row=>Object.keys(batchBinding).every(k=>row[k]===target[k]);
  check(bound(read));
  if (read.state!=='checked') return read.state;
  check(read.rows.every(bound) && observed(read.checked_at,now) &&
    compareStamp(read.checked_at,read.valid_until)<0);
  return observed(read.valid_until,now) ? 'stale' : 'checked';
}

// Compare all claims before reviewing the incoming batch. A history-only
// conflict must still hold a later copy even when it has a new message ID.
function priorClaims(history,board) {
  const known=new Map(), owners=new Map(), saved=new Map();
  for (const row of history) {
    const ref=key(row), pack=packKey(row);
    if (!known.has(pack)) known.set(pack,'seen');
    if (!row.recorded) continue;
    known.set(pack,'recorded');
    // Keep every recorded claim. Overwriting one kind with a later one
    // would make the result depend on the order of the intake history.
    if (!saved.has(ref)) saved.set(ref,[]);
    saved.get(ref).push(row);
    for (const field of links) {
      const value=row.recorded[field+'_id'];
      if (value===null) continue;
      const token=field+':'+value;
      if (!owners.has(token)) owners.set(token,new Set());
      owners.get(token).add(ref);
    }
  }
  const changed=new Set(), missing=new Set(), byRef=new Map();
  for (const row of board) {
    const ref=key(row);
    byRef.set(ref,row);
    for (const field of links) {
      if (row[field].id===null) continue;
      const earlier=owners.get(field+':'+row[field].id);
      if (earlier && (earlier.size>1 || !earlier.has(ref))) {
        changed.add(ref);
        for (const owner of earlier) changed.add(owner);
      }
    }
  }
  // An older recorded version disappearing, or a replacement folder,
  // affects the entire invitation, including an otherwise new addendum.
  for (const [ref,versions] of saved) {
    const existing=byRef.get(ref);
    const recorded=existing?.recorded ?? [];
    const indexed=new Map();
    for (const version of recorded)
      indexed.set(version.revision_id,indexed.has(version.revision_id) ? null : version.kind);
    for (const version of versions) {
      if (!existing || links.some(field=>existing[field].id!==version.recorded[field+'_id']))
        changed.add(ref);
      if (indexed.get(version.revision_id)!==version.kind) missing.add(ref);
    }
  }
  return row=>{
    const pack=packKey(row), ref=key(row);
    const reasons=[];
    if (changed.has(ref)) reasons.push('intake_links_changed');
    if (missing.has(ref)) reasons.push('recorded_pack_missing');
    return {history:known.get(pack) ?? 'none',reasons};
  };
}

export function reviewTenderBatches(expected,incoming,evidence,prior) {
  const target=parse(batchTarget,expected);
  const input=parse(arrivals,incoming);
  const board=parse(z.union([boardRead,gaps]),evidence);
  const history=parse(z.union([priorRead,gaps]),prior);
  const now=Date.now();
  check(verifyRead(target,input,now)==='checked');
  let board_state=verifyRead(target,board,now);
  let history_state=verifyRead(target,history,now);
  const allowed=new Set(target.routes.map(routeKey));
  check(allowed.size===target.routes.length);
  const covered=(row,source)=>allowed.has(routeKey(row.route)) &&
    compareStamp(row.observed_at,source.checked_at)<=0;
  check(input.rows.every(row=>covered(row,input)));
  if (history.state==='checked') {
    const remaining=new Set(allowed);
    check(history.routes.every(item=>remaining.delete(routeKey(item))) && !remaining.size);
    check(history.rows.every(row=>covered(row,history) && (!row.recorded || (
      (target.crm_workspace_id===null)===(row.recorded.deal_id===null) &&
      compareStamp(row.recorded.at,history.checked_at)<=0))));
    if (compareStamp(history.checked_at,input.checked_at)<0) history_state='stale';
  }
  if (board.state==='checked' && (compareStamp(board.checked_at,input.checked_at)<0 ||
      (history.state==='checked' && compareStamp(board.checked_at,history.checked_at)<0))) board_state='stale';
  const complete=board_state==='checked' && history_state==='checked';
  const lookup=complete ? priorClaims(history.rows,board.rows) : null;
  const snapshot=board_state==='checked' ? board : {state:board_state};
  const bound=row=>Object.keys(batchBinding).every(k=>row[k]===target[k]);
  const batch=compareIntake(target.crm_workspace_id!==null,input.rows,snapshot,bound,messageKey,
    complete?history.rows:[]);
  const reviews=batch.reviews.map(group=>{
    const row=input.rows[group.message_indices[0]];
    const prior=lookup?.(row);
    const reasons=new Set(group.reasons);
    if (history_state!=='checked') reasons.add('history_'+history_state);
    for (const reason of prior?.reasons ?? []) reasons.add(reason);
    const existing=group.board_index!==null;
    const absent=group.reasons.includes('review_'+row.kind);
    const disputed=reasons.has('conflicting_message') || reasons.has('conflicting_revision');
    const history=!prior ? 'unknown' : disputed || prior.reasons.length ? 'conflict' : prior.history;
    const advice=intakeAdvice({
      disputed,
      kind:row.kind,scope:reasons.has('verify_invitation_scope')?'unknown':'matched',
      links:existing?'confirmed':'unknown',board:existing ? (absent?'absent':'recorded') : 'unknown',history,
    });
    if (advice.state==='hold') {
      reasons.delete('review_'+row.kind);
      if (absent && history==='seen') reasons.add('check_intake_owner');
    }
    return {message_indices:group.message_indices,board_index:advice.state==='hold'?null:group.board_index,
      history,reasons:[...reasons],...advice};
  });
  const finished=Date.now();
  check(!observed(input.valid_until,finished) && (!complete ||
    (!observed(board.valid_until,finished) && !observed(history.valid_until,finished))));
  return {board_state,history_state,reviews,creation_authorised:false,contact_authorised:false,
    forwarding_authorised:false,logging_authorised:false};
}

// A private, deliberate second step for a direct client invitation. Keep
// the deadline, decision and estimator out of the ordinary intake result.
const selection=z.strictObject({...batchBinding,...reference,...version,...bidChoice});
export function reviewClientBid(expected,incoming,evidence,prior,request) {
  const target=parse(batchTarget,expected);
  const selected=parse(selection,request);
  check(Object.keys(batchBinding).every(k=>selected[k]===target[k]));
  const input=parse(arrivals,incoming);
  const current=parse(boardRead,evidence);
  const history=parse(priorRead,prior);
  const intake=reviewTenderBatches(target,input,current,history);
  check(intake.history_state==='checked' && intake.board_state==='checked');
  // Even a partially identified addendum could supersede this pack. A
  // known different scope can safely proceed independently.
  const relevant=row=>Object.keys(reference).every(k=>!row[k] || row[k]===selected[k]);
  const groups=intake.reviews.filter(r=>relevant(input.rows[r.message_indices[0]]));
  check(groups.every(r=>r.state==='recorded' && r.board_index!==null));
  const candidates=groups.filter(r=>packKey(input.rows[r.message_indices[0]])===packKey(selected));
  check(candidates.length===1);
  const match=candidates[0];
  const record=current.rows[match.board_index];
  const bid=record.client_bid;
  check(bid && key(record)===key(selected) && input.rows[match.message_indices[0]].kind===selected.kind &&
    bid.revision_id===selected.revision_id && bid.kind===selected.kind);
  // Resolve earlier outstanding deliveries for this invitation, even
  // when the current batch repeats only the already recorded version.
  const versions=new Map();
  for(const version of record.recorded) {
    check(!versions.has(version.revision_id));
    versions.set(version.revision_id,version.kind);
  }
  check(history.rows.every(r=>!relevant(r) || versions.get(r.revision_id)===r.kind));
  const {time_zone,proposal,reason}=selected;
  const now=Date.now();
  check([current,history,input].every(source=>!observed(source.valid_until,now)));
  const estimator=bid.estimator_id===null?'unassigned':bid.estimator_id===target.operator_id?'mine':'other';
  return {...clientBidPlan({time_zone,proposal,reason,deadline:bid.deadline,status:bid.status,
    pack:'current',estimator},now),deadline:bid.deadline,estimator};
}
