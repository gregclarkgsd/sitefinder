import { contractorId } from './projectInbox.js';

// Team-visible criteria only. No connector identifiers, write permissions,
// provider credentials or private task data belong in this configuration.
const sources = ['external','not_configured','unknown'];
// Project detail needs only the team's source choices, never an account or a record.
export function correspondencePractice(focus) {
  const practice=value=>sources.includes(value) ? value : 'unknown';
  return {crm:practice(focus?.crm),mail:practice(focus?.mail)};
}
const fields = ['locations','project_types','contractor_ids','packages','time_zone','crm','mail'];
const exact = (obj,keys) => !!obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const normal = value => typeof value==='string' ? value.trim().toLowerCase() : '';
export const sourceProjectType = value => typeof value==='string' && value.length<=80 &&
  /^[\p{L}][\p{L}\p{M}\p{N} &’'()/–-]*$/u.test(value) && value===value.trim() &&
  value.toLowerCase()!=='unknown';
// Team-visible company name searches. Never join these to a project or
// treat them as a verified organisation identifier or a contact list.
export const researchCompany = value => typeof value==='string' && value.length<=120 &&
  value===value.trim() && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'(),.–+-]*$/u.test(value) &&
  /\p{L}/u.test(value) && !/^(?:unknown|none|n\/a)$/i.test(value) && !/ {2}/.test(value);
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

export function validQualification(rule,crm) {
  return sources.includes(crm) && exact(rule,['before_invitation','value_rule','reviewer']) &&
    (['watch','linked_task'].includes(rule.before_invitation) ||
      (rule.before_invitation==='existing_lead' && crm==='external')) &&
    ['none','private_minimum'].includes(rule.value_rule) &&
    ['account_owner','commercial','manager'].includes(rule.reviewer);
}

// Team restrictions can only require review or block a channel. They
// never establish an account, grant, sender, owner or recipient consent.
export const channelKeys = Object.freeze(['phone','personal_email','campaign']);
export const channelChoices = Object.freeze(['unknown','disabled','owner_review','manager_review']);
export function validChannels(value) {
  return exact(value,channelKeys) && channelKeys.every(key=>channelChoices.includes(value[key]));
}
export function reviewRoute(channels,key) {
  if (!validChannels(channels) || !channelKeys.includes(key)) return 'unknown';
  return channels[key];
}
export function channelNeedsReview(channels,key) {
  return ['owner_review','manager_review'].includes(reviewRoute(channels,key));
}
export function channelReview(channels) {
  if (channels===undefined) return {};
  if (!validChannels(channels)) throw Error('Check the selected team contact rules.');
  return {channel_review:{...channels,contact_authorised:false}};
}

export function focusIssues(value) {
  const hasRule=value!=null && Object.hasOwn(value,'qualification');
  const hasChannels=value!=null && Object.hasOwn(value,'channels');
  const hasCompanies=value!=null && Object.hasOwn(value,'research_companies');
  const keys=[...fields];
  if (hasCompanies) keys.push('research_companies');
  if (hasRule) keys.push('qualification');
  if (hasChannels) keys.push('channels');
  if (!exact(value,keys)) return ['Check the team focus fields.'];
  const issues=[];
  if (hasCompanies && (!distinct(value.research_companies,25,researchCompany) || !value.research_companies.length))
    issues.push('Choose 1 to 25 different company names for research. Use up to 120 characters per name, with no links or contact details.');
  if (hasChannels && !validChannels(value.channels))
    issues.push('Choose a review rule for calls, personal email and campaigns.');
  if (hasRule && !validQualification(value.qualification,value.crm))
    issues.push('Choose all three qualification checks. Existing leads require an external CRM.');
  if (!sources.includes(value.crm) || !sources.includes(value.mail)) issues.push('Check the CRM and mail selections.');
  if (!zone(value.time_zone)) issues.push('Choose the team time zone.');
  if (!distinct(value.locations,100)) issues.push('Use up to 100 distinct locations with a name on every line.');
  if (!distinct(value.project_types,40,sourceProjectType,s=>s))
    issues.push('Use up to 40 distinct project types. Start with a letter and leave out “unknown”.');
  if (!distinct(value.contractor_ids,100,id=>typeof id==='string' && /^[1-9]\d{0,63}$/.test(id)))
    issues.push('Use up to 100 distinct CCS contractor IDs with no leading zeros.');
  if (!distinct(value.packages,20,p=>exact(p,['trade','roles']) && label(p.trade),p=>normal(p.trade)))
    issues.push('Give each trade a unique name. Use up to 20 trades.');
  else value.packages.forEach((p,i)=>{
    if (!distinct(p.roles,20) || !p.roles.length)
      issues.push('Trade '+(i+1)+' needs 1 to 20 distinct job titles.');
  });
  if (!issues.length && ![value.locations,value.project_types,value.contractor_ids,value.packages].some(list=>list.length))
    issues.push('Add at least one criterion or remove team focus.');
  return issues;
}
export const validFocus = value => focusIssues(value).length===0;

export function targetTrades(title,focus) {
  return focus.packages.filter(pack=>pack.roles.some(role=>normal(title)===normal(role))).map(pack=>pack.trade);
}

// The coverage endpoint returns the position within the first matching
// package, never a source title. The same title can serve several trades.
export function targetPosition(title,focus) {
  const target_trades=targetTrades(title,focus);
  const first=focus.packages.find(pack=>pack.trade===target_trades[0]);
  return {target_trades,target_role_index:first ? first.roles.findIndex(role=>normal(role)===normal(title)) : null};
}

export function configuredTitle(row,focus) {
  const {target_trades:trades,target_role_index:index}=row;
  if (index===null && trades?.length===0) return null;
  const pack=focus.packages.find(p=>p.trade===trades?.[0]);
  const title=Number.isInteger(index) && pack?.roles[index];
  if (!title || JSON.stringify(targetTrades(title,focus))!==JSON.stringify(trades))
    throw Error('The research results do not match the configured titles. Refresh the workspace.');
  return title;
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

// Object key order is incidental. Array order, including the order of
// shortlist rules, is part of the reviewed settings. No other team is hashed.
export function canonical(value) {
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) throw Error();
    return Array.from(value,canonical);
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
