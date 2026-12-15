import { createClient } from '@supabase/supabase-js';
import { contractorNameKey, workspaceSitePattern } from './src/projectInbox.js';
import { sourceMarkerFacts } from './workspace-discovery.js';
import { ccsIdentityIndex } from './supabase/functions/_shared/sync-safety.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const pageSize = 500;

export function workspaceMode(value) {
  if (value === undefined || value === 'legacy') return false;
  if (value === 'workspace') return true;
  throw new Error('Invalid SITEFINDER_ACCESS_MODE');
}

// Always use the caller's session so database RLS rechecks membership on every
// query. Never reuse a Supabase client or role decision between requests.
export async function resolveWorkspace({ url, key, token, user, requested }) {
  if (!user?.id || user.is_anonymous || !token || !uuid.test(user.id)) return null;
  if (requested !== undefined && !uuid.test(requested)) return null;
  const db = createClient(url, key, { accessToken: async () => token });
  return currentMembership(db,user.id,requested);
}

async function currentMembership(db,userId,requested) {
  let memberships = db.from('tenant_members').select('tenant_id,role').eq('user_id',userId);
  if (requested) memberships = memberships.eq('tenant_id',requested);
  const {data, error} = await memberships.limit(2);
  if (error) throw error;
  if (data?.length !== 1) return null;
  const {tenant_id: id, role} = data[0];
  if (!uuid.test(id) || (requested && requested.toLowerCase() !== id)) return null;
  if (!['admin','member','viewer'].includes(role)) return null;
  return {id,role,db,userId,requested};
}

// RLS checks each query, but earlier pages may already be in memory when
// a membership changes. Recheck the original selection before returning data.
export async function stillAdmin({db,id,userId,requested}) {
  const current=await currentMembership(db,userId,requested);
  return current?.id===id && current.role==='admin';
}

export async function stillSelected({db,id,userId,requested,role}) {
  const current = await currentMembership(db,userId,requested);
  // Do not return rows paired with stale permissions, e.g. an edit flag
  // calculated before the member became a viewer during a long read.
  return current?.id === id && current.role === role;
}

// A preview requires more than membership: a viewer may still read projects
// after losing the right to view a handoff. Check both at response time.
export async function canReturnPreview({db,id,userId,requested}) {
  const current = await currentMembership(db,userId,requested);
  return current?.id === id && ['admin','member'].includes(current.role);
}

function projects({db,id}, fields, options) {
  return db.from('ccs_projects').select(fields,options).eq('tenant_id',id).eq('is_active',true);
}

// Read before the first page and again after the final history query. Do
// not attach a new receipt to an older or mixed register.
export async function lastImport({db,id}) {
  const {data:r,error}=await db.from('workspace_imports')
    .select('tenant_id,captured_at,imported_at,baseline,accepted,new_projects,changed_projects')
    .eq('tenant_id',id).order('captured_at',{ascending:false}).limit(1).maybeSingle();
  if (error) throw Error('Cannot verify import');
  if (!r) return null;
  const captured=Date.parse(r.captured_at), imported=Date.parse(r.imported_at);
  if (r.tenant_id!==id || !(captured<=imported && imported<=Date.now()) ||
      typeof r.baseline!=='boolean' || r.accepted<1 ||
      ![r.accepted,r.new_projects,r.changed_projects].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      r.new_projects+r.changed_projects>r.accepted) throw Error('Invalid import receipt');
  return {capturedAt:r.captured_at,importedAt:r.imported_at,baseline:r.baseline,
    accepted:r.accepted,added:r.new_projects,changed:r.changed_projects};
}

// The source capture identifies the batch. FirstSeenAt is recorded by the
// database during import, so compare it to the saved *import* time instead.
export async function reviewedThrough({db,id,userId}) {
  const {data,error}=await db.from('workspace_register_reviews')
    .select('tenant_id,user_id,workspace_imports!inner(imported_at)')
    .eq('tenant_id',id).eq('user_id',userId)
    .order('captured_at',{ascending:false}).limit(1).maybeSingle();
  if (error) throw Error('Review unavailable');
  if (!data) return null;
  const stamp=data.workspace_imports?.imported_at;
  if (data.user_id!==userId || data.tenant_id!==id || !(Date.parse(stamp)<=Date.now()))
    throw Error('Invalid review receipt');
  return stamp;
}

