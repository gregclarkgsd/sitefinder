import { programmeEstimate } from '../_shared/programme.js';
import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { scopedOperator } from '../_shared/legacy-scopes.ts';
import { jobKey } from '../_shared/legacy-jobs.ts';
import { ccsIdentityIndex, isExplicitlyEnabled, latestImportCovers } from '../_shared/sync-safety.js';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import {
  AttioAttribute,
  AttioClient,
  acceptsReference,
  legacyAttio,
  findAttribute,
  normaliseSlug,
  optionalValues,
  recordReference,
  type AttioRecord,
} from '../_shared/attio.ts';
import {
  classifyCcsProject,
  postcodeFromAddress,
} from '../_shared/project-enrichment.js';
import { safeBoolean, safeBooleanWithFallback } from '../_shared/values.ts';

const SITEFINDER_URL = 'https://gsd-sitefinder.onrender.com';
const MAX_BATCH_SIZE = 25;

type JsonRecord = Record<string, unknown>;
type DbClient = any;

type Enrichment = {
  programme_stage?: string | null;
  gsd_timing?: string | null;
  months_remaining?: number | null;
  map_url?: string | null;
  ccs_rating?: string | null;
  complaints_count?: number | null;
  registration_count?: number | null;
  has_alerts?: boolean | null;
  has_news?: boolean | null;
  is_ultra_site?: boolean | null;
  sector?: string | null;
  work_type?: string | null;
  fit_out_state?: string | null;
  new_build_housing_state?: string | null;
  classification_confidence?: number | null;
  classification_evidence?: string[] | null;
  classification_sources?: unknown;
  classification_method?: string | null;
  researched_at?: string | null;
};

type ProjectRow = {
  project_id: string;
  project_name: string;
  main_contractor: string | null;
  client: string | null;
  local_authority: string | null;
  latitude: number | null;
  longitude: number | null;
  first_seen_at: string;
  last_seen_at: string;
  last_changed_at: string;
  is_active: boolean;
  source_data: JsonRecord;
  address: string | null;
  site_manager_name: string | null;
  site_manager_job_title: string | null;
  site_manager_phone: string | null;
  marker_email: string | null;
  site_start_date: string | null;
  site_end_date: string | null;
  site_closed: boolean | null;
  summary: string | null;
  last_visit_date: string | null;
  detail_last_checked_at: string | null;
  detail_error: string | null;
  detail_data: JsonRecord | null;
  ccs_project_enrichment?: Enrichment | Enrichment[] | null;
};

type LinkRow = {
  attio_record_id: string | null;
  attio_web_url: string | null;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': SITEFINDER_URL,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-sync-token',
    },
  });
}

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] || null;
  return value || null;
}

function ccsNumber(projectId: string) {
  return projectId.replace(/^site/, '');
}

function sitefinderProjectUrl(projectId: string) {
  return `${SITEFINDER_URL}/?project=${encodeURIComponent(projectId)}`;
}

function ccsSourceUrl(projectId: string) {
  return `https://portal.ccscheme.org.uk/api/searchwebapi/getsiteposterdetails/${ccsNumber(projectId)}/null`;
}

function timingLabel(value: string | null | undefined) {
  return ({
    completing_0_3m: 'Completing 0–3 months',
    decorating_3_9m: 'Decorating 3–9 months',
    monitor_9_18m: 'Monitor 9–18 months',
    early_over_18m: 'Early >18 months',
    overdue: 'Past end date',
    unknown: 'Unknown',
  } as Record<string, string>)[value || 'unknown'] || 'Unknown';
}

function programmeLabel(value: string | null | undefined) {
  return ({
    early: 'Early',
    mid: 'Mid',
    late: 'Late',
    closed: 'Closed',
    unknown: 'Unknown',
  } as Record<string, string>)[value || 'unknown'] || 'Unknown';
}

function splitName(fullName: string | null) {
  const clean = String(fullName || '').trim();
  if (!clean) return null;
  const parts = clean.split(/\s+/);
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(' '),
    full_name: clean,
  };
}

function safeNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function dataCompleteness(project: ProjectRow, enrichment: Enrichment) {
  const fields = [
    project.project_name,
    project.main_contractor,
    project.client,
    project.local_authority,
    project.address,
    project.latitude !== null && project.longitude !== null,
    project.site_start_date,
    project.site_end_date,
    project.site_manager_name,
    project.site_manager_phone,
    project.marker_email,
    enrichment.programme_stage && enrichment.programme_stage !== 'unknown',
    enrichment.gsd_timing && enrichment.gsd_timing !== 'unknown',
  ];
  return Math.round(fields.filter(Boolean).length / fields.length * 100);
}

function deriveEnrichment(project: ProjectRow): Enrichment {
  const existing = firstRelation(project.ccs_project_enrichment) || {};
  const details = project.detail_data || {};
  const registrationValue = details.AllRegistrations;
  const mapUrl = project.latitude === null || project.longitude === null
    ? null
    : `https://www.google.com/maps/search/?api=1&query=${project.latitude},${project.longitude}`;
  const method = String(existing.classification_method || '');
  const preserveCuratedClassification = Boolean(
    method && !['ccs_deterministic_v1', 'ccs_text_deterministic_v2'].includes(method),
  );
  const classification: Enrichment = preserveCuratedClassification
    ? {}
    : classifyCcsProject({
      project_name: project.project_name,
      summary: project.summary,
    });

  return {
    ...existing,
    ...classification,
    ...programmeEstimate(project),
    map_url: mapUrl,
    ccs_rating: String(details.PerformanceLevel || existing.ccs_rating || '').trim() || null,
    complaints_count: safeNumber(details.NumberOfComplaints) ?? existing.complaints_count ?? null,
    registration_count: Array.isArray(registrationValue)
      ? registrationValue.length
      : existing.registration_count ?? null,
    has_alerts: safeBoolean(details.Alerts),
    has_news: safeBoolean(details.News),
    is_ultra_site: safeBooleanWithFallback(details.UltraSite, project.source_data?.UltraSite),
    classification_method: preserveCuratedClassification
      ? existing.classification_method
      : classification.classification_method,
  };
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function put(
  values: Record<string, unknown>,
  attributes: AttioAttribute[],
  aliases: string[],
  value: unknown,
) {
  if (value === null || value === undefined || value === '') return;
  const attribute = findAttribute(attributes, aliases);
  if (!attribute?.is_writable) return;

  if (attribute.type === 'number') {
    const number = safeNumber(value);
    if (number !== null) values[attribute.api_slug] = number;
    return;
  }
  if (attribute.type === 'checkbox') {
    values[attribute.api_slug] = Boolean(value);
    return;
  }
  if (attribute.type === 'date') {
    values[attribute.api_slug] = String(value).slice(0, 10);
    return;
  }
  if (attribute.type === 'timestamp') {
    values[attribute.api_slug] = new Date(String(value)).toISOString();
    return;
  }
  if (attribute.type === 'text' || attribute.type === 'select') {
    values[attribute.api_slug] = String(value);
  }
}

function putReference(
  values: Record<string, unknown>,
  attributes: AttioAttribute[],
  aliases: string[],
  targetObject: string,
  targetRecordId: string | null,
  textFallback: string | null,
) {
  const matching = attributes.filter(attribute => findAttribute([attribute], aliases));
  const attribute = matching.find(candidate => candidate.type === 'record-reference')
    || matching.find(candidate => candidate.type === 'text');
  if (!attribute?.is_writable) return;
  if (attribute.type === 'record-reference' && targetRecordId) {
    values[attribute.api_slug] = recordReference(targetObject, targetRecordId);
  } else if (attribute.type === 'text' && textFallback) {
    values[attribute.api_slug] = textFallback;
  }
}

async function ensureSelectValues(
  attio: AttioClient,
  object: string,
  attributes: AttioAttribute[],
  values: Record<string, unknown>,
) {
  for (const attribute of attributes) {
    if (attribute.type !== 'select' || !(attribute.api_slug in values)) continue;
    const requested = String(values[attribute.api_slug] || '').trim();
    if (!requested) continue;
    const options = await attio.listSelectOptions(object, attribute.api_slug);
    const existing = options.find(option => option.is_archived === false && option.title.toLowerCase() === requested.toLowerCase());
    if (existing) {
      values[attribute.api_slug] = existing.title;
    } else {
      throw new Error('Missing configured project select option. Review the field mapping.');
    }
  }
}

async function findLink(
  db: DbClient,
  entityType: string,
  sourceKey: string,
) {
  const { data, error } = await db
    .from('attio_sync_links')
    .select('attio_record_id,attio_web_url')
    .eq('entity_type', entityType)
    .eq('source_key', sourceKey)
    .maybeSingle();
  if (error) throw error;
  return data as LinkRow | null;
}

async function saveLink(
  db: DbClient,
  input: {
    entityType: string;
    sourceKey: string;
    sourceName?: string | null;
    projectId?: string | null;
    objectSlug: string;
    recordId?: string | null;
    webUrl?: string | null;
    sitefinderUrl?: string | null;
    sourceHash?: string | null;
    status: 'synced' | 'error';
    error?: string | null;
  },
) {
  const now = new Date().toISOString();
  const { data: existing, error: existingError } = input.status === 'error'
    ? await db.from('attio_sync_links')
      .select('project_id,attio_record_id,attio_web_url,source_hash,synced_at')
      .eq('entity_type', input.entityType)
      .eq('source_key', input.sourceKey)
      .maybeSingle()
    : { data: null, error: null };
  if (existingError) throw existingError;
  const { error } = await db.from('attio_sync_links').upsert({
    entity_type: input.entityType,
    source_key: input.sourceKey,
    source_name: input.sourceName || null,
    project_id: input.projectId ?? existing?.project_id ?? null,
    attio_object_slug: input.objectSlug,
    attio_record_id: input.recordId ?? existing?.attio_record_id ?? null,
    attio_web_url: input.webUrl ?? existing?.attio_web_url ?? null,
    sitefinder_url: input.sitefinderUrl || null,
    source_hash: input.sourceHash ?? existing?.source_hash ?? null,
    sync_status: input.status,
    sync_error: input.error || null,
    last_attempted_at: now,
    synced_at: input.status === 'synced' ? now : existing?.synced_at ?? null,
    updated_at: now,
  }, { onConflict: 'entity_type,source_key' });
  if (error) throw error;
}

async function lookupCompany(
  db: DbClient,
  attio: AttioClient,
  name: string | null,
  sourceId: unknown,
) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const sourceKey = sourceId
    ? `ccs-company:${String(sourceId)}`
    : `company-name:${normaliseSlug(cleanName)}`;
  const mapped = await findLink(db, 'company', sourceKey);
  const existing = await attio.existingCompany('name', cleanName, mapped?.attio_record_id);
  return {cleanName, sourceKey, mapped, existing};
}

