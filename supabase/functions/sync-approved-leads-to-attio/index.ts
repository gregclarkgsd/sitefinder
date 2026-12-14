import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { scopedOperator } from '../_shared/legacy-scopes.ts';
import { AttioClient, recordReference } from '../_shared/attio.ts';
import { matchesApproval, matchesListedContact, requireNoPriorContact } from '../_shared/initial-contact.js';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { canonicalCcsSiteId, canContactSite, latestImportCovers } from '../_shared/sync-safety.js';

const SITEFINDER_URL = 'https://gsd-sitefinder.onrender.com';
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com',
  'icloud.com', 'me.com', 'yahoo.com', 'aol.com', 'proton.me', 'protonmail.com',
]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function optionalValues(values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== null && value !== undefined && value !== ''),
  );
}

function normaliseEmail(value: unknown) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '';
}

function normaliseName(value: unknown) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function recordId(record: any) {
  return String(record?.id?.record_id || '');
}

export async function resolveLeadContacts(
  attio: AttioClient, companyName: string, personName: string, email: string,
  mappedCompany?: string | null, mappedPerson?: string | null,
) {
  if (!email) throw new Error('Review the recipient email before syncing.');
  const domain = email.split('@')[1];
  const trustedDomain = domain && !GENERIC_EMAIL_DOMAINS.has(domain) ? domain : '';
  const by = trustedDomain ? 'domain' : 'name';
  const key = trustedDomain || companyName;
  if (!key && mappedCompany) throw new Error('Cannot verify the saved company.');
  let company = key ? await attio.existingCompany(by, key, mappedCompany) : null;
  // Never create a company to fit an existing person or a stale saved link.
  let person = await attio.existingPerson(email, company?.id.record_id ?? null, mappedPerson);
  let companyCreated = false;
  let personCreated = false;
  if (!company && trustedDomain) {
    try {
      company = await attio.createRecord('companies', optionalValues({
        domains: [trustedDomain], name: companyName,
      }));
      companyCreated = true;
    } catch (error) {
      company = await attio.existingCompany('domain', trustedDomain);
      if (!company) throw error;
    }
  }
  if (!person) {
    const names = personName.split(' ').filter(Boolean);
    const firstName = names.shift() || '';
    const values = optionalValues({
      email_addresses: [email],
      name: personName ? [{ first_name: firstName, last_name: names.join(' '), full_name: personName }] : null,
      company: company ? recordReference('companies', company.id.record_id) : null,
    });
    try {
      person = await attio.createRecord('people', values);
      personCreated = true;
    } catch (error) {
      person = await attio.existingPerson(email, company?.id.record_id ?? null);
      if (!person) throw error;
    }
  }
  return {
    companyResult: {record: company, created: companyCreated, matched_by: trustedDomain ? 'domain' : company ? 'exact_name' : null},
    personResult: {record: person, created: personCreated, matched_by: 'email'},
  };
}

function relationshipSlug(
  attributes: any[],
  target: 'companies' | 'people',
  envOverride: string | undefined,
) {
  if (envOverride && attributes.some(attribute => attribute.api_slug === envOverride)) return envOverride;
  const titlePattern = target === 'companies'
    ? /(company|companies|contractor|organisation|organization)/i
    : /(person|people|contact|contacts)/i;
  return attributes.find(attribute => {
    if (attribute.type !== 'record-reference') return false;
    const relationshipObject = String(attribute?.relationship?.object_slug || '');
    const allowed = attribute?.config?.record_reference?.allowed_object_ids || [];
    return relationshipObject === target
      || allowed.includes(target)
      || titlePattern.test(String(attribute.title || ''));
  })?.api_slug || '';
}

