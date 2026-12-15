import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { companyBuyerChecks, companyGroups, companyGroupKey, companySourceId, portfolioActivity, registerCoverage } from '../src/projectInbox.js';

// Use the directory's role and exact source identity. A name-only group
// must not collect sites carrying an ID, even when their labels match.
const roles={client:'Client',main_contractor:'Main contractor'};
const fields={client:'Client',main_contractor:'MainContractor'};
const hash=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const keyFor=(snapshot,key)=>hash('directory-group-v1',snapshot,key);
const cursorFor=(snapshot,role,query,offset)=>({
  offset,digest:hash('directory-page-v1',snapshot,role,query,offset),
});
const term=query=>(query ?? '').trim().toLowerCase();
const count=n=>Number.isSafeInteger(n) && n>=0;

function links(workspace,revision,snapshot,role,key,checks) {
  const search_projects={
    expected_workspace_id:workspace,...(revision && {expected_revision:revision}),
    task_context_digest:snapshot,company_portfolio:{role,group_digest:keyFor(snapshot,key)},
  };
  return {search_projects,check_buyers:checks===null ? null : {...search_projects,buyer_research:'needs_check'}};
}

export function identityFacts(group) {
  return {listed_names:group.listedNames,shared_names:group.sharedNames,
    unnamed_projects:group.unnamedProjects,check_identity:group.checkIdentity};
}

export function portfolioPage(feed,snapshot,{portfolio_role:role,portfolio_cursor:cursor,query,limit}) {
  const {workspace,stagingRevision,projects}=feed;
  const search=term(query);
  const offset=cursor?.offset ?? 0;
  if (cursor && !isDeepStrictEqual(cursor,cursorFor(snapshot,role,search,offset)))
    throw Error('Company list changed. Restart from the first page.');
  const available=!registerCoverage(projects).missingHistory && projects.every(p=>p.Package!==undefined);
  const groups=companyGroups(projects,[roles[role]])
    .filter(g=>!search || g.listedNames.some(name=>term(name).includes(search)))
    .sort((a,b)=>b.projects.length-a.projects.length || a.name.localeCompare(b.name,'en-GB') ||
      (a.key<b.key ? -1 : a.key>b.key ? 1 : 0));
  if (offset && offset>=groups.length) throw Error('Company page unavailable. Refresh the list.');
  const companies=groups.slice(offset,offset+limit).map(group=>{
    const {name,sourceId,key,projects:jobs}=group;
    const checks=available ? companyBuyerChecks(jobs) : null;
    return {company:name,...identityFacts(group),source_id:sourceId ?? null,name_match_only:!sourceId,
      active_projects:jobs.length,...portfolioActivity(jobs),buyer_checks:checks,
      ...links(workspace,stagingRevision,snapshot,role,key,checks)};
  });
  const next=offset+companies.length;
  return {workspace_id:workspace,task_context_digest:snapshot,portfolio_role:role,
    total_matches:groups.length,projects_without_name:projects.filter(p=>!companyGroupKey(p,roles[role])).length,
    offset,returned:companies.length,companies,
    next_cursor:next<groups.length ? cursorFor(snapshot,role,search,next) : null,
    contact_authorised:false,lookup_authorised:false,
    guidance:'Activity belongs to named jobs. If check_identity is true, verify each listed name and ID separately before matching buyers. Shared names occur in other groups in this role. Unnamed projects with this ID are excluded. Keep name-only groups unconfirmed. Null counts mean unavailable. Repeat the role, query, workspace, revision and task digest with portfolio_cursor for the next page.'};
}

// The key selects within the current authorised feed. It is never a credential.
export function portfolioMembers(projects,snapshot,selector) {
  const group=companyGroups(projects,[roles[selector.role]])
    .find(g=>keyFor(snapshot,g.key)===selector.group_digest);
  if (!group) throw Error('Company group unavailable. Refresh the company list.');
  return new Set(group.projects);
}

export function verifiedPortfolio(page,args,workspace,revision,snapshot) {
  const {portfolio_role:role,portfolio_cursor:cursor,query,limit=25}=args;
  const offset=cursor?.offset ?? 0;
  const search=term(query);
  if (!snapshot || !Object.hasOwn(roles,role) || page.portfolio_role!==role ||
      page.contact_authorised!==false || page.lookup_authorised!==false ||
      !count(page.total_matches) || !count(page.projects_without_name) ||
      !Array.isArray(page.companies) || page.returned!==page.companies.length ||
      page.offset!==offset || page.returned!==Math.min(limit,page.total_matches-offset) ||
      (cursor && !isDeepStrictEqual(cursor,cursorFor(snapshot,role,search,offset)))) return false;
  const next=offset+page.returned;
  if (!isDeepStrictEqual(page.next_cursor,next<page.total_matches ? cursorFor(snapshot,role,search,next) : null)) return false;
  const keys=new Set();
  for (const row of page.companies) {
    const field=fields[role];
    if (!row || typeof row.company!=='string' || !Array.isArray(row.listed_names) ||
        row.listed_names[0]!==row.company || row.listed_names.length>row.active_projects ||
        row.listed_names.some(label=>typeof label!=='string' || !label.trim() ||
          (row.name_match_only && term(label)!==term(row.company))) ||
        !row.listed_names.some(label=>term(label).includes(search)) ||
        new Set(row.listed_names.map(term)).size!==row.listed_names.length ||
        !Array.isArray(row.shared_names) || row.shared_names.some(label=>!row.listed_names.includes(label)) ||
        new Set(row.shared_names).size!==row.shared_names.length ||
        !count(row.unnamed_projects) || row.unnamed_projects>page.projects_without_name ||
        (row.name_match_only && row.unnamed_projects!==0) ||
        row.check_identity!==(row.listed_names.length>1 || row.shared_names.length>0 || row.unnamed_projects>0) ||
        (row.source_id!==null && (typeof row.source_id!=='string' || !companySourceId(row.source_id))) ||
        row.name_match_only!==(row.source_id===null) || !count(row.active_projects) || !row.active_projects ||
        [row.buyer_checks,row.jobs_with_contact,row.jobs_needing_review,row.jobs_still_pricing,row.jobs_with_returned_price]
          .some(n=>n!==null && (!count(n) || n>row.active_projects))) return false;
    const key=companyGroupKey({[field]:row.company,[field+'Id']:row.source_id},roles[role]);
    if (!key || keys.has(key)) return false;
    keys.add(key);
    const expected=links(workspace,revision,snapshot,role,key,row.buyer_checks);
    if (!isDeepStrictEqual(row.search_projects,expected.search_projects) ||
        !isDeepStrictEqual(row.check_buyers,expected.check_buyers)) return false;
  }
  return true;
}

export function verifiedMembers(page,args,snapshot) {
  const {role,group_digest}=args.company_portfolio;
  if (!snapshot || !Object.hasOwn(roles,role) || !isDeepStrictEqual(page.company_portfolio,args.company_portfolio) ||
      !Array.isArray(page.projects) || !count(page.total_matches) || page.offset!==(args.offset ?? 0) ||
      page.returned!==page.projects.length || page.returned!==Math.min(args.limit ?? 25,Math.max(0,page.total_matches-page.offset)))
    return false;
  const field=fields[role];
  return page.projects.every(p=>{
    const key=companyGroupKey({[field]:p?.[role],[field+'Id']:p?.[role+'_id']},roles[role]);
    return key && keyFor(snapshot,key)===group_digest && (args.buyer_research!=='needs_check' ||
      ['possible','recheck','other','missing'].includes(p.buyer_research));
  });
}
