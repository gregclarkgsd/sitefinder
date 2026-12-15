import {readPages} from '../supabase/functions/_shared/read-pages.js';
import {checkedInLatestObservation, importCoversSite} from '../supabase/functions/_shared/sync-safety.js';

function rows(db, table, columns, key, filter = query => query) {
  return readPages(options => filter(db.from(table).select(columns, options)), key);
}

const byProject = data => Object.fromEntries(data.filter(row => row.project_id).map(row => [row.project_id, row]));

export async function projectHistory(db) {
  const [history, sync, enrichment, links] = await Promise.all([
    rows(db,'ccs_projects','project_id,first_seen_at,last_seen_at,last_changed_at,discovered_after_baseline,is_active,site_start_date,site_end_date,site_closed,outreach_disposition,main_contractor,client,address,site_manager_name,site_manager_job_title,site_manager_phone,marker_email,last_visit_date,detail_last_checked_at,detail_error','project_id'),
    db.from('ccs_sync_runs').select('started_at,completed_at,total_projects,new_projects,changed_projects,detail_projects,detail_errors,status')
      .order('id',{ascending:false}).limit(1).maybeSingle(),
    rows(db,'ccs_project_enrichment','*','project_id'),
    rows(db,'attio_sync_links','id,project_id,attio_record_id,attio_web_url,sync_status,sync_error,synced_at','id',q=>q.eq('entity_type','project')),
  ]);
  for (const row of history) {
    row.checkSite = !!sync.error || !importCoversSite(sync.data,row) ||
      !checkedInLatestObservation(row) || !row.is_active;
    delete row.detail_error;
  }
  // Keep even an empty active key visible to the import guard. Filtering it
  // out would let an incomplete catalogue appear reconciled.
  return {history:Object.fromEntries(history.map(row=>[row.project_id,row])),
    sync:sync.error ? null : sync.data, enrichment:byProject(enrichment), links:byProject(links)};
}

export async function teamRecords(db) {
  const [saved, notes, tracking, tasks] = await Promise.all([
    rows(db,'saved_projects','project_id','project_id'),
    rows(db,'project_notes','project_id,note','project_id'),
    rows(db,'lead_tracking','project_id,stage,assigned_email,next_action,next_action_at,updated_at','project_id'),
    rows(db,'project_tasks','*','id',q=>q.order('completed').order('due_date',{nullsFirst:false}).order('created_at',{ascending:false})),
  ]);
  return {
    saved:new Set(saved.map(row=>row.project_id)),
    notes:Object.fromEntries(notes.map(row=>[row.project_id,row.note])),
    tracking:byProject(tracking), tasks,
  };
}

// Never publish a partial queue if either history or suppressions failed.
export async function outreachRecords(db) {
  const [leads, communications, suppressions] = await Promise.all([
    rows(db,'outreach_leads','*','id',q=>q.order('created_at',{ascending:false})),
    rows(db,'outreach_communications','*','id'),
    rows(db,'outreach_suppressions','*','id'),
  ]);
  return {leads, communications, suppressions};
}

export function communicationHistory(db, projectId) {
  return rows(db,'outreach_communications','*','id',q=>q.eq('project_id',projectId).order('occurred_at',{ascending:false}));
}