// The upstream feed isn't the register contract. Never pass through raw JSON,
// CRM identifiers, recipients or upstream claims about a workspace's activity.
const markerFields = ['Name','MainContractor','MainContractorId','Client','ClientId','LaId','Latitude','Longitude'];
const detailFields = [...markerFields,'SiteName','Address','LocalAuthority','Summary','ContractorText','LastVisitDate'];
const contactFields = ['SiteManagerFirstName','SiteManagerLastName','SiteManagerJobTitle','SiteManagerPhone'];

// Decide before serialisation: People, the project grid and MCP all use
// these projections. A retained detail blob alone is not a site check.
function siteEvidence(row, includeChecks, detailClosed, receipt) {
  if (!includeChecks) return {};
  const stamp = row.detail_last_checked_at;
  if (typeof row.site_closed !== 'boolean' ||
      (detailClosed != null && detailClosed !== row.site_closed) ||
      typeof stamp !== 'string' || !(Date.parse(stamp) <= Date.now()))
    return {SiteDetailsCheckedAt:null};
  // undefined: history without the import overlay. null: the overlay is
  // enabled but no successful import is known. A newer marker batch is
  // not a fresh check of retained details, nor proof a job has closed.
  if (receipt === null || (receipt && beforeCapture(stamp, receipt.capturedAt)))
    return {SiteDetailsCheckedAt:null, PreviousSiteCheckAt:stamp};
  return {SiteDetailsCheckedAt:stamp};
}

function beforeCapture(stamp, capture) {
  const delta = Date.parse(stamp) - Date.parse(capture);
  if (delta !== 0) return !(delta > 0);
  // PostgreSQL timestamps carry microseconds; Date.parse drops the last three.
  const tail = s => (s.match(/\.(\d+)/)?.[1] || '').padEnd(6,'0').slice(3,6);
  return tail(stamp) < tail(capture);
}
const numericFields = new Set(['Latitude','Longitude','ClientId','MainContractorId']);
function published(record, fields) {
  const result = {};
  for (const key of fields) {
    const value = record?.[key];
    if (typeof value === 'string') result[key] = value;
    else if (Number.isFinite(value)) result[key] = numericFields.has(key) ? value : String(value);
  }
  return result;
}

// The composite key gives PostgREST a one-to-one join under the caller's RLS.
const packageFields = ',package:project_package_evidence(tenant_id,project_id,trade,stage,stage_source,' +
  'awarded_to,quote_status,priced_for,quote_source,trade_start_quarter,programme_source,buyer,buyer_source)';
function validQuote({quote_status,priced_for,quote_source}) {
  if (quote_status === null) return priced_for === null && quote_source === null;
  return ['Pricing','Returned'].includes(quote_status) &&
    [priced_for,quote_source].every(value => typeof value === 'string' && value.trim());
}
function packageEvidence(row, enabled) {
  if (!enabled) return {};
  if (row.package === null) return {Package:null};
  const item = row.package;
  if (!item || item.tenant_id !== row.tenant_id || item.project_id !== row.project_id ||
      !['Tender','Live'].includes(item.stage) || !contractorNameKey(item.stage_source) ||
      !contractorNameKey(item.trade) || !validQuote(item) ||
      (item.stage === 'Live' ? !contractorNameKey(item.awarded_to) : item.awarded_to !== null))
    throw Error('Invalid package evidence');
  const {trade,stage,stage_source,awarded_to,quote_status,priced_for,quote_source,
    trade_start_quarter,programme_source,buyer,buyer_source} = item;
  const listed = row.source_data?.MainContractor;
  const check_contractor = Boolean(awarded_to && [listed,priced_for].some(name =>
    contractorNameKey(name) && contractorNameKey(name) !== contractorNameKey(awarded_to)));
  return {Package:{trade,stage,stage_source,awarded_to,quote_status,priced_for,quote_source,
    trade_start_quarter,programme_source,buyer,buyer_source,check_contractor}};
}

