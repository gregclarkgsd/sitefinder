import { contractorId } from './projectInbox.js';

// Team-visible criteria only. No connector identifiers, write permissions,
// provider credentials or private task data belong in this configuration.
const sources = ['external','not_configured','unknown'];
const fields = ['locations','project_types','contractor_ids','packages','time_zone','crm','mail'];
const exact = (obj,keys) => !!obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const normal = value => typeof value==='string' ? value.trim().toLowerCase() : '';
export const sourceProjectType = value => typeof value==='string' && value.length<=80 &&
  /^[\p{L}][\p{L}\p{M}\p{N} &’'()/–-]*$/u.test(value) && value===value.trim() &&
  value.toLowerCase()!=='unknown';
const label = value => typeof value==='string' && value.trim()===value &&
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'()/.,–+-]{0,79}$/u.test(value);
function distinct(list,max,test=label,key=normal) {
  return Array.isArray(list) && list.length<=max && list.every(test) &&
    new Set(list.map(key)).size===list.length;
}
function zone(value) {
  if (typeof value!=='string' || !/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en',{timeZone:value});
    return true;
  } catch { return false; }
}

export function validFocus(value) {
  return exact(value,fields) && sources.includes(value.crm) && sources.includes(value.mail) &&
    zone(value.time_zone) && distinct(value.locations,100) && distinct(value.project_types,40,sourceProjectType,s=>s) &&
    distinct(value.contractor_ids,100,id=>typeof id==='string' && /^[1-9]\d{0,63}$/.test(id)) &&
    distinct(value.packages,20,p=>exact(p,['trade','roles']) && label(p.trade) &&
      distinct(p.roles,20) && p.roles.length>0,p=>normal(p.trade)) &&
    [value.locations,value.project_types,value.contractor_ids,value.packages].some(list=>list.length);
}

export function targetTrades(title,focus) {
  return focus.packages.filter(pack=>pack.roles.some(role=>normal(title)===normal(role))).map(pack=>pack.trade);
}

// No weights or inferred values. A mismatch remains visible even when
// another field needs checking. Missing evidence never becomes a match.
export function focusFor(project,focus) {
  const missing=[], different=[];
  function compare(key,value,targets,transform=normal) {
    if (!targets.length) return;
    if (!normal(value)) missing.push(key);
    else if (!targets.some(target=>transform(value)===transform(target))) different.push(key);
  }
  compare('location',project.LaId,focus.locations);
  compare('project_type',project.ProjectType,focus.project_types,s=>s);
  compare('main_contractor_id',contractorId(project),focus.contractor_ids);
  compare('trade',project.Package?.trade,focus.packages.map(p=>p.trade));
  const pack=focus.packages.find(p=>normal(p.trade)===normal(project.Package?.trade));
  const role=normal(project.SiteContact?.role);
  return {
    fit:different.length?'outside':missing.length?'check':'match',
    missing,different,trade:pack?.trade ?? null,roles:pack ? [...pack.roles] : [],
    site_role_match:pack && role ? pack.roles.some(title=>normal(title)===role) : null,
  };
}
