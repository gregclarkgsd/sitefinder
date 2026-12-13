import { randomUUID } from 'node:crypto';
import { ResearchActionError } from './research-agent-actions.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const workspaceId = z.uuid();

// A workspace header is an assertion, never a credential. Postgres independently
// checks the expiring binding for every read, claim and progress message.
export async function resolveResearchWorker({ url, key, token, user, requested }) {
  if (!token || !user?.id || user.is_anonymous || !workspaceId.safeParse(requested).success) return null;
  const db = createClient(url, key, { accessToken: async () => token });
  const { data, error } = await db.from('research_workers').select('tenant_id')
    .eq('user_id',user.id).eq('tenant_id',requested).maybeSingle();
  if (error) throw error;
  if (data?.tenant_id !== requested) return null;
  return researchStore(db, requested);
}

function researchStore(db, tenant) {
  const scope = query => query.eq('tenant_id',tenant);
  const own = (table, id) => scope(db.from(table).select('id')).eq('id',id);

  // Expose only the operations used by the queue and progress protocol.
  // Insert-only evidence: a retry may never overwrite a reviewed candidate.
  return {
    workspaceWorker: true,
    from(table) {
      if (table === 'research_runs') return {
        select: fields => scope(db.from(table).select(fields)),
        update({configuration: _claim, ...values}) {
          return scope(db.from(table).update(values));
        },
        upsert: row => own(table,row.id).eq('status','running').single(),
      };
      if (table === 'research_tasks') return {
        select: fields => scope(db.from(table).select(fields)),
        upsert({id,run_id,company_id,company_name,domain,created_by,...progress}) {
          return scope(db.from(table).update(progress)).eq('run_id',run_id)
            .eq('id',id).eq('company_id',company_id).eq('domain',domain).select('id').single();
        },
      };
      if (table === 'research_candidates' || table === 'research_events') return {
        async upsert({created_by,updated_by,updated_at,...payload}) {
          const kind = table === 'research_candidates' ? 'candidate' : 'event';
          const {data,error} = await db.rpc('workspace_research_evidence',{t:tenant,kind,payload});
          if (error) throw error;
          if (data === false) throw new ResearchActionError('Research evidence unavailable',409);
          if (data !== true) throw new Error('Invalid research evidence receipt');
          return {error:null};
        },
      };
      throw new Error('Unsupported worker table');
    },
  };
}

// Payloads come from the same strict validators as the legacy routes. Neither
// user IDs nor company credentials are supplied to the database by the browser.
export async function workspaceResearchAction({db,id,role}, op, input) {
  if (!['admin','member'].includes(role)) throw new ResearchActionError('Member access required',403);
  let target, payload;
  if (op==='queue') {
    if (input.sources.apollo || input.sources.companiesHouse || input.sources.procurement) {
      throw new ResearchActionError('Only approved website research is enabled',403);
    }
    target = randomUUID();
    payload = input;
  } else if (op==='control') {
    target = input.runId;
    payload = {status:input.status};
  } else if (op==='review') {
    target = input.candidateId;
    payload = {decision:input.decision};
  } else throw new Error('Invalid research operation');

  const {data,error} = await db.rpc('workspace_research_action',{t:id,op,target,payload});
  if (error) throw error;
  if (!data) throw new ResearchActionError('Research action unavailable for this workspace or state',409);
  if (op==='queue' && data.runId===target && data.companyCount===input.companies.length && data.status==='queued') {
    return {accepted:true,runId:target,companyCount:data.companyCount,status:'queued',workerState:'waiting_for_local_worker'};
  }
  if (op==='control' && [input.status, ...(input.status==='running'?['queued']:[]),
    ...(input.status==='stopping'?['cancelled']:[])].includes(data.status)) {
    return {accepted:true,status:data.status};
  }
  if (op==='review' && data.decision===input.decision) {
    return {accepted:true,decision:data.decision,crmWritebackAuthorized:false};
  }
  throw new Error('Unexpected research acknowledgement');
}