async function resolveCompany(
  db: DbClient, attio: AttioClient, project: ProjectRow,
  lookup: Awaited<ReturnType<typeof lookupCompany>>,
) {
  if (!lookup) return null;
  const {cleanName, sourceKey, mapped, existing} = lookup;
  if (mapped?.attio_record_id) return mapped;
  const record = existing ?? await attio.createRecord('companies', { name: cleanName });
  await saveLink(db, {
    entityType: 'company',
    sourceKey,
    sourceName: cleanName,
    projectId: null,
    objectSlug: 'companies',
    recordId: record.id.record_id,
    webUrl: record.web_url,
    sitefinderUrl: sitefinderProjectUrl(project.project_id),
    status: 'synced',
  });
  return { attio_record_id: record.id.record_id, attio_web_url: record.web_url || null };
}

async function savePerson(
  db: DbClient,
  attio: AttioClient,
  project: ProjectRow,
  companyRecordId: string | null,
  email: string,
  existing: AttioRecord | null,
) {
  if (!email) return null;
  const sourceKey = `email:${email}`;

  const personValues: Record<string, unknown> = { email_addresses: [email] };
  const name = splitName(project.site_manager_name);
  if (name) personValues.name = name;
  if (companyRecordId) personValues.company = recordReference('companies', companyRecordId);

  const record = existing ?? await attio.createRecord('people', personValues);
  await saveLink(db, {
    entityType: 'person',
    sourceKey,
    sourceName: project.site_manager_name || email,
    projectId: null,
    objectSlug: 'people',
    recordId: record.id.record_id,
    webUrl: record.web_url,
    sitefinderUrl: sitefinderProjectUrl(project.project_id),
    status: 'synced',
  });
  return { attio_record_id: record.id.record_id, attio_web_url: record.web_url || null };
}

