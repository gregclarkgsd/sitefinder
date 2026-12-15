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
  return { state: rows.length ? 'matched' : 'unmatched', rows, domains };
}