Deno.serve(async (req: Request) => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (Deno.env.get('SITEFINDER_LEGACY_DELIVERY') !== 'enabled' ||
      Deno.env.get('SITEFINDER_LEGACY_LEAD_SYNC') !== 'enabled')
    return json({ error: 'Legacy outreach handoff is disabled' }, 503);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const attioToken = Deno.env.get('ATTIO_ACCESS_TOKEN');
  const ownerId = Deno.env.get('ATTIO_DEFAULT_OWNER_ID');
  if (!supabaseUrl || !anonKey || !serviceKey || !attioToken || !ownerId) {
    return json({ error: 'Attio sync is not fully configured' }, 503);
  }

  const authorization = req.headers.get('Authorization') || '';
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  const operator = !userError && scopedOperator(userData.user, 'lead');
  if (!operator) {
    return json({ error: 'Authorised GSD account required' }, 403);
  }

  let leadId = '';
  let requestBody;
  try {
    requestBody = await req.json();
    leadId = String(requestBody.lead_id || '');
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return json({ error: 'Valid lead_id required' }, 400);

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: lead, error: leadError } = await db
    .from('outreach_leads')
    .select(`
      id, project_id, project_name, recipient_email, recipient_name,
      attio_record_id, attio_project_record_id, attio_company_record_id, attio_person_record_id, attio_sync_error,
      company_name, status, approved_at, approved_by, updated_at,
      sender_email, email_subject, email_body, follow_up_enabled, follow_up_step,
      gmail_message_id, gmail_thread_id, gmail_rfc_message_id, sent_at, next_follow_up_at,
      last_reply_at, last_bounce_at, last_unsubscribe_at, reply_message_id, reply_outcome,
      send_claimed_at, send_error,
      ccs_projects (
        is_active, site_closed, outreach_disposition, last_seen_at, detail_last_checked_at, detail_error,
        main_contractor, client, local_authority, address,
        site_manager_name, site_manager_phone, marker_email,
        site_start_date, site_end_date, summary
      )
    `)
    .eq('id', leadId)
    .single();

  if (leadError || !lead) return json({ error: 'Approved lead not found' }, 404);
  if (lead.attio_sync_error !== null)
    return json({error:'Reconcile the previous Attio handoff before retrying.'},409);
  if (!await matchesApproval(lead, operator.id, requestBody) ||
      lead.sender_email.toLowerCase() !== operator.email) {
    return json({ error: 'Approval changed. Refresh and review the draft again.' }, 409);
  }

  const currentApproval = (query: any) => requireNoPriorContact(query
    .eq('id', lead.id).eq('status', 'approved').eq('updated_at', lead.updated_at)
    .eq('approved_by', lead.approved_by).eq('approved_at', lead.approved_at)
    .eq('follow_up_step', 0).is('attio_sync_error', null));
  try {
    const project = Array.isArray(lead.ccs_projects) ? lead.ccs_projects[0] : lead.ccs_projects;
    if (!canContactSite(project) || !await latestImportCovers(db,[project]))
      return json({error:'Review the project status before syncing this lead'},409);
    if (!matchesListedContact(lead,project))
      return json({error:'Review the current site contact and contractor before syncing this lead.'},409);
    const email = normaliseEmail(lead.recipient_email);
    const {data: suppression, error: unavailable} = await db.from('outreach_suppressions')
      .select('id').eq('email', email).maybeSingle();
    if (unavailable || suppression)
      return json({error:'Do-not-contact clearance required before Attio handoff'},409);
    const personName = normaliseName(lead.recipient_name || project?.site_manager_name);
    const companyName = normaliseName(lead.company_name || project?.main_contractor);

    // Check both project spellings before creating even a contact. A lead
    // and the separate project mirror may each have a historical mapping.
    const ccsNumber = canonicalCcsSiteId(lead.project_id);
    const {data: links, error: linkError} = await db.from('attio_sync_links')
      .select('source_key,project_id,attio_object_slug,attio_record_id,sync_status')
      .eq('entity_type','project')
      .or(`source_key.in.(${ccsNumber},site${ccsNumber}),project_id.in.(${ccsNumber},site${ccsNumber})`)
      .limit(2);
    const link = links?.[0];
    const mapped = [lead.attio_record_id, lead.attio_project_record_id, link?.attio_record_id]
      .filter(id => id != null);
    if (linkError || !Array.isArray(links) || links.length > 1 ||
        (links.length && (!link || link.source_key !== lead.project_id || link.project_id !== lead.project_id ||
          link.attio_object_slug !== 'projects' || link.sync_status !== 'synced' || !link.attio_record_id)) ||
        mapped.some(id => typeof id !== 'string' || !id.trim() || id !== mapped[0]))
      return json({error:'Review the saved Attio project links before syncing.'},409);
    const attio = new AttioClient(attioToken);
    const attributes = await attio.listAttributes('projects');
    const keys = attributes.filter(a => a.api_slug === 'ccs_site_id');
    if (keys.length !== 1 || keys[0].is_writable !== true || keys[0].is_archived !== false)
      return json({error:'Verify the active CCS site ID attribute before syncing.'},409);
    const existing = await attio.projectRecordId('projects',keys[0],ccsNumber,mapped[0]);
    if (!existing && keys[0].is_unique !== true)
      return json({error:'A unique CCS site ID is required before creating a new project.'},409);

    const {companyResult, personResult} = await resolveLeadContacts(
      attio, companyName, personName, email,
      lead.attio_company_record_id, lead.attio_person_record_id,
    );
    const companyId = recordId(companyResult.record);
    const personId = recordId(personResult.record);

    const available = new Set(attributes.filter(a => a.is_writable).map(a => a.api_slug));
    const companyAttribute = relationshipSlug(
      attributes,
      'companies',
      Deno.env.get('ATTIO_PROJECT_COMPANY_ATTRIBUTE'),
    );
    const peopleAttribute = relationshipSlug(
      attributes,
      'people',
      Deno.env.get('ATTIO_PROJECT_PEOPLE_ATTRIBUTE'),
    );

    const sourceUrl = `https://portal.ccscheme.org.uk/api/searchwebapi/getsiteposterdetails/${ccsNumber}/null`;
    const summary = project?.summary
      || `${lead.project_name} is a CCS-registered construction project in ${project?.local_authority || 'the GSD target area'}.`;
    const candidateValues = optionalValues({
      name: lead.project_name,
      owner: [{
        referenced_actor_type: 'workspace-member',
        referenced_actor_id: ownerId,
      }],
      // Do not rename a pre-existing "site42" match to "42".
      ccs_site_id: existing ? null : keys[0].type === 'number' ? Number(ccsNumber) : ccsNumber,
      sitefinder_source_url: sourceUrl,
      local_authority: project?.local_authority,
      main_contractor: project?.main_contractor || lead.company_name,
      client_name: project?.client,
      project_address: project?.address,
      site_contact_name: personName,
      site_contact_email: email,
      site_contact_phone: project?.site_manager_phone,
      site_start_date: project?.site_start_date,
      site_end_date: project?.site_end_date,
      project_summary: summary,
      sitefinder_synced_at: new Date().toISOString(),
      [companyAttribute]: companyId ? [{
        target_object: 'companies',
        target_record_id: companyId,
      }] : null,
      [peopleAttribute]: personId ? [{
        target_object: 'people',
        target_record_id: personId,
      }] : null,
    });
    const values = Object.fromEntries(
      Object.entries(candidateValues).filter(([slug]) => available.has(slug)),
    );

    const record = existing
      ? await attio.updateRecord('projects',existing,values)
      : await attio.createRecord('projects',values);
    const projectRecordId = record.id.record_id;
    // A successful provider response alone cannot clear the next email step.
    // Reconfirm the exact ID, including alternate spellings, without retrying a write.
    await attio.projectRecordId('projects',keys[0],ccsNumber,projectRecordId);
    const projectWebUrl = String(record.web_url || '').trim() || null;
    const syncedAt = new Date().toISOString();
    const { data: persistedLead, error: persistenceError } = await currentApproval(db.from('outreach_leads').update({
      attio_record_id: projectRecordId,
      attio_project_record_id: projectRecordId,
      attio_web_url: projectWebUrl,
      attio_project_url: projectWebUrl,
      attio_company_record_id: companyId || null,
      attio_person_record_id: personId || null,
      attio_synced_at: syncedAt,
      attio_sync_error: null,
      updated_at: syncedAt,
    })).select('id,updated_at,attio_record_id,attio_project_record_id,attio_synced_at,attio_sync_error').maybeSingle();
    if (persistenceError || persistedLead?.id !== lead.id ||
        persistedLead.attio_record_id !== projectRecordId || persistedLead.attio_project_record_id !== projectRecordId ||
        persistedLead.attio_sync_error !== null || persistedLead.attio_synced_at !== persistedLead.updated_at ||
        Date.parse(persistedLead.updated_at) !== Date.parse(syncedAt)) {
      throw new Error('Project link not confirmed');
    }

    return json({
      ok: true,
      lead_id: lead.id,
      revision: persistedLead.updated_at,
      attio_record_id: projectRecordId,
      attio_project_record_id: projectRecordId,
      attio_company_record_id: companyId || null,
      attio_person_record_id: personId || null,
      company_created: companyResult.created,
      person_created: personResult.created,
      company_matched_by: companyResult.matched_by,
      person_matched_by: personResult.matched_by,
      attio_synced_at: syncedAt,
      web_url: projectWebUrl,
      source: SITEFINDER_URL,
    });
  } catch {
    const message = 'Attio handoff not confirmed. Reconcile the project and contacts before retrying.';
    const { error: errorPersistenceError } = await currentApproval(db.from('outreach_leads').update({
      attio_sync_error: message,
      updated_at: new Date().toISOString(),
    }));
    return json({
      error: message,
      ...(errorPersistenceError
        ? { persistence_error: 'Attio error state could not be saved.' }
        : {}),
    }, 502);
  }
});