export async function workspaceProjects(workspace, includeChecks=false, receipt, packages=false) {
  const rows = [];
  const seen = new Set();
  let cursor, total;
  for (;;) {
    let query = projects(workspace,'tenant_id,project_id,source_data,site_start_date,site_end_date,site_closed'+
      (includeChecks ? ',detail_last_checked_at,closed:detail_data->SiteClosed,'+
        'given:detail_data->>SiteManagerFirstName,family:detail_data->>SiteManagerLastName,job:detail_data->>SiteManagerJobTitle' : '') +
      (packages ? packageFields : ''),
      cursor ? {} : {count:'exact'})
      .order('project_id').limit(pageSize);
    if (cursor) query = query.gt('project_id',cursor);
    const {data,error,count} = await query;
    if (error || !Array.isArray(data)) throw new Error('Workspace query failed');
    if (!cursor) total=count;
    if (!Number.isSafeInteger(total) || total<0 || rows.length+data.length>total
        || (!data.length && rows.length<total)) throw new Error('Incomplete workspace result');
    for (const row of data) {
      if (row.tenant_id !== workspace.id) throw new Error('Workspace mismatch');
      if (typeof row.project_id !== 'string' || !workspaceSitePattern.test(row.project_id) ||
          seen.has(row.project_id)) throw new Error('Invalid project cursor');
      seen.add(row.project_id);
      const evidence=siteEvidence(row,includeChecks,row.closed,receipt);
      const name=evidence.SiteDetailsCheckedAt && !row.site_closed && [row.given,row.family].filter(Boolean).join(' ').trim();
      rows.push({...published(row.source_data,markerFields),Id:row.project_id,
        ...sourceMarkerFacts(row.source_data,row.project_id,receipt),
        ...evidence, ...packageEvidence(row,packages),
        SiteContact:name ? {name,role:row.job||'Site contact'} : undefined,
        SiteStartDate:row.site_start_date,
        SiteEndDate:row.site_end_date,SiteClosed:row.site_closed});
    }
    if (rows.length === total) {
      ccsIdentityIndex(seen);
      return rows;
    }
    cursor = data.at(-1).project_id;
  }
}

export async function workspaceDetail(workspace, number, includeChecks=false, receipt, packages=false) {
  if (typeof number !== 'string' || workspaceSitePattern.exec(number)?.[1] !== number) return null;
  const {data,error} = await projects(workspace,'tenant_id,project_id,source_data,detail_data,site_closed,site_start_date,site_end_date'+
    (includeChecks ? ',detail_last_checked_at' : '') + (packages ? packageFields : ''))
    .in('project_id',[number,'site'+number]).limit(2);
  if (error) throw new Error('Workspace detail unavailable');
  if (data?.length !== 1 || data[0].tenant_id !== workspace.id) return null;
  const row=data[0];
  if (row.project_id !== number && row.project_id !== 'site'+number) return null;
  if (!row.source_data && !row.detail_data) return null;
  const evidence=row.detail_data ? siteEvidence(row,includeChecks,row.detail_data.SiteClosed,receipt) : {};
  const checked=evidence.SiteDetailsCheckedAt;
  return {Id:row.project_id,...published(row.detail_data,checked ? detailFields : ['Name','SiteName']),
    ...(checked ? {SiteStartDate:row.site_start_date, SiteEndDate:row.site_end_date} : {}),
    ...(checked && !row.site_closed ? published(row.detail_data,contactFields) : {}),
    ...published(row.source_data,markerFields),
    ...sourceMarkerFacts(row.source_data,row.project_id,receipt),
    SiteClosed:row.site_closed ?? null,SiteDetailsAvailable:!!checked,
    ...evidence, ...packageEvidence(row,packages)};
}
