import {assignmentLabels,quoteAwards,siteDate,siteQuarterPattern} from './projectInbox.js';

// Only the controls needed to re-run the view. No rows, receipts, permissions or notes.
const choices={
  view:['All projects','Daily review','Since my review','Updated since my review','New yesterday',
    'New last week','New in last 30 days','Updated projects','Finishing in 90 days','Missing dates',
    'Import checks','Site checks needed','New, no contact','Buyer research','Contacted','Due or overdue',
    'Quotes to review','In queue','Needs review'],
  contactFilter:['all','new_uncontacted','unknown','queued','contacted','review','other_job',
    'email_check','bounce','do_not_contact','no_contact_logged','project_tasks'],
  buyerFilter:['all','recorded','recheck','possible','other','missing'],
  quoteFilter:[null,'Overdue','Today','Upcoming','No date'],
  comparison:['',...quoteAwards],
  assignee:['',...Object.keys(assignmentLabels)],
  awardFilter:['','Tender','Live','Unknown','check'],
};
const columns=['Name','seen','MainContractor','LaId','buyer','person','contact','award','packageStart',
  'last','next','schedule','finish'];
const fields=['query','firm','location','projectType'];
const required=[...Object.keys(choices),...fields,'range','sinceReview','since','untilSeen','finish','tradeStart','subset'];
export const registerPeriods=Object.freeze(['yesterday','last_week','7','30','90']);
const exact=(obj,keys)=>obj!=null && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const text=(value,max)=>typeof value==='string' && value.length<=max && !/[\u0000-\u001f\u007f]/.test(value);

function subsetValid(subset) {
  if (subset===null) return true;
  if (!text(subset?.label,400)) return false;
  if (subset.gaps===true) return exact(subset,['label','gaps']);
  if (!exact(subset,['role','label','companyKey']) || !['Client','Main contractor'].includes(subset.role) ||
      !text(subset.companyKey,800)) return false;
  try {
    const key=JSON.parse(subset.companyKey);
    return Array.isArray(key) && key.length===3 && key[0]===subset.role && ['id','name'].includes(key[1]) &&
      text(key[2],350) && !!key[2].trim() && JSON.stringify(key)===subset.companyKey;
  } catch { return false; }
}

function validFilters(f) {
  if (!f || typeof f!=='object') return false;
  const keys=[...required];
  if (Object.hasOwn(f,'sorting')) keys.push('sorting');
  if (Object.hasOwn(f,'rolling')) {
    // An old pair of dates remains fixed even if it happens to match a preset.
    if (!registerPeriods.includes(f.rolling) || f.since!=='' || f.untilSeen!=='') return false;
    keys.push('rolling');
  }
  if (!exact(f,keys)) return false;
  const order=f.sorting;
  return Object.entries(choices).every(([key,options])=>options.includes(f[key])) &&
    fields.every(key=>text(f[key],350)) && subsetValid(f.subset) &&
    typeof f.range==='boolean' && typeof f.sinceReview==='boolean' &&
    [f.since,f.untilSeen].every(date=>date==='' || siteDate(date)) &&
    !(f.since && f.untilSeen && f.since>f.untilSeen) &&
    [f.finish,f.tradeStart].every(q=>q==='' || q==='unknown' || (typeof q==='string' && siteQuarterPattern.test(q))) &&
    (order===undefined || (Array.isArray(order) && order.length<=columns.length &&
      order.every(rule=>exact(rule,['id','desc']) && columns.includes(rule.id) && typeof rule.desc==='boolean') &&
      new Set(order.map(rule=>rule.id)).size===order.length));
}

export const maxPrivateViews=20;
export function validPrivateViews(entries) {
  return Array.isArray(entries) && entries.length<=maxPrivateViews &&
    entries.every(entry=>exact(entry,['name','filters']) && text(entry.name,48) && entry.name.length>0 &&
      entry.name===entry.name.trim().replace(/\s+/g,' ') && validFilters(entry.filters)) &&
    new Set(entries.map(entry=>entry.name.toLowerCase())).size===entries.length &&
    new TextEncoder().encode(JSON.stringify(entries)).length<=60000;
}
export const validViewRevision=value=>typeof value==='string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export function validViewList(data) {
  return exact(data,['revision','entries']) && validPrivateViews(data.entries) &&
    (validViewRevision(data.revision) || (data.revision===null && data.entries.length===0));
}
export function validViewChange(data) {
  return exact(data,['revision','entries']) && validPrivateViews(data.entries) &&
    (validViewRevision(data.revision) || (data.revision===null && data.entries.length>0));
}
