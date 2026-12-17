// Human client only. Never accept these inputs from the model or the public
// register. The private adapter owns identity, approvals and current holds.
import { z } from 'zod/v4';
import { checkedConversationReference, compareStamp, contractorId, londonDay, matchesContact,
  recordedAt, siteDate, workspaceSitePattern } from './projectInbox.js';
import { reviewRoute } from './teamFocus.js';

const key=z.string().min(1).max(200).regex(/^[^\s\x00-\x1f:/?#]+$/);
const address=z.email().max(254).regex(/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/);
const instant=z.iso.datetime({offset:true}).refine(v=>!/[.]\d{7}/.test(v));
const binding=z.strictObject({
  workspace_id:key, role:z.enum(['member','admin']), operator_id:key,
  site_id:z.string().regex(/^[1-9]\d{0,63}$/), contractor_id:key, package_id:key,
  trade:z.string().trim().min(1).max(120), project_name:z.string().min(1), contractor_name:z.string().min(1),
  site_checked_at:instant,
  person_id:key, provider:z.enum(['gmail','outlook']), account_id:key,
  review:z.enum(['owner_review','manager_review']),
  from:address, to:address,
  subject:z.string().min(1).max(300).regex(/^[^\x00-\x1f\x7f\u2028\u2029]+$/),
  body:z.string().min(1).max(4000).regex(/^[^\x00-\x09\x0b-\x1f\x7f]+$/),
});
const approval=binding.extend({
  checked_at:instant, valid_until:instant, revision:key, state:z.literal('reviewed'),
  sender_authorised:z.literal(true), recipient_verified:z.literal(true),
  owner_id:key, reviewer_id:key, history:z.literal('checked'),
  campaign:z.literal('clear'), contact_holds:z.tuple([]),
});
const stopped=binding.extend({state:z.enum(['denied','stale','wrong_account','held','needs_review'])});
const response=z.union([stopped,approval]);

function eligible(p,focus,b) {
  const today=londonDay(Date.now());
  return focus?.mail==='external' && reviewRoute(focus.channels,'personal_email')===b.review &&
    p?.Id && workspaceSitePattern.exec(p.Id)?.[1]===b.site_id &&
    contractorId(p)===b.contractor_id && checkedConversationReference(p) &&
    p.Contact.label==='No contact logged' && matchesContact(p,'new_uncontacted') &&
    p.Package?.trade===b.trade && p.Name===b.project_name && p.MainContractor===b.contractor_name &&
    p.SiteDetailsAvailable===true && p.SiteDetailsCheckedAt===b.site_checked_at && recordedAt(p.SiteDetailsCheckedAt,Date.now()) &&
    siteDate(p.SiteStartDate) && siteDate(p.SiteEndDate) && p.SiteEndDate>=today && p.SiteStartDate<=p.SiteEndDate &&
    b.from.toLowerCase()!==b.to.toLowerCase();
}

// The client supplies the specific current project, the selected mailbox,
// an independently reviewed recipient and the exact proposed text. Only
// the human client receives a clipboard value. The status omits both.
export function personalEnquiry(expected,current,read) {
  const parsed=binding.safeParse(expected);
  let state='unavailable', previous, until;
  function stop(reason='unavailable') {
    state=reason;
    return false;
  }
  function check(){
    if(!parsed.success || (previous && state!=='ready')) return false;
    const b=parsed.data;
    try {
      const active=()=>{
        const {project,focus,workspace_id,operator_id,role,account_id,provider}=current();
        return workspace_id===b.workspace_id && operator_id===b.operator_id && role===b.role &&
          account_id===b.account_id && provider===b.provider && eligible(project,focus,b);
      };
      if(!active()) return stop();
      if(until && compareStamp(new Date().toISOString(),until)>=0) return stop('stale');
      const result=response.safeParse(read());
      if(!result.success || !active()) return stop();
      const row=result.data;
      if(!Object.keys(b).every(k=>row[k]===b[k])) return stop();
      if(row.state!=='reviewed') return stop(row.state);
      if(row.owner_id!==b.operator_id || (b.review==='owner_review' && row.reviewer_id!==row.owner_id) ||
          (previous && (row.revision!==previous.revision || row.reviewer_id!==previous.reviewer_id))) return stop();
      if(!until || compareStamp(row.valid_until,until)<0) until=row.valid_until;
      if(!recordedAt(row.checked_at,Date.now()) || !Number.isFinite(Date.parse(until)) ||
          compareStamp(new Date().toISOString(),until)>=0 ||
          (previous && compareStamp(row.checked_at,previous.checked_at)<0)) return stop('stale');
      previous=row;
      state='ready';
      return true;
    } catch { return stop(); }
  }
  check();
  function valid() {
    if(state==='ready' && compareStamp(new Date().toISOString(),until)>=0) stop('stale');
    return state==='ready';
  }
  return {
    get state(){valid();return state;},
    get expires(){return valid()?Date.parse(until):null;},
    contact_authorised:false,
    discard(){stop();},
    copy(kind,confirmedFrom,write){
      if(!valid() || !['address','draft'].includes(kind) || typeof write!=='function' ||
          confirmedFrom!==parsed.data?.from || !check()) return false;
      const b=parsed.data;
      return write(kind==='address'?b.to:b.subject+'\n\n'+b.body);
    },
  };
}