async function upsertProjectRecord(
  attio: AttioClient,
  object: string,
  project: ProjectRow,
  enrichment: Enrichment,
  attributes: AttioAttribute[],
  contractor: LinkRow | null,
  client: LinkRow | null,
  person: LinkRow | null,
  existingRecordId: string | null,
) {
  const values: Record<string, unknown> = {};
  put(values, attributes, ['name', 'project'], project.project_name);
  if (!existingRecordId) {
    const number = ccsNumber(project.project_id);
    values.ccs_site_id = attributes.find(a => a.api_slug === 'ccs_site_id')?.type === 'number' ? Number(number) : number;
  }
  put(values, attributes, ['gsd_timing'], timingLabel(enrichment.gsd_timing));
  put(values, attributes, ['programme_stage'], programmeLabel(enrichment.programme_stage));
  put(
    values,
    attributes,
    ['months_remaining', 'months remaining'],
    enrichment.months_remaining,
  );
  put(values, attributes, ['start_date', 'site_start_date'], project.site_start_date);
  put(values, attributes, ['end_date', 'site_end_date'], project.site_end_date);
  put(values, attributes, ['site_address', 'address', 'project_address'], project.address);
  put(values, attributes, ['postcode'], postcodeFromAddress(project.address));
  put(values, attributes, ['local_authority'], project.local_authority);
  put(values, attributes, ['site_closed'], project.site_closed);
  put(values, attributes, ['first_seen'], project.first_seen_at);
  put(values, attributes, ['last_seen'], project.last_seen_at);
  put(values, attributes, ['last_changed'], project.last_changed_at);
  put(values, attributes, ['last_visit_date'], project.last_visit_date);
  put(
    values,
    attributes,
    ['ccs_detail_last_checked'],
    project.detail_last_checked_at,
  );
  put(values, attributes, ['last_refreshed', 'sitefinder_synced_at'], new Date().toISOString());
  put(values, attributes, ['sitefinder_url', 'sitefinder link'], sitefinderProjectUrl(project.project_id));
  put(values, attributes, ['map_url', 'map link', 'google maps'], enrichment.map_url);
  put(values, attributes, ['ccs_source_url', 'sitefinder_source_url'], ccsSourceUrl(project.project_id));
  put(values, attributes, ['project_summary', 'summary'], project.summary);
  put(values, attributes, ['site_contact_name'], project.site_manager_name);
  put(values, attributes, ['site_manager_job_title'], project.site_manager_job_title);
  put(values, attributes, ['site_contact_email'], project.marker_email);
  put(values, attributes, ['site_contact_phone'], project.site_manager_phone);
  put(values, attributes, ['contact_available'], Boolean(project.marker_email || project.site_manager_phone));
  put(values, attributes, ['ccs_rating'], enrichment.ccs_rating);
  put(values, attributes, ['complaints_count'], enrichment.complaints_count);
  put(values, attributes, ['registration_count'], enrichment.registration_count);
  put(values, attributes, ['has_ccs_alerts'], enrichment.has_alerts);
  put(values, attributes, ['has_ccs_news'], enrichment.has_news);
  put(values, attributes, ['is_ultra_site'], enrichment.is_ultra_site);
  put(values, attributes, ['sector'], enrichment.sector);
  put(values, attributes, ['work_type'], enrichment.work_type);
  put(values, attributes, ['fit_out_state'], enrichment.fit_out_state || 'unknown');
  put(values, attributes, ['new_build_housing_state'], enrichment.new_build_housing_state || 'unknown');
  put(
    values,
    attributes,
    ['classification_confidence'],
    enrichment.classification_confidence,
  );
  put(
    values,
    attributes,
    ['classification_evidence'],
    (enrichment.classification_evidence || []).join(' · '),
  );
  put(
    values,
    attributes,
    ['project_data_completeness'],
    dataCompleteness(project, enrichment),
  );
  put(values, attributes, ['data_sources'], 'CCS · GSD SiteFinder');

  putReference(
    values,
    attributes,
    ['main_contractor', 'main contractor', 'sitefinder_main_contractor'],
    'companies',
    contractor?.attio_record_id || null,
    project.main_contractor,
  );
  putReference(
    values,
    attributes,
    ['client', 'client_name', 'sitefinder_client'],
    'companies',
    client?.attio_record_id || null,
    project.client,
  );
  putReference(
    values,
    attributes,
    ['site_contacts', 'site_contact', 'sitefinder_contacts'],
    'people',
    person?.attio_record_id || null,
    project.site_manager_name,
  );

  await ensureSelectValues(attio, object, attributes, values);
  return existingRecordId
    ? await attio.updateRecord(object, existingRecordId, values)
    : await attio.createRecord(object, optionalValues(values));
}

