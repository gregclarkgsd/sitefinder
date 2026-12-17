import { londonDay, recordedAt, siteDate } from './projectInbox.js';

// Narrow one authorised result set. These strings are search criteria, never
// company identifiers or evidence of a person's current employer.
const normal = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

/**
 * @template {{company: string, domain: string}} T
 * @param {T[]} records
 * @param {string} company
 * @param {string} domain
 */
export function companyResearch(records, company, domain) {
  const name = normal(company);
  const host = normal(domain);
  const named = name ? records.filter(r => normal(r.company) === name) : [];
  const groups = new Set(named.map(r => normal(r.domain)));
  const domains = [...groups].filter(Boolean).sort();
  if (!name) return { state: 'empty', rows: [], domains };
  if (!host && groups.size > 1) return { state: 'ambiguous', rows: [], domains };
  const rows = host ? named.filter(r => normal(r.domain) === host) : named;
  return { state: rows.length ? 'matched' : 'unmatched', rows, domains,
    ...(host && (groups.size>1 || groups.has('')) ? {narrowed:true} : {}) };
}

// Derive fixed flags at the workspace boundary. No CRM IDs, email
// addresses, provider payloads or untrusted source labels leave it.
export function researchSignals(comparison, emailStatus, kind) {
  return {
    crm_match: comparison === 'already_in_attio' || comparison === 'pipedrive_only',
    crm_unresolved: !['already_in_attio','pipedrive_only','missing_from_both'].includes(comparison),
    email_evidence: ['public_email_found','licensed_business_email_found'].includes(emailStatus),
    licensed: emailStatus === 'licensed_business_email_found',
    apollo: kind === 'apollo',
  };
}

export function findingDay(value, now=Date.now()) {
  const date = siteDate(value) || (recordedAt(value,now) && londonDay(value));
  return date && date <= londonDay(now) ? date : null;
}

// Use all matching findings, including decisions hidden by text, role or
// status filters. Never let a recent rejection refresh older evidence.
/** @param {{state:string,rows:{title:string|null,decision:string,foundAt:string|null}[]}} scope
 * @param {string[]} roles
 * @param {number} [now]
 * @param {string} [since] */
export function companyTitleChecks(scope,roles,now=Date.now(),since) {
  if (since!==undefined && (!siteDate(since) || since>londonDay(now)))
    throw Error('Choose a finding date up to today in London.');
  if (!['matched','unmatched'].includes(scope.state)) return null;
  return roles.map(title=>{
    const rows=scope.rows.filter(row=>normal(row.title)===normal(title));
    const retained=rows.filter(row=>row.decision!=='rejected');
    const days=retained.map(row=>findingDay(row.foundAt,now)).filter(Boolean).sort();
    const rejected=rows.length-retained.length;
    const approved=retained.filter(row=>row.decision==='approved').length;
    const to_review=retained.length-approved;
    const undated=retained.length-days.length;
    const before=since ? days.filter(day=>day<since).length : 0;
    return {title,approved,to_review,rejected,undated,
      ...(since ? {date_check:retained.length ? {before,since:days.length-before,undated} : null} : {}),
      latest_found_day:days.at(-1) ?? null,
      state:!rows.length ? 'no_finding' : !retained.length ? 'rejected_only' :
        to_review ? 'review_required' : 'reviewed'};
  });
}

// Compare finding dates independently of review status. Count records,
// never infer a count of distinct people or a period of validity.
/** @param {string} [since] */
export function teamResearch(rows,companies,pack,now=Date.now(),since) {
  return {
    trade:pack.trade,titles:[...pack.roles],
    ...(since!==undefined ? {research_since:since} : {}),
    companies:companies.map(company=>{
      const scope=companyResearch(rows,company,'');
      const checks=companyTitleChecks(scope,pack.roles,now,since);
      return {company,state:scope.state,
        ...(since!==undefined ? {date_checks:checks?.map(check=>check.date_check) ?? null} : {}),
        title_states:checks
        ? checks.map(check=>check.state==='reviewed' && check.undated ? 'check_date' : check.state)
        : null};
    }),
    current_crm:'not_checked',lookup_authorised:false,contact_authorised:false,
  };
}

// Count findings, never people or previous charges. Use the entire company
// before text, role, decision or page filtering. A role change can describe
// the same person. Do not join on a shared domain or name alone.
export function researchReview(scope, role, provider, maxCredits, now=Date.now()) {
  const available=scope.state==='matched';
  const rows=scope.rows;
  const days=rows.map(row=>findingDay(row.foundAt,now)).filter(Boolean).sort();
  const latest=days.at(-1);
  const count=field=>rows.filter(row=>row.signals[field]).length;
  const totals={
    findings:rows.length,
    in_role:role ? rows.filter(row=>row.role===role).length : null,
    excluded:rows.filter(row=>row.decision==='rejected').length,
    undecided:rows.filter(row=>['pending','investigate'].includes(row.decision)).length,
    undated:rows.length-days.length,
    latest_age_days:latest ? (Date.parse(londonDay(now))-Date.parse(latest))/86400000 : null,
    crm_match:count('crm_match'), crm_unresolved:count('crm_unresolved'),
    email_evidence:count('email_evidence'), licensed:count('licensed'), apollo:count('apollo'),
  };
  const proposed=['apollo','lusha','lemlist'].includes(provider) ? provider : null;
  const credits=proposed && Number.isSafeInteger(maxCredits) && maxCredits>=0 ? maxCredits : null;
  return {
    company:available ? totals : null,
    other_domains:scope.state==='ambiguous' || scope.narrowed===true ||
      (scope.state==='unmatched' && scope.domains.length>0),
    proposed_provider:proposed, proposed_max_credits:credits,
    check_provider_overlap:proposed==='lusha' || proposed==='lemlist',
    prior_charges:'unknown', current_crm:'not_checked',
    lookup_authorised:false, field_change_authorised:false,
  };
}
