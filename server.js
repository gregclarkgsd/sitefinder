import express from 'express';
import { createHash } from 'node:crypto';
import { legacyOperator } from './supabase/functions/_shared/legacy-boundary.js';
import { readPages } from './supabase/functions/_shared/read-pages.js';
import { alignCcsMarkers, assertSafeCcsFeedSnapshot, ccsIdentityIndex, validSiteDetail } from './supabase/functions/_shared/sync-safety.js';
import { compareSchedule } from './src/legacyFeed.js';
import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createClient } from '@supabase/supabase-js';
import {
  researchCredentialMatches,
  tokenHashMatches,
} from './credential-utils.js';
import { createSiteFinderClient, createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import {
  applyResearchIngestMessage,
  parseResearchRunId,
} from './research-agent-ingest.js';
import {
  applyResearchCandidateReview,
  applyResearchRunRequest,
  applyResearchRunControl,
  parseResearchControlRequest,
  parseResearchRunRequest,
  parseResearchReviewRequest,
  ResearchActionError,
} from './research-agent-actions.js';
import {
  claimNextResearchRun,
  parseResearchQueueClaimRequest,
} from './research-agent-queue.js';

import { resolveResearchWorker, workspaceResearchAction } from './workspace-research.js';
import { researchSignals } from './src/companyResearch.js';
import { canonical, correspondencePractice, targetPosition } from './src/teamFocus.js';
import { workspaceMode, resolveWorkspace, stillSelected, canReturnPreview, workspaceProjects, workspaceDetail } from './workspace-access.js';

import { stillAdmin, lastImport, reviewedThrough } from './workspace-access.js';
import { discoveryFilter, discoveryIssue, discoveryQuery, legacyDiscoveryQuery, newestFirst, latestChangeFirst } from './workspace-discovery.js';
import { buyerRole, buyerFilters, compareQuotes, contractorHistory, dailyReviewRows, earliestAction, londonDay, matchesBuyer, matchesPackage, matchesQuote, matchesSiteFinish,
  matchesQuoteAward, projectSearchText, quoteAwards, quoteFilters, registerCoverage, importChecks, validImportCounts, siteQuarterPattern, workspaceSitePattern } from './src/projectInbox.js';
import { loadConnections, pairingSession } from './workspace-connections.js';
import { workspaceFiles } from './workspace-files.js';
import { loadWorkspaceViews, settingsVersion } from './workspace-views.js';
const useWorkspaces = workspaceMode(process.env.SITEFINDER_ACCESS_MODE);
const historyEnabled=useWorkspaces && process.env.SITEFINDER_WORKSPACE_HISTORY==='enabled';
const receiptsEnabled=useWorkspaces && process.env.SITEFINDER_WORKSPACE_IMPORTS==='enabled';
const editNotes = useWorkspaces && process.env.SITEFINDER_WORKSPACE_NOTES === 'enabled';
const app = express();
const PORT = process.env.PORT || 8787;
const serveRegister = process.env.SITEFINDER_WORKSPACE_UI === 'enabled';
if (serveRegister && !useWorkspaces) throw Error('The register requires workspace access mode');
const MARKERS = 'https://ccsfilestore.blob.core.windows.net/constructionmap/live/json/sitemarkers.json';
const DETAILS = 'https://portal.ccscheme.org.uk/api/searchwebapi/getsiteposterdetails';
const CACHE_TTL_MS = 30 * 60_000;
const SCHEDULE_CACHE_TTL_MS = 15 * 60_000;
const CACHE_POLL_MS = 60_000;
const REFRESH_AHEAD_MS = 2 * CACHE_POLL_MS;
let markerCache = { at: 0, data: [], lastAttemptAt: 0, lastError: null };
let markerRefresh = null;
let scheduleCache = { at: 0, data: new Map(), lastAttemptAt: 0, lastError: null };
let scheduleRefresh = null;
const supabaseUrl = process.env.VITE_SUPABASE_URL;
const workspaceViews=loadWorkspaceViews(useWorkspaces ? process.env.SITEFINDER_SHORTLIST_VIEWS : undefined,supabaseUrl);
// An optional review fingerprint must never break an otherwise valid
// register on an older deployment with a non-canonical database URL.
function registerSettings({id,role}) {
  // Members and viewers also need to invalidate an open fit check. Only
  // fingerprint the team-visible profile, never return the proposal version.
  if (role!=='admin') {
    const profile=workspaceViews(id);
    return profile ? {profileDigest:createHash('sha256').update(JSON.stringify(
      ['team-profile-v1',id,canonical(profile)])).digest('hex')} : {};
  }
  try { return {settingsVersion:settingsVersion(supabaseUrl,id,workspaceViews(id))}; }
  catch { return {}; }
}
// The isolated local register can replay current imports while using the
// reduced activity schema. The hosted synthetic overlay still predates them.
const legacyStaging = supabaseUrl === 'https://ezkqrrufvstfvbtrdjao.supabase.co';
const historyOptions = {
  syntheticOverlay: legacyStaging || supabaseUrl === 'http://127.0.0.1:57981',
  changeEvidence: !legacyStaging,
};
const connections = useWorkspaces && loadConnections(supabaseUrl);
const stagingRevision = serveRegister && supabaseUrl === 'https://ezkqrrufvstfvbtrdjao.supabase.co'
  && /^[a-f0-9]{40}$/.test(process.env.SITEFINDER_STAGING_REVISION || '')
  ? process.env.SITEFINDER_STAGING_REVISION : undefined;
const stagingProfiles = stagingRevision && process.env.SITEFINDER_STAGING_PROFILES==='synthetic-v1'
  ? 'synthetic-v1' : undefined;
const packageEnabled = Boolean(stagingRevision) || (useWorkspaces && supabaseUrl === 'http://127.0.0.1:57981'
  && process.env.SITEFINDER_SYNTHETIC_PACKAGES === 'enabled');
const fileReader = useWorkspaces && workspaceFiles(supabaseUrl,process.env.VITE_SUPABASE_PUBLISHABLE_KEY,stagingRevision);
const personalReviews = historyEnabled && receiptsEnabled && !stagingRevision &&
  process.env.SITEFINDER_WORKSPACE_REVIEWS === 'enabled';
const privateViews = useWorkspaces && supabaseUrl==='http://127.0.0.1:57981' &&
  process.env.SITEFINDER_LOCAL_REGISTER_VIEWS==='enabled';
const stagingCatchup = Boolean(stagingRevision && historyEnabled && receiptsEnabled &&
  process.env.SITEFINDER_STAGING_CATCHUP === 'read-only');
const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
const researchIngestToken = process.env.RESEARCH_AGENT_INGEST_TOKEN;
const researchIngestTokenHash = process.env.RESEARCH_AGENT_INGEST_TOKEN_SHA256;
const legacyOrigin = 'https://gsd-sitefinder.onrender.com';
const localOrigin = 'http://127.0.0.1:' + PORT;
const siteFinderOrigin = String(process.env.SITEFINDER_URL || (useWorkspaces ? localOrigin : legacyOrigin)).replace(/\/+$/, '');
const pairingForGoogle=serveRegister && siteFinderOrigin.startsWith('https://') &&
  process.env.SITEFINDER_SANDBOX_GOOGLE==='enabled' ? connections?.pairing : undefined;
const attioPairing=serveRegister && siteFinderOrigin.startsWith('https://') &&
  process.env.SITEFINDER_SANDBOX_ATTIO==='enabled' ? connections?.attioPairing : undefined;
const compareTestContact=Boolean(serveRegister && !stagingRevision && connections &&
  siteFinderOrigin.startsWith('https://') && process.env.SITEFINDER_SANDBOX_COMPARE==='enabled');
if (serveRegister && (process.env.SITEFINDER_LOOPBACK === 'enabled'
  ? siteFinderOrigin !== localOrigin
  : !siteFinderOrigin.startsWith('https://') || new URL(siteFinderOrigin).origin !== siteFinderOrigin || siteFinderOrigin === legacyOrigin)) {
  throw Error('Set SITEFINDER_URL to a dedicated HTTPS workspace origin');
}
const oauthIssuer = supabaseUrl ? `${supabaseUrl.replace(/\/+$/, '')}/auth/v1` : null;
const mcpTokenHash = process.env.SITEFINDER_MCP_TOKEN_SHA256;
const authClient = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  : null;
const researchAdminClient = !useWorkspaces && supabaseUrl && supabaseSecretKey
  ? createClient(supabaseUrl, supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  : null;

const targetAuthority = /London Borough|City of London|Westminster|Royal Borough of (Greenwich|Kensington and Chelsea)|Essex|Kent|Surrey|Hertfordshire|Berkshire|Buckinghamshire|Hampshire|Sussex|Oxfordshire|Bedfordshire|Harlow|Canterbury|Sevenoaks|Elmbridge|Wealden|Arun|Winchester|Oxford City|Luton|Dacorum|Watford|St Albans|Three Rivers|Welwyn|Stevenage|Broxbourne|Basildon|Braintree|Brentwood|Castle Point|Chelmsford|Colchester|Epping Forest|Maldon|Rochford|Southend|Thurrock|Ashford|Dartford|Dover|Folkestone|Gravesham|Maidstone|Medway|Swale|Thanet|Tonbridge|Tunbridge|Epsom|Guildford|Mole Valley|Reigate|Runnymede|Spelthorne|Tandridge|Waverley|Woking|Bracknell|Reading|Slough|Windsor|Wokingham|Milton Keynes|Basingstoke|Eastleigh|Fareham|Gosport|Hart District|Havant|New Forest|Portsmouth|Rushmoor|Southampton|Test Valley|Brighton|Chichester|Crawley|Horsham|Lewes|Mid Sussex|Rother|Worthing|Adur|Cherwell|West Oxfordshire|Vale of White Horse|Bedford Borough|Central Bedfordshire/i;

app.set('trust proxy', 1);
// The initial Render staging service is for reading synthetic fixtures.
// The independently operated worker and local rehearsals have their own entry points.
if (stagingRevision) {
  app.use('/api', (req, res, next) => {
    res.set('X-SiteFinder-Revision', stagingRevision);
    if (req.method === 'GET' || req.method === 'HEAD') {
      const expected = req.get('X-SiteFinder-Revision');
      if (expected !== undefined && expected !== stagingRevision)
        return res.set('Cache-Control','no-store').status(409).json({error:'Staging revision changed'});
      return next();
    }
    return res.set('Cache-Control','no-store').status(403).json({error:'Staging is read-only'});
  });
}
app.use(express.json({ limit: '1mb' }));

function bearerToken(req) {
  const header = String(req.get('authorization') || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function requireResearchIngestAuth(req, res, next) {
  const requested = req.get('X-SiteFinder-Workspace');
  if (useWorkspaces) {
    res.set('Cache-Control','private, no-store');
    const token = bearerToken(req);
    if (!authClient || !token) return res.status(401).json({error: 'Worker session required'});
    try {
      const {data,error} = await authClient.auth.getUser(token);
      if (error || !data.user) return res.status(401).json({error: 'Invalid worker session'});
      req.researchClient = await resolveResearchWorker({
        url: supabaseUrl, key: supabaseKey, token, user: data.user, requested,
      });
      if (!req.researchClient) return res.status(403).json({error: 'Worker workspace not authorised'});
      return next();
    } catch {
      return res.status(503).json({error: 'Worker authorisation unavailable'});
    }
  }
  if (requested !== undefined) return res.status(403).json({error: 'Workspace worker requires workspace mode'});
  req.researchClient = researchAdminClient;
  if (!researchAdminClient || (!researchIngestToken && !researchIngestTokenHash)) {
    return res.status(503).json({ error: 'Research ingestion is not configured' });
  }
  if (!researchCredentialMatches(
    bearerToken(req),
    researchIngestToken,
    researchIngestTokenHash,
  )) {
    return res.status(401).json({ error: 'Invalid research ingestion credential' });
  }
  return next();
}

function isLocalPreview(req) {
  const address = req.socket.remoteAddress;
  return !process.env.RENDER
    && process.env.NODE_ENV !== 'production'
    && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
}

function setAuthChallenge(res) {
  const resourceMetadata = `${siteFinderOrigin}/.well-known/oauth-protected-resource/mcp`;
  res.set('WWW-Authenticate', `Bearer realm="GSD SiteFinder", resource_metadata="${resourceMetadata}"`);
}

async function requireSiteFinderAuth(req, res, next) {
  res.set('Cache-Control','private, no-store');
  // Never silently serve the single-company feed for a tenant-scoped request.
  if (!useWorkspaces && req.get('X-SiteFinder-Workspace') !== undefined) {
    return res.status(403).json({error: 'Workspace selection requires workspace mode'});
  }
  if (!useWorkspaces && isLocalPreview(req)) {
    req.siteFinderAuth = { type: 'local', email: 'local-preview' };
    return next();
  }

  const token = bearerToken(req);
  if (!useWorkspaces && tokenHashMatches(token, mcpTokenHash)) {
    req.siteFinderAuth = { type: 'mcp', email: 'sitefinder-mcp' };
    req.siteFinderToken = token;
    return next();
  }

  if (!token || !authClient) {
    setAuthChallenge(res);
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const { data, error } = await authClient.auth.getUser(token);
    const email = String(data.user?.email || '').toLowerCase();
    if (useWorkspaces && error && (error.name==='AuthRetryableFetchError' ||
        error.status===429 || error.status>=500)) {
      return res.status(503).json({error:'Authentication service unavailable'});
    }
    if (error || !data.user || (!useWorkspaces && !legacyOperator(data.user))) {
      setAuthChallenge(res);
      return res.status(401).json({ error: 'Invalid or unauthorised session' });
    }
    if (useWorkspaces) {
      req.workspace = await resolveWorkspace({
        url: supabaseUrl, key: supabaseKey, token, user: data.user,
        requested: req.get('X-SiteFinder-Workspace'),
      });
      if (connections) {
        req.pairingActor = pairingSession(token, data.user.id);
        if (req.workspace?.role !== 'admin') {
          const tenant = req.workspace?.id ?? req.get('X-SiteFinder-Workspace')?.toLowerCase();
          connections.release(tenant, req.pairingActor);
        }
      }
      if (!req.workspace) return res.status(403).json({error: 'A single authorised workspace is required'});
    }
    req.siteFinderAuth = { type: 'user', email, userId: data.user.id };
    req.siteFinderToken = token;
    return next();
  } catch {
    return res.status(503).json({ error: 'Authentication service unavailable' });
  }
}

function validateMcpOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  const allowed = new Set(useWorkspaces ? [siteFinderOrigin] : [
    legacyOrigin, siteFinderOrigin,
    'http://127.0.0.1:8787',
    'http://localhost:8787',
  ]);
  return allowed.has(origin)
    ? next()
    : res.status(403).json({ error: 'Origin not allowed' });
}

export function isTargetProject(project) {
  return targetAuthority.test(String(project.LaId || ''));
}

function cacheStatus(cache, size, ttl) {
  if (!size) return cache.lastError ? 'error' : 'warming';
  return cache.lastError || Date.now() - cache.at >= ttl ? 'stale' : 'ready';
}

function markerStatus() {
  return cacheStatus(markerCache, markerCache.data.length, CACHE_TTL_MS);
}

function scheduleStatus() {
  return authClient ? cacheStatus(scheduleCache, scheduleCache.data.size, SCHEDULE_CACHE_TTL_MS) : 'disabled';
}

// Refresh before the hard expiry. A failed early attempt must not be
// reported as fresh; retain the last good rows and allow a foreground retry.
function reuseCache(cache, ttl, background) {
  const age = Date.now() - cache.at;
  if (cache.lastError) return background && Date.now() - cache.lastAttemptAt < 5 * CACHE_POLL_MS;
  return age < ttl - (background ? REFRESH_AHEAD_MS : 0);
}

async function markers(background = false) {
  if (markerCache.data.length && reuseCache(markerCache,CACHE_TTL_MS,background)) return markerCache.data;
  if (markerRefresh) return markerRefresh;
  markerRefresh = (async () => {
    markerCache.lastAttemptAt = Date.now();
    try {
      const response = await fetch(MARKERS, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`CCS marker feed returned ${response.status}`);
      const raw = await response.json();
      if (!Array.isArray(raw)) throw new Error('Invalid CCS feed');
      const data = alignCcsMarkers(raw, new Map());
      assertSafeCcsFeedSnapshot(data, data.filter(isTargetProject).length, markerCache.data.filter(isTargetProject).length);
      markerCache = {
        at: Date.now(),
        data,
        lastAttemptAt: markerCache.lastAttemptAt,
        lastError: null,
      };
      return markerCache.data;
    } catch (error) {
      markerCache.lastError = error instanceof Error ? error.message : String(error);
      if (markerCache.data.length) return markerCache.data;
      throw error;
    } finally {
      markerRefresh = null;
    }
  })();
  return markerRefresh;
}

async function projectSchedules(background = false) {
  if (!authClient) return scheduleCache.data;
  if (scheduleCache.data.size && reuseCache(scheduleCache,SCHEDULE_CACHE_TTL_MS,background)) return scheduleCache.data;
  if (scheduleRefresh) return scheduleRefresh;
  scheduleRefresh = (async () => {
    scheduleCache.lastAttemptAt = Date.now();
    try {
      const signal = AbortSignal.timeout(20_000);
      const rows = await readPages(options => authClient.from('ccs_project_schedule')
        .select('project_id,site_start_date,site_end_date,site_closed,is_active', options)
        .eq('is_active', true).abortSignal(signal), 'project_id');
      if (!rows.length) throw new Error('No schedule available');
      const index = ccsIdentityIndex(rows.map(row => row.project_id));
      const byId = new Map(rows.map(row => [row.project_id, row]));
      scheduleCache = {
        at: Date.now(),
        data: new Map(Array.from(index, ([number, key]) => ['site' + number, byId.get(key)])),
        lastAttemptAt: scheduleCache.lastAttemptAt,
        lastError: null,
      };
      return scheduleCache.data;
    } catch (error) {
      scheduleCache.lastError = error instanceof Error ? error.message : String(error);
      if (scheduleCache.data.size) return scheduleCache.data;
      return new Map();
    } finally {
      scheduleRefresh = null;
    }
  })();
  return scheduleRefresh;
}

function withinDateRange(value, from, to) {
  if (!from && !to) return true;
  if (!value) return false;
  const date = String(value).slice(0, 10);
  return (!from || date >= from) && (!to || date <= to);
}

async function enrichedMarkers() {
  const [all, schedules] = await Promise.all([markers(), projectSchedules()]);
  const stale = markerCache.data!==all || markerStatus()!=='ready' ||
    (authClient!=null && (scheduleCache.data!==schedules || scheduleStatus()!=='ready'));
  const scheduleComparison = stale || !authClient ? null :
    compareSchedule(all,schedules,isTargetProject,markerCache.at,scheduleCache.at);
  const projects = all.map(project => {
    const schedule = schedules.get(String(project.Id));
    return schedule ? {
      ...project,
      Id: schedule.project_id,
      SiteStartDate: schedule.site_start_date,
      SiteEndDate: schedule.site_end_date,
      SiteClosed: schedule.site_closed,
    } : project;
  });
  return {projects,stale,scheduleComparison,updatedAt:new Date(markerCache.at).toISOString()};
}

// Use the existing access heartbeat to notice another device's review.
// A personal cutoff must never be broadcast to the workspace channel.
async function registerReceipt(workspace) {
  const receipt=await lastImport(workspace);
  if (receipt && (personalReviews || stagingCatchup) && ['admin','member'].includes(workspace.role))
    receipt.reviewedThrough=await reviewedThrough(workspace,receipt.importedAt);
  return receipt;
}

function sameReceipt(a,b) {
  return a?.capturedAt===b?.capturedAt && a?.importedAt===b?.importedAt &&
    a?.baseline===b?.baseline && a?.accepted===b?.accepted && a?.added===b?.added && a?.changed===b?.changed &&
    a?.reviewedThrough===b?.reviewedThrough;
}

async function loadWorkspaceRegister(workspace,receipt) {
  const projects=await workspaceProjects(workspace,receiptsEnabled || historyEnabled,
    receiptsEnabled ? receipt : undefined,packageEnabled);
  if (historyEnabled) {
    try {
      const {attachProjectHistory}=await import('./workspace-history.js');
      await attachProjectHistory(workspace,projects,historyOptions);
    } catch {
      // Missing history cannot imply permission to contact or advance a review.
      for (const project of projects) delete project.Contact;
    }
  }
  return projects;
}

// Preview only. Never use a privileged client, infer a workspace from a
// lead ID, or expose provider account details through the workspace API.
if (useWorkspaces) {
  if (fileReader) app.get('/api/workspace/file',requireSiteFinderAuth,fileReader);
  // A multi-workspace admin may sign out from the picker. Only discard
  // this authenticated session's own temporary grants; no provider calls.
  if (pairingForGoogle || attioPairing) app.post('/api/workspace/connections/release',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const token=bearerToken(req);
    if (!token || !authClient || req.get('origin')!==siteFinderOrigin) return res.sendStatus(403);
    try {
      const {data,error}=await authClient.auth.getUser(token);
      const actor=!error && data.user?.id && pairingSession(token,data.user.id);
      if (!actor) return res.sendStatus(401);
      connections.releaseSession(actor);
      return res.status(204).end();
    } catch {
      return res.sendStatus(503);
    }
  });
  function providerAccess(req,res) {
    return async () => {
      if (res.destroyed) return false;
      const current = await stillAdmin(req.workspace);
      if (!current) connections.release(req.workspace.id,req.pairingActor);
      return current && !res.destroyed;
    };
  }
  for(const [provider,path,pairing] of [['gmail','google',pairingForGoogle],['attio','attio',attioPairing]]){
    if(!pairing)continue;
    const base='/workspace/'+path;
    const name = state => '__Host-sf-'+path+'-' + state.slice(0,16);
    const cookie = {path:'/',secure:true,httpOnly:true,sameSite:'lax'};
    app.get(base+'/callback',(req,res)=>{
      res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"});
      const query=req.query;
      let ok=false;
      if(typeof query.state==='string' && /^[A-Za-z0-9_-]{43}$/.test(query.state)){
        const key=name(query.state);
        const binding=req.get('cookie')?.split(/;\s*/).find(v=>v.startsWith(key+'='))?.slice(key.length+1);
        ok=pairing.receive(query,binding);
        res.clearCookie(key,cookie);
      }
      return res.redirect(303,ok?base+'/returned':base+'/incomplete');
    });
    app.get([base+'/returned',base+'/incomplete'],(req,res)=>{
      res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"});
      res.type('text').send(req.path.endsWith('/returned')
        ? 'Return to the original SiteFinder tab and choose Finish connection. The account is not connected yet.'
        : 'Account not connected. Close this tab and try again from SiteFinder.');
    });
    app.post('/api/workspace/connections/'+provider+'/pair/:action',requireSiteFinderAuth,async(req,res)=>{
      const {id,role}=req.workspace;
      if(role!=='admin'||req.get('origin')!==siteFinderOrigin||req.get('X-SiteFinder-Workspace')!==id)return res.sendStatus(403);
      const token=req.pairingActor;
      if (!token) return res.sendStatus(403);
      switch(req.params.action){
        case 'start': {
          const result=pairing.start(id,token,siteFinderOrigin);
          if(!result)return res.sendStatus(409);
          const state=new URL(result.url).searchParams.get('state');
          res.cookie(name(state),result.cookie,{...cookie,maxAge:300000});
          return res.json({url:result.url,remainingMs:pairing.remainingMs(id,token)});
        }
        case 'cancel':return res.status(pairing.cancel(id,token)?204:409).end();
        case 'finish':return res.status(await pairing.finish(id,token,providerAccess(req,res))?204:409).end();
        case 'disconnect':return res.status(pairing.disconnect(id,token)?204:409).end();
        default:return res.sendStatus(404);
      }
    });
  }
  app.get('/api/workspace/connections',requireSiteFinderAuth,(req,res)=>{
    const {id,role}=req.workspace;
    const admin=role==='admin';
    res.set('Cache-Control','private, no-store').json({workspace:id,role,admin,
      available:admin ? connections?.available(id,req.pairingActor)??[] : [],
      attioConfiguredMs:admin ? connections?.configuredRemaining(id,'attio') : undefined,
      gmailConfiguredMs:admin ? connections?.configuredRemaining(id,'gmail') : undefined,
      compareTestContact:compareTestContact && role==='admin' && req.pairingActor ? true : undefined,
      attioPairing:role==='admin' ? attioPairing?.status(id,req.pairingActor) : undefined,
      gmailPairing:role==='admin' ? pairingForGoogle?.status(id,req.pairingActor) : undefined,
      attioRemainingMs:role==='admin' ? attioPairing?.remainingMs(id,req.pairingActor) : undefined,
      gmailRemainingMs:role==='admin' ? pairingForGoogle?.remainingMs(id,req.pairingActor) : undefined});
  });
  app.post(['/api/workspace/connections/:provider/verify','/api/workspace/connections/:provider/compare'],requireSiteFinderAuth,async(req,res)=>{
    const compare=req.path.toLowerCase().replace(/\/$/,'').endsWith('/compare');
    if(compare && (!compareTestContact || req.params.provider!=='attio' || !req.pairingActor ||
      Object.keys(req.query).length || req.body!=null || req.get('transfer-encoding') ||
      Number(req.get('content-length') || 0)!==0))return res.sendStatus(403);
    if(req.get('origin')!==siteFinderOrigin || req.workspace.role!=='admin' ||
       req.get('X-SiteFinder-Workspace')!==req.workspace.id || !connections) {
      return res.sendStatus(403);
    }
    try {
      const authorised=providerAccess(req,res);
      const result=await connections.verify(req.workspace.id,req.params.provider,req.pairingActor,
        authorised,compare);
      // verify checks membership under the grant lock. Only a request
      // rejected before acquiring it (null) needs a separate check.
      if(result===false || (result===null && !await authorised()))return res.sendStatus(403);
      if(result===null)return res.sendStatus(409);
      res.set('Cache-Control','private, no-store').json({...result,workspace:req.workspace.id,role:req.workspace.role,
        configuredMs:connections.configuredRemaining(req.workspace.id,req.params.provider)});
    } catch {
      res.sendStatus(503);
    }
  });
  // Identity check for agents before sending any project IDs. Never enumerate
  // memberships, use a display name to select a tenant or read the register.
  app.get('/api/workspace/identity', requireSiteFinderAuth, async (req,res) => {
    const {id,role,db}=req.workspace;
    try {
      const {data,error}=await db.from('tenants').select('id,name').eq('id',id).limit(1);
      const team=data?.[0];
      if (error || team?.id!==id || typeof team.name!=='string' || !team.name.trim())
        return res.status(503).json({error:'Workspace identity unavailable'});
      if (!await stillSelected(req.workspace)) return res.sendStatus(403);
      res.set('Cache-Control','private, no-store').json({workspace_id:id,workspace_name:team.name.trim(),role,
        workspace_morning:workspaceViews(id)?.morning,workspace_focus:workspaceViews(id)?.focus});
    } catch { res.status(503).json({error:'Workspace identity unavailable'}); }
  });
  app.get('/api/workspace/access', requireSiteFinderAuth, async (req,res) => {
    const {id,role}=req.workspace;
    res.set('Cache-Control','private, no-store');
    if (!receiptsEnabled) return res.json({workspace:id,role,...registerSettings(req.workspace)});
    try {
      const receipt=await registerReceipt(req.workspace);
      if (!await stillSelected(req.workspace)) return res.sendStatus(403);
      res.json({workspace:id,role,...registerSettings(req.workspace),capturedAt:receipt?.capturedAt ?? null,
        reviewedThrough:receipt?.reviewedThrough});
    } catch { return res.status(502).json({error:'Register status unavailable'}); }
  });
  if (personalReviews) app.post('/api/workspace/register-review', requireSiteFinderAuth, async (req,res) => {
    const {db,id,role} = req.workspace;
    if (req.get('origin')!==siteFinderOrigin || req.get('X-SiteFinder-Workspace')!==id ||
        !['admin','member'].includes(role)) return res.sendStatus(403);
    const captured = req.body?.capturedAt;
    if (typeof captured!=='string' || !Number.isFinite(Date.parse(captured)) ||
        Object.keys(req.body).length!==1) return res.sendStatus(400);
    try {
      const receipt=await registerReceipt(req.workspace);
      if (receipt?.capturedAt!==captured) return res.sendStatus(409);
      const coverage=registerCoverage(await loadWorkspaceRegister(req.workspace,receipt));
      if (!validImportCounts(receipt,coverage.projects) || coverage.missingDiscovery || coverage.missingHistory ||
          (receipt.reviewedThrough && coverage.missingChanges))
        return res.status(422).json({error:'Incomplete register. Refresh before marking reviewed.'});
      if (!sameReceipt(receipt,await registerReceipt(req.workspace))) return res.sendStatus(409);
      if (!await stillSelected(req.workspace)) return res.sendStatus(403);
      const {error}=await db.from('workspace_register_reviews')
        .insert({tenant_id:id,captured_at:captured});
      // Duplicate receipt: another tab already recorded this same review.
      if (error && !['23505','42501'].includes(error.code)) throw error;
      if (!await stillSelected(req.workspace)) return res.sendStatus(403);
      if (error?.code==='42501') return res.sendStatus(409);
      return res.status(204).end();
    } catch { return res.status(502).json({error:'Review could not be confirmed'}); }
  });
  if (privateViews) {
    const {validViewList,validViewChange}=await import('./src/registerPreferences.js');
    async function personalViewList(req,res) {
      res.set('Cache-Control','private, no-store');
      const {db,id,userId,role}=req.workspace;
      const writing=req.method==='PUT';
      if (!['admin','member'].includes(role) || req.get('X-SiteFinder-Workspace')!==id ||
          (writing && req.get('origin')!==siteFinderOrigin)) return res.sendStatus(403);
      if (Object.keys(req.query).length || (writing && !validViewChange(req.body))) return res.sendStatus(400);
      try {
        const table=db.from('workspace_personal_views');
        const own=query=>query.eq('tenant_id',id).eq('user_id',userId).eq('workspace_role',role);
        const fields='tenant_id,user_id,workspace_role,revision,entries';
        const query=!writing ? own(table.select(fields)) : req.body.revision===null
          ? table.insert({tenant_id:id,workspace_role:role,entries:req.body.entries}).select(fields)
          : own(table.update({entries:req.body.entries})).eq('revision',req.body.revision).select(fields);
        const {data,error}=await query.maybeSingle();
        if (error?.code==='42501' || !await stillSelected(req.workspace)) return res.sendStatus(403);
        if (writing && (error?.code==='23505' || (!error && !data))) return res.sendStatus(409);
        if (error || (data && (data.tenant_id!==id || data.user_id!==userId || data.workspace_role!==role)))
          throw Error();
        const result=data ? {revision:data.revision,entries:data.entries} : {revision:null,entries:[]};
        if (!validViewList(result)) throw Error();
        return res.json({workspace:id,role,...result});
      } catch { return res.status(502).json({error:'Could not confirm personal views'}); }
    }
    app.get('/api/workspace/my-views',requireSiteFinderAuth,personalViewList);
    app.put('/api/workspace/my-views',requireSiteFinderAuth,personalViewList);
  }
  // Team notes are private. Never append them to public CCS detail or MCP output.
  app.get('/api/workspace/notes/:id',requireSiteFinderAuth,async(req,res)=>{
    const {id,db}=req.workspace;
    const project=req.params.id;
    if(!workspaceSitePattern.test(project))return res.sendStatus(400);
    try {
      const {data,error}=await db.from('project_notes')
        .select('tenant_id,project_id,note,ccs_projects!inner(is_active)')
        .eq('tenant_id',id).eq('project_id',project).eq('ccs_projects.is_active',true).maybeSingle();
      if(error || (data && (data.tenant_id!==id || data.project_id!==project)))throw Error();
      if(!await stillSelected(req.workspace))return res.status(403).json({error:'Workspace access changed'});
      return res.json({note:data?.note??null,canEdit:editNotes && ['admin','member'].includes(req.workspace.role)});
    } catch {
      return res.status(502).json({error:'Project note unavailable'});
    }
  });
  if (editNotes) app.put('/api/workspace/notes/:id', requireSiteFinderAuth, async (req,res) => {
    const {db,id,role}=req.workspace;
    if (req.get('origin') !== siteFinderOrigin || req.get('X-SiteFinder-Workspace') !== id ||
        !['admin','member'].includes(role)) return res.sendStatus(403);
    const {previous,note}=req.body ?? {};
    const valid=text=>typeof text==='string' && text.length<=5000 && !text.includes('\0');
    if (!workspaceSitePattern.test(req.params.id) || !valid(note) || !note.trim() ||
        (previous!==null && !valid(previous))) return res.sendStatus(400);
    try {
      const {data,error}=await db.rpc('save_workspace_note',{
        workspace_id:id,site_id:req.params.id,previous_note:previous,new_note:note
      });
      if (error?.code==='42501') return res.sendStatus(403);
      if (error) throw Error();
      if (data!==true) return res.sendStatus(409);
      return res.status(204).end();
    } catch {
      return res.status(502).json({error:'Could not confirm note save'});
    }
  });
  app.get(['/api/workspace/research','/api/workspace/research/coverage'], requireSiteFinderAuth, async (req,res) => {
    const coverage=/\/coverage\/?$/i.test(req.path);
    res.set('Cache-Control','private, no-store');
    const {db,id} = req.workspace;
    try {
      const rows = (table,fields) => readPages(options=>db.from(table)
        .select('tenant_id,id,'+fields,options).eq('tenant_id',id),'id');
      const [tasks,candidates]=await Promise.all([
        rows('research_tasks','run_id,company_id,company_name,domain'),
        rows('research_candidates',coverage ? 'run_id,task_id,company_id,job_title,review_status,created_at,crm_comparison,email_status,source_kind'
          : 'run_id,task_id,company_id,name,job_title,source_kind,source_url,evidence_excerpt,review_status,crm_comparison,email_status,confidence,created_at'),
      ]);
      const byId=new Map(tasks.map(t=>[t.id,t]));
      const focus=workspaceViews(id)?.focus;
      const results=candidates.map(c=>{
        const t=byId.get(c.task_id);
        if(c.tenant_id!==id || t?.tenant_id!==id || t.run_id!==c.run_id || t.company_id!==c.company_id)
          throw Error('Invalid research attribution');
        if (coverage) return {
          company:t.company_name, domain:t.domain, role:buyerRole(c.job_title),
          ...(focus && targetPosition(c.job_title,focus)),
          signals:researchSignals(c.crm_comparison,c.email_status,c.source_kind),
          decision:c.review_status, foundAt:c.created_at,
        };
        return {
          id:c.id, name:c.name, title:c.job_title, company:t.company_name, domain:t.domain,
          source:c.source_url, kind:c.source_kind, excerpt:c.evidence_excerpt,
          decision:c.review_status, comparison:c.crm_comparison, emailStatus:c.email_status,
          foundAt:c.created_at,confidence:c.confidence,
        };
      });
      const canReview=!stagingRevision && ['admin','member'].includes(req.workspace.role);
      const allowed=canReview && !coverage ? canReturnPreview : stillSelected;
      if(!await allowed(req.workspace))return res.status(403).json({error:'Workspace access changed'});
      if (coverage) return res.json({workspace_id:id,results,workspace_focus:focus});
      return res.json({results,canReview});
    } catch {
      return res.status(502).json({error:'Research results unavailable'});
    }
  });
  app.get('/api/outreach/:leadId/preview', requireSiteFinderAuth, async (req,res) => {
    const {db,id,role} = req.workspace;
    if (!['member','admin'].includes(role)) return res.status(403).json({error:'Member access required'});
    const lead = req.params.leadId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(lead)) {
      return res.status(400).json({error:'Invalid lead ID'});
    }
    try {
      const {data,error} = await db.rpc('workspace_handoff_preview',{t:id,lead});
      if (error) throw error;
      if (!(await canReturnPreview(req.workspace))) {
        return res.status(403).json({error:'Workspace access changed'});
      }
      if (data === null) return res.status(404).json({error:'Preview unavailable'});
      if (!['attio','gmail'].includes(data.provider) || typeof data.digest !== 'string'
        || !/^[0-9a-f]{64}$/.test(data.digest)) throw new Error('Invalid preview');
      return res.json({provider:data.provider,digest:data.digest,previewOnly:true,dispatchAuthorized:false});
    } catch {
      return res.status(503).json({error:'Preview unavailable'});
    }
  });
}

app.get('/api/projects', requireSiteFinderAuth, async (req, res) => {
  try {
    const q = String(req.query.q || '').toLowerCase();
    const region = String(req.query.region || 'target');
    const completionFrom = String(req.query.completion_from || '').slice(0, 10);
    const completionTo = String(req.query.completion_to || '').slice(0, 10);
    const quarter = req.query.site_finish_quarter;
    const stage = req.query.main_contract_stage;
    const start = req.query.trade_start_quarter;
    const buyer = req.query.buyer_research;
    const quote = req.query.quote_review;
    const award = req.query.quote_award;
    const discovery = (req.workspace ? discoveryQuery : legacyDiscoveryQuery).safeParse(req.query);
    if (!discovery.success || (req.query.tracking_assignee!==undefined && (!req.workspace || !historyEnabled)) ||
        (req.query.import_check!==undefined && (!req.workspace || !historyEnabled)) ||
        (discovery.data.updated_since && (!req.workspace || !historyEnabled || discovery.data.new_since)) || (!historyEnabled &&
        (discovery.data.contact || discovery.data.new_since || discovery.data.seen_from || discovery.data.seen_to ||
          discovery.data.action_due_by || discovery.data.related_activity || discovery.data.daily_review)) ||
        (!req.workspace && (discovery.data.contractor || discovery.data.location || discovery.data.exact_match ||
          discovery.data.main_contractor_id || discovery.data.client_id))) {
      return res.status(400).json({error:'Invalid or unavailable project discovery filter.'});
    }
    if (award !== undefined && (!req.workspace || !historyEnabled || !packageEnabled || !quoteAwards.includes(award))) {
      return res.status(400).json({error:'Invalid or unavailable quote award filter.'});
    }
    if (quote !== undefined && (!req.workspace || !historyEnabled || !quoteFilters.includes(quote))) {
      return res.status(400).json({error:'Invalid or unavailable quote review filter.'});
    }
    if (buyer !== undefined && (!req.workspace || !historyEnabled || !buyerFilters.includes(buyer) ||
        (!packageEnabled && ['recorded','recheck','needs_check'].includes(buyer)))) {
      return res.status(400).json({error:'Invalid or unavailable buyer filter.'});
    }
    if ((stage !== undefined || start !== undefined) && (!req.workspace || !packageEnabled ||
        (stage !== undefined && !['tender','live','unknown','check'].includes(stage)) ||
        (start !== undefined && (typeof start !== 'string' || (start !== 'unknown' && !siteQuarterPattern.test(start)))))) {
      return res.status(400).json({error:'Invalid or unavailable package filter.'});
    }
    if (quarter !== undefined && (!req.workspace || typeof quarter !== 'string' ||
        (quarter !== 'unknown' && !siteQuarterPattern.test(quarter)))) {
      return res.status(400).json({error:'Use a workspace site finish quarter (YYYY-Q1 to YYYY-Q4 or unknown).'});
    }
    const receipt = req.workspace && receiptsEnabled ? await registerReceipt(req.workspace) : null;
    const legacy = req.workspace ? null : await enrichedMarkers();
    const all = legacy ? legacy.projects : await loadWorkspaceRegister(req.workspace,receipt);
    if (req.workspace && receiptsEnabled) {
      const after=await registerReceipt(req.workspace);
      if (receipt && !validImportCounts(receipt,all.length))
        return res.status(422).set('Cache-Control','private, no-store')
          .json({error:'Incomplete workspace register. Check the import before reviewing.'});
      if (!sameReceipt(receipt,after)) {
        return res.status(503).set('Cache-Control','private, no-store')
          .json({error:'Import or review changed during read. Refresh the register.'});
      }
    }
    const coverage = req.workspace ? registerCoverage(all) : null;
    if ((quote || award || buyer) && coverage?.missingHistory) {
      return res.status(503).set('Cache-Control','private, no-store')
        .json({error:quote || award ? 'Quote history unavailable. Refresh before reviewing quotes.'
          : 'Contact history unavailable. Refresh before researching buyers.'});
    }
    const reviewDay = londonDay(Date.now());
    const issue = coverage && discoveryIssue(discovery.data,receipt,coverage,reviewDay);
    if (issue) return res.status(discovery.data.daily_review && discovery.data.daily_review !== reviewDay ? 409 : 503)
      .set('Cache-Control','private, no-store').json({error:issue});
    const related = discovery.data.related_activity && contractorHistory(all);
    const discover = req.workspace && discoveryFilter(discovery.data,receipt,reviewDay,related);
    let filtered = all.filter(x => {
      const haystack = req.workspace ? projectSearchText(x) : [x.Name, x.Client, x.MainContractor, x.LaId].join(' ');
      return (req.workspace || region === 'all' || isTargetProject(x))
        && (!q || haystack.toLowerCase().includes(q))
        && (!discover || discover(x))
        && matchesSiteFinish(x, quarter)
        && matchesPackage(x,stage,start)
        && matchesBuyer(x,buyer)
        && matchesQuote(x,quote,reviewDay)
        && matchesQuoteAward(x,award)
        && withinDateRange(x.SiteEndDate, completionFrom, completionTo);
    });
    if (req.workspace && discovery.data.import_check)
      filtered=filtered.map(p=>({...p,ImportChecks:importChecks(p)}));
    if (req.workspace && discovery.data.daily_review) {
      filtered = dailyReviewRows(filtered, reviewDay).map(({project,review})=>({...project,DailyReview:review}));
    } else if (req.workspace) filtered.sort(quote || award ? compareQuotes :
      discovery.data.action_due_by ? earliestAction : discovery.data.updated_since ? latestChangeFirst : newestFirst);
    if (req.workspace && !(await stillSelected(req.workspace))) {
      return res.status(403).json({error:'Workspace access changed'});
    }
    res.set('Cache-Control', 'private, no-store');
    res.json({
      source: MARKERS, updatedAt: req.workspace ? receipt?.capturedAt ?? null : legacy.updatedAt,
      ...(req.workspace ? {lastImport:receipt,workspace:req.workspace.id,role:req.workspace.role,coverage,
        ...(privateViews && ['admin','member'].includes(req.workspace.role) && {privateViews:true}),
        ...registerSettings(req.workspace),
        shortlistProfile:workspaceViews(req.workspace.id)} : {}),
      stale: req.workspace ? null : legacy.stale,
      ...(legacy && !Object.keys(req.query).length && {scheduleComparison:legacy.scheduleComparison}),
      total: filtered.length, projects: filtered,
    });
  } catch { res.status(502).json({ error: 'Project feed unavailable' }); }
});

app.get('/api/projects/:id', requireSiteFinderAuth, async (req, res) => {
  try {
    const id = String(req.params.id).replace(/^site/, '');
    if (req.workspace ? !workspaceSitePattern.test(req.params.id) : !/^\d+$/.test(id))
      return res.status(400).json({ error: 'Invalid CCS site ID' });
    const sourceUrl = `${DETAILS}/${id}/null`;
    if (req.workspace) {
      const receipt = receiptsEnabled ? await lastImport(req.workspace) : undefined;
      const detail = await workspaceDetail(req.workspace,id,receiptsEnabled || historyEnabled,receipt,packageEnabled);
      if (detail && historyEnabled) {
        // Re-evaluate holds for direct links and agent reads, including
        // activity on inactive jobs. Keep the final access check below.
        try {
          const {attachProjectHistory}=await import('./workspace-history.js');
          await attachProjectHistory(req.workspace,[detail],historyOptions);
        } catch {
          detail.Contact={group:'review',label:'History unavailable'};
        }
      }
      if (receiptsEnabled && (await lastImport(req.workspace))?.capturedAt !== receipt?.capturedAt)
        return res.status(503).json({error:'Import changed during read. Refresh the register.'});
      if (!(await stillSelected(req.workspace))) return res.status(403).json({error:'Workspace access changed'});
      if (!detail) return res.status(404).json({error: 'Project unavailable'});
      const focus=workspaceViews(req.workspace.id)?.focus;
      return res.json({...detail,SourceUrl:sourceUrl,
        contactChannels:focus?.channels,correspondencePractice:correspondencePractice(focus)});
    }
    const response = await fetch(sourceUrl);
    if (!response.ok) throw new Error(`CCS detail feed returned ${response.status}`);
    res.set('Cache-Control', 'private, no-store');
    const detail = await response.json().catch(() => null);
    if (!validSiteDetail(detail,id)) return res.status(502).json({error:'Unverified CCS site detail'});
    res.json({ ...detail, SourceUrl: sourceUrl });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

app.post('/api/research/ingest', requireResearchIngestAuth, async (req, res) => {
  try {
    const result = await applyResearchIngestMessage(req.researchClient, req.body);
    res.status(202).json(result);
  } catch (error) {
    if (req.researchClient.workspaceWorker && error instanceof ResearchActionError) {
      return res.status(409).json({error:'Research evidence unavailable'});
    }
    const validationFailure = error?.name === 'ZodError';
    res.status(validationFailure ? 400 : 502).json({
      error: validationFailure
        ? 'Invalid research event'
        : 'Research event could not be saved',
    });
  }
});

app.get('/api/research/runs/:runId/control', requireResearchIngestAuth, async (req, res) => {
  let runId;
  try {
    runId = parseResearchRunId(req.params.runId);
  } catch {
    return res.status(400).json({error: 'Invalid research run identifier'});
  }
  try {
    const {data, error} = await req.researchClient
      .from('research_runs')
      .select('status')
      .eq('id', runId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({error: 'Research run not found'});
    res.set('Cache-Control', 'no-store');
    return res.json({status: data.status});
  } catch {
    return res.status(503).json({error: 'Research control state is unavailable'});
  }
});

app.post('/api/research/worker/claim', requireResearchIngestAuth, async (req, res) => {
  try {
    const input = parseResearchQueueClaimRequest(req.body);
    const result = await claimNextResearchRun(
      req.researchClient,
      input,
    );
    res.set('Cache-Control', 'no-store');
    return res.json(result);
  } catch (error) {
    const validationFailure = error?.name === 'ZodError';
    return res.status(validationFailure ? 400 : 503).json({
      error: validationFailure
        ? 'Invalid research worker claim'
        : 'Research queue is unavailable',
    });
  }
});


function researchActionError(res, error, fallback) {
  if (error?.name === 'ZodError') {
    return res.status(400).json({error: 'Invalid Research Agent action'});
  }
  if (error instanceof ResearchActionError) {
    return res.status(error.statusCode).json({error: error.message});
  }
  return res.status(503).json({error: fallback});
}

app.post('/api/research/runs/:runId/control', requireSiteFinderAuth, async (req, res) => {
  if (!req.workspace && !researchAdminClient) {
    return res.status(503).json({error: 'Research controls are not configured'});
  }
  if (!req.siteFinderAuth?.userId) {
    return res.status(403).json({error: 'A signed-in GSD user is required'});
  }
  try {
    const input = parseResearchControlRequest(req.params.runId, req.body);
    const result = req.workspace
      ? await workspaceResearchAction(req.workspace,'control',input)
      : await applyResearchRunControl(researchAdminClient,input,req.siteFinderAuth.userId);
    return res.json(result);
  } catch (error) {
    return researchActionError(
      res,
      error,
      'Research control state could not be updated',
    );
  }
});

app.post('/api/research/runs', requireSiteFinderAuth, async (req, res) => {
  if (!req.workspace && !researchAdminClient) {
    return res.status(503).json({error: 'Research requests are not configured'});
  }
  if (!req.siteFinderAuth?.userId) {
    return res.status(403).json({error: 'A signed-in GSD user is required'});
  }
  try {
    const input = parseResearchRunRequest(req.body);
    const result = req.workspace
      ? await workspaceResearchAction(req.workspace,'queue',input)
      : await applyResearchRunRequest(researchAdminClient,input,req.siteFinderAuth.userId);
    return res.status(201).json(result);
  } catch (error) {
    return researchActionError(
      res,
      error,
      'Research request could not be queued',
    );
  }
});

app.post('/api/research/candidates/:candidateId/review', requireSiteFinderAuth, async (req, res) => {
  if (!req.workspace && !researchAdminClient) {
    return res.status(503).json({error: 'Research reviews are not configured'});
  }
  if (!req.siteFinderAuth?.userId) {
    return res.status(403).json({error: 'A signed-in GSD user is required'});
  }
  try {
    const input = parseResearchReviewRequest(req.params.candidateId, req.body);
    const result = req.workspace
      ? await workspaceResearchAction(req.workspace,'review',input)
      : await applyResearchCandidateReview(researchAdminClient,input,req.siteFinderAuth.userId);
    return res.json(result);
  } catch (error) {
    return researchActionError(
      res,
      error,
      'Research candidate decision could not be saved',
    );
  }
});

function protectedResourceMetadata() {
  return {
    resource: `${siteFinderOrigin}/mcp`,
    authorization_servers: oauthIssuer ? [oauthIssuer] : [],
    bearer_methods_supported: ['header'],
    scopes_supported: ['email', 'profile'],
    resource_documentation: `${siteFinderOrigin}/`,
  };
}

app.get([
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
], (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(protectedResourceMetadata());
});

app.all('/mcp', validateMcpOrigin, requireSiteFinderAuth, async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed' },
      id: null,
    });
  }

  const client = createSiteFinderClient(`http://127.0.0.1:${PORT}`, req.siteFinderToken, req.workspace?.id, stagingRevision);
  const server = createSiteFinderMcpServer({ client, publicOrigin:siteFinderOrigin });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('MCP request failed:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
});

app.use('/api', requireSiteFinderAuth, (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.get('/health', (_req, res) => {
  if (useWorkspaces) return res.json({ok: true, mode:'workspace', markerCacheStatus:'disabled',
    workspaceUI:serveRegister?'ready':'disabled', stagingRevision});
  res.json({
    ok: Boolean(markerCache.data.length) || !markerCache.lastError,
    markerCacheStatus: markerStatus(),
    markerCacheAt: markerCache.at || null,
    markerCacheProjects: markerCache.data.length,
    markerCacheLastAttemptAt: markerCache.lastAttemptAt || null,
    markerCacheLastError: markerCache.lastError ? 'Refresh failed' : null,
    scheduleCacheAt: scheduleCache.at || null,
    scheduleCacheStatus: scheduleStatus(),
    scheduleCacheLastAttemptAt: scheduleCache.lastAttemptAt || null,
    scheduleCacheProjects: scheduleCache.data.size,
    scheduleCacheLastError: scheduleCache.lastError ? 'Refresh failed' : null,
  });
});
const root = path.dirname(fileURLToPath(import.meta.url));
// The legacy SPA reads directly from Supabase and has shared browser storage.
// Do not expose that bundle on the workspace API, even for deep links.
if (useWorkspaces) {
  if (serveRegister) {
    const bundle = path.join(root, 'mini-crm', 'dist');
    const index = path.join(bundle, 'index.html');
    const html = readFileSync(index, 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)];
    const entry = scripts[0]?.[1];
    if (stagingRevision && (scripts.length !== 1 || !/^\/workspace\/assets\/[\w.-]+\.js$/.test(entry)))
      throw Error('Expected one staging workspace entry script');
    const assets = [...html.matchAll(/(?:src|href)="\/workspace\/assets\/([\w.-]+\.(?:js|css))"/g)].map(match => match[1]);
    if (!assets.some(file => file.endsWith('.js')) || !assets.some(file => file.endsWith('.css')) ||
        !assets.every(file => statSync(path.join(bundle, 'assets', file)).size > 0)) {
      throw Error('Missing workspace assets. Run npm run build:workspace first.');
    }
    app.get('/', (_req, res) => res.set('Cache-Control','no-store').redirect('/workspace/'));
    const url=new URL(supabaseUrl);
    if (url.origin!==supabaseUrl || url.protocol!=='https:' || !url.hostname.endsWith('.supabase.co')
        || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(supabaseKey||'')) {
      throw new Error('Workspace UI requires a hosted Supabase origin and publishable key');
    }
    const workspace=express.Router();
    workspace.use((_req,res,next)=>{
      res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; connect-src 'self' "+url.origin+" wss://"+url.hostname+
          "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"});
      next();
    });
    workspace.get('/config',(_req,res)=>res.json({url:url.origin,key:supabaseKey,
      syntheticFile:Boolean(fileReader), stagingRevision, stagingCatchup,
      ...(stagingRevision && {stagingEntry:entry}),
      stagingProfiles,
      temporaryConnections:Boolean(pairingForGoogle || attioPairing)}));
    workspace.get(['/', '/index.html'], (_req, res) => res.sendFile('index.html', {root:bundle,cacheControl:false}));
    workspace.use('/assets', express.static(path.join(bundle,'assets'),{cacheControl:false,index:false}));
    app.use('/workspace',workspace);
  }
  app.use((_req,res) => res.set('Cache-Control','no-store').status(404).json({error:'Workspace API only'}));
}
app.use(express.static(path.join(root, 'dist')));
app.use((req, res, next) => req.method === 'GET' ? res.sendFile(path.join(root, 'dist', 'index.html')) : next());
if (!useWorkspaces) setInterval(() => Promise.all([markers(true), projectSchedules(true)])
  .catch(() => console.error('SiteFinder cache refresh failed')), CACHE_POLL_MS).unref();
const bindHost = useWorkspaces && process.env.SITEFINDER_LOOPBACK==='enabled' ? '127.0.0.1' : '0.0.0.0';
app.listen(PORT, bindHost, () => {
  console.log(`GSD SiteFinder listening on port ${PORT}`);
  if (!useWorkspaces) Promise.all([markers(), projectSchedules()])
    .catch(error => console.error('SiteFinder cache warm failed:', error.message));
});