export async function resolveProjectContacts(db: DbClient, attio: AttioClient, project: ProjectRow) {
  const main = await lookupCompany(db, attio, project.main_contractor, project.source_data?.MainContractorId);
  const buyer = await lookupCompany(db, attio, project.client, project.source_data?.ClientId);
  const sameSource = main && buyer && main.sourceKey === buyer.sourceKey;
  if (main && buyer) {
    const normalise = (name: string) => name.toLowerCase().replace(/\s+/g, ' ');
    const sameName = normalise(main.cleanName) === normalise(buyer.cleanName);
    if (Boolean(sameSource) !== sameName ||
        (sameSource && main.existing?.id.record_id !== buyer.existing?.id.record_id))
      throw new Error('Conflicting contractor and client details. Review before linking.');
  }
  const email = String(project.marker_email || '').trim().toLowerCase();
  const mapped = email ? await findLink(db, 'person', `email:${email}`) : null;
  const existing = await attio.existingPerson(email, main?.existing?.id.record_id ?? null, mapped?.attio_record_id);

  const contractor = await resolveCompany(db, attio, project, main);
  const client = sameSource ? contractor : await resolveCompany(db, attio, project, buyer);
  const person = mapped?.attio_record_id ? mapped :
    await savePerson(db, attio, project, contractor?.attio_record_id ?? null, email, existing);
  return {contractor, client, person};
}

async function syncProject(
  db: DbClient,
  attio: AttioClient,
  projectObject: string,
  attributes: AttioAttribute[],
  project: ProjectRow,
) {
  const enrichment = deriveEnrichment(project);
  const detail = project.detail_data || {};
  const projectLink = await findLink(db, 'project', project.project_id);
  const ids = attributes.filter(attribute => attribute.api_slug === 'ccs_site_id');
  const idAttribute = ids[0];
  if (ids.length !== 1 || idAttribute.is_writable !== true)
    throw new Error('Projects object needs a writable CCS Site ID attribute');
  const existingId = await attio.projectRecordId(
    projectObject, idAttribute, ccsNumber(project.project_id), projectLink?.attio_record_id,
  );
  if (!existingId && idAttribute.is_unique !== true)
    throw new Error('A unique CCS Site ID is required to create a project.');
  const {contractor, client, person} = await resolveProjectContacts(db, attio, project);

  const sourceHash = await digest({
    project: {
      project_id: project.project_id,
      project_name: project.project_name,
      main_contractor: project.main_contractor,
      client: project.client,
      local_authority: project.local_authority,
      address: project.address,
      site_manager_name: project.site_manager_name,
      site_manager_job_title: project.site_manager_job_title,
      site_manager_phone: project.site_manager_phone,
      marker_email: project.marker_email,
      site_start_date: project.site_start_date,
      site_end_date: project.site_end_date,
      site_closed: project.site_closed,
      summary: project.summary,
      last_visit_date: project.last_visit_date,
      detail_last_checked_at: project.detail_last_checked_at,
    },
    ccs: {
      performance: detail.PerformanceLevel,
      complaints: detail.NumberOfComplaints,
      registrations: detail.AllRegistrations,
      alerts: detail.Alerts,
      news: detail.News,
      ultraSite: detail.UltraSite,
    },
    enrichment,
  });

  const record = await upsertProjectRecord(
    attio,
    projectObject,
    project,
    enrichment,
    attributes,
    contractor,
    client,
    person,
    existingId,
  );
  await attio.projectRecordId(projectObject, idAttribute, ccsNumber(project.project_id), record.id.record_id);
  await saveLink(db, {
    entityType: 'project',
    sourceKey: project.project_id,
    sourceName: project.project_name,
    projectId: project.project_id,
    objectSlug: projectObject,
    recordId: record.id.record_id,
    webUrl: record.web_url,
    sitefinderUrl: sitefinderProjectUrl(project.project_id),
    sourceHash,
    status: 'synced',
  });

  const now = new Date().toISOString();
  const { error: enrichmentError } = await db.from('ccs_project_enrichment').upsert({
    project_id: project.project_id,
    ...enrichment,
    updated_at: now,
  }, { onConflict: 'project_id' });
  if (enrichmentError) throw enrichmentError;

  return record;
}

