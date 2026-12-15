// Source identifiers stay with the private caller. A task owner, a project
// assignment and a conversation owner can be three different people.
import { compareStamp } from './projectInbox.js';

export function conversationOwnership(operator, taskOwner, record, disputed=false) {
  const relative = id => !id ? 'unknown' : id===operator ? 'mine' : 'colleague';
  const result = (conversation, handover, check) => ({
    task:relative(taskOwner), conversation, handover, check,
  });
  const conflict = () => result('disputed','check','resolve_conversation_owner');
  if (disputed || record?.state==='disputed') return conflict();
  if (record?.state!=='checked')
    return result(record?.state ?? 'unknown','unknown','check_conversation_owner');
  const {owner_id,version,handover}=record;
  if (handover) {
    const {from_id,to_id,base_version,accepted}=handover;
    if (from_id===to_id) return conflict();
    if (!accepted) {
      if (owner_id!==from_id || version!==base_version) return conflict();
      return result(relative(owner_id),'pending','await_handover');
    }
    if (accepted.by_id!==to_id || owner_id!==to_id || accepted.version!==version ||
        version===base_version || compareStamp(accepted.at,handover.requested_at)<0) return conflict();
  }
  const owner=relative(owner_id);
  return result(owner,handover?'accepted':'none',owner==='mine' ? null :
    owner==='colleague' ? 'conversation_with_colleague' : 'check_conversation_owner');
}
