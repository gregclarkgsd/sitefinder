import { createClient } from '@supabase/supabase-js';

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
export async function stillSelected({db,id,userId,requested}) {
  const current = await currentMembership(db,userId,requested);
  return current?.id === id;
}

function projects({db,id}, fields) {
  return db.from('ccs_projects').select(fields).eq('tenant_id',id).eq('is_active',true);
}

export async function workspaceProjects(workspace) {
  const rows = [];
  let cursor;
  for (;;) {
    let query = projects(workspace,'tenant_id,project_id,source_data,site_start_date,site_end_date,site_closed')
      .order('project_id').limit(pageSize);
    if (cursor) query = query.gt('project_id',cursor);
    const {data,error} = await query;
    if (error || !Array.isArray(data)) throw new Error('Workspace query failed');
    for (const row of data) {
      if (row.tenant_id !== workspace.id) throw new Error('Workspace mismatch');
      rows.push({...row.source_data,Id:row.project_id,SiteStartDate:row.site_start_date,
        SiteEndDate:row.site_end_date,SiteClosed:row.site_closed});
    }
    if (data.length < pageSize) return rows;
    const next = data.at(-1).project_id;
    if (!next || next === cursor) throw new Error('Invalid project cursor');
    cursor = next;
  }
}

export async function workspaceDetail(workspace, number) {
  if (!/^\d+$/.test(number)) return null;
  const {data,error} = await projects(workspace,'tenant_id,project_id,detail_data')
    .in('project_id',[number,'site'+number]).limit(2);
  if (error) throw new Error('Workspace detail unavailable');
  if (data?.length !== 1 || data[0].tenant_id !== workspace.id) return null;
  return data[0].detail_data ?? null;
}