type Selection = { ids: string[] } | { offset: number; limit: number };

// No fallback from an omitted, misspelled or empty selection to a broad sync.
function selection(body: JsonRecord): Selection | null {
  const fields = Object.keys(body);
  if (body.action === 'sync' && fields.length === 2) {
    const ids = body.project_ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BATCH_SIZE) return null;
    try {
      ccsIdentityIndex(ids);
      return { ids };
    } catch {
      return null;
    }
  }
  const {offset, limit} = body;
  if (body.action === 'sync_batch' && fields.length === 3 &&
      typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 &&
      typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 &&
      limit <= MAX_BATCH_SIZE && Number.isSafeInteger(offset + limit)) {
    return {offset, limit};
  }
  return null;
}

async function loadProjects(db: DbClient, scope: Selection) {
  let query = db.from('ccs_projects').select(`
    project_id, project_name, main_contractor, client, local_authority,
    latitude, longitude, first_seen_at, last_seen_at, last_changed_at,
    is_active, source_data, address, site_manager_name, site_manager_job_title,
    site_manager_phone, marker_email, site_start_date, site_end_date, site_closed,
    summary, last_visit_date, detail_last_checked_at, detail_error, detail_data,
    ccs_project_enrichment (*)
  `).order('project_id');

  if ('ids' in scope) {
    query = query.in('project_id', scope.ids);
  } else {
    const { offset, limit } = scope;
    query = query.range(offset, offset + limit - 1);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data as ProjectRow[];
}

Deno.serve(async (req: Request) => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method === 'OPTIONS') return json({ ok: true });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const internalRequest = req.headers.has('x-sync-token');
  if (!internalRequest && Deno.env.get('SITEFINDER_LEGACY_PROJECT_SYNC') !== 'enabled')
    return json({ error: 'Manual project sync disabled' }, 503);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: 'SiteFinder Attio sync is not fully configured' }, 503);
  }

  if (internalRequest && (!isExplicitlyEnabled(Deno.env.get('CCS_ATTIO_AUTO_SYNC_ENABLED')) ||
      req.headers.get('x-sync-token') !== jobKey('mirror'))) {
    return json({ error: 'Unauthorised' }, 401);
  }
  if (!internalRequest) {
    const authorization = req.headers.get('Authorization') || '';
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !scopedOperator(userData.user, 'project')) {
      return json({ error: 'Authorised GSD account required' }, 403);
    }
  }

  let body: JsonRecord;
  try {
    body = await req.json() as JsonRecord;
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request' }, 400);
  const inspect = body.action === 'inspect' && Object.keys(body).length === 1;
  const scope = selection(body);
  if (internalRequest && (!scope || !('ids' in scope) || scope.ids.length > 10))
    return json({ error: 'Only explicit import batches are supported' }, 403);
  if (!inspect && !scope) return json({ error: 'Expected explicit project IDs or sync_batch with offset and limit' }, 400);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const projects = scope ? await loadProjects(db, scope) : [];
    const selectedIds = new Set(projects.map(project => project.project_id));
    if (scope && 'ids' in scope && (projects.length !== scope.ids.length ||
      !scope.ids.every(id => selectedIds.has(id)))) {
      return json({error:'Incomplete project selection. Refresh and reselect projects.'}, 409);
    }
    if (scope && !projects.length) {
      return json({ok:true, requested:0, synced:0, failed:0,
        failures:[], warnings:[], next_offset:null, complete:true});
    }
    if (scope && !await latestImportCovers(db, projects)) {
      return json({error:'Site details need rechecking. No projects in this batch were synced.'}, 409);
    }
    const attio = await legacyAttio('project');
    if (!attio) return json({error:'Attio project connection not verified.'},503);
    const objects = await attio.listObjects();
    const projectObject = 'projects';
    if (objects.filter(object => object.api_slug === projectObject).length !== 1)
      return json({error:'Expected a single configured Projects object.'}, 409);
    const initialAttributes = await attio.listAttributes(projectObject);
    if (!scope) {
      return json({
        ok: true,
        project_object: projectObject,
        objects: objects.map(object => ({
          api_slug: object.api_slug,
          singular_noun: object.singular_noun,
          plural_noun: object.plural_noun,
        })),
        project_attributes: initialAttributes.map(attribute => ({
          title: attribute.title,
          api_slug: attribute.api_slug,
          type: attribute.type,
          is_writable: attribute.is_writable,
          is_multiselect: attribute.is_multiselect,
          has_relationship: Boolean((attribute as { relationship?: unknown }).relationship),
        })),
      });
    }
    // Never infer a CRM stage from site dates or provision missing fields.
    const protectedFields = new Set(['stage', 'status', 'project_stage', 'project_status']);
    const attributes = initialAttributes.filter(attribute =>
      attribute.type !== 'status' && attribute.is_archived === false && attribute.is_writable === true &&
      (attribute.type !== 'record-reference' || acceptsReference(attribute,
        ['site_contacts','site_contact','sitefinder_contacts'].includes(attribute.api_slug) ? 'people' : 'companies',
        attio.workspace)) &&
      !protectedFields.has(normaliseSlug(attribute.api_slug)) &&
      !protectedFields.has(normaliseSlug(attribute.title)));
    const warnings: string[] = [];
    const syncedIds: string[] = [];
    const failures: Array<{ project_id: string; error: string }> = [];
    for (const project of projects) {
      try {
        await syncProject(db, attio, projectObject, attributes, project);
        syncedIds.push(project.project_id);
      } catch {
        const message = 'Project mirror unconfirmed. Reconcile before retrying.';
        failures.push({ project_id: project.project_id, error: message });
        await saveLink(db, {
          entityType: 'project',
          sourceKey: project.project_id,
          sourceName: project.project_name,
          projectId: project.project_id,
          objectSlug: projectObject,
          sitefinderUrl: sitefinderProjectUrl(project.project_id),
          status: 'error',
          error: message,
        }).catch(() => undefined);
      }
    }

    // The importer needs exact outcomes, not provider errors or CRM metadata.
    if (internalRequest) return json({
      ok: failures.length === 0, requested: projects.length, complete: true,
      synced: syncedIds.length, failed: failures.length, project_ids: syncedIds,
      failed_ids: failures.map(row => row.project_id),
    }, failures.length ? 207 : 200);
    const complete = 'ids' in scope || projects.length < scope.limit;
    return json({
      ok: failures.length === 0,
      project_object: projectObject,
      requested: projects.length,
      synced: syncedIds.length,
      failed: failures.length,
      failures,
      warnings,
      next_offset: 'offset' in scope && !complete ? scope.offset + projects.length : null,
      complete,
    }, failures.length ? 207 : 200);
  } catch {
    return json({ error: 'Project mirror unconfirmed' }, 500);
  }
});
