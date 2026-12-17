import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, Map as MapIcon, LocateFixed, MoreHorizontal, ArrowUp, ArrowDown, ArrowUpDown, Star, StickyNote, ExternalLink, X, RefreshCw, Building2, SlidersHorizontal, Phone, Bookmark, BarChart3, Users, FolderKanban, ChevronLeft, ChevronRight, CheckSquare, Circle, CheckCircle2, Trash2, Plus, Megaphone, Bot } from 'lucide-react';
import './styles.css';
import './mobile.css';
import AuthGate from './AuthGate';
import { CommunicationTimeline, OutreachPage } from './Outreach';
import { ResearchAgentPage } from './ResearchAgent';
import { deliverApprovedDraft } from './initialDelivery.js';
import { canSendInitial, projectAllowsInitial } from './outreachState';
import { apiFetch } from './api';
import { projectSession, loadProjectFeed, latestRequest } from './projectSession';
import { scheduleWarning } from './legacyFeed';
import { projectHistory, teamRecords, outreachRecords, communicationHistory } from './projectData';
import { importWarning, currentEnrichment, newestFirst, recentActivity, hasCurrentAttioLink, needsProjectClassification } from './projectStatus';
import { supabase } from './supabase';
import { projectIdFromSearch, projectSearchUrl } from './projectLinks';
import { matchesListedContact, requireNoPriorContact } from '../supabase/functions/_shared/initial-contact.js';
import { ccsWindowStart, importCoversSite } from '../supabase/functions/_shared/sync-safety.js';
import { ProjectTable, ProjectDrawer, fmtDate, value, timingLabel, programmeLabel } from './ProjectRecords';
import { ProjectInbox } from './ProjectInbox.jsx';
import { contactIndex, projectInbox, emptyInbox } from './projectInbox.js';

const ProjectMap = lazy(() => import('./ProjectMap'));
const API = '/api';
const PAGE_SIZE = 30;
const example=import.meta.env.DEV&&import.meta.env.VITE_REGISTER_EXAMPLE===true;
const STAGES = ['new','reviewing','contacted','quoting','won','lost'];
const fallback = [
  {Id:'site520666',Name:'Ladywell Park Gardens',MainContractor:'Higgins Partnerships',Client:'Louise Hunt',LaId:'London Borough of Lewisham',Latitude:51.4567,Longitude:-0.0132},
  {Id:'site518253',Name:'22 Hill Street',MainContractor:'Overbury plc',Client:'Berkeley Estate Asset Management',LaId:'Westminster City Council',Latitude:51.5088,Longitude:-0.1486},
  {Id:'site517241',Name:'Allen & Overy Shearman',MainContractor:'Overbury plc',Client:'Allen & Overy Shearman',LaId:'City of London',Latitude:51.5188,Longitude:-0.0843},
  {Id:'site116717',Name:'CitiBank',MainContractor:'Overbury plc',Client:'Citibank',LaId:'London Borough of Tower Hamlets',Latitude:51.5042,Longitude:-0.0177},
];

const unique = (items, key) => [...new Set(items.map(item => item[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const isoDateMonthsFromNow = months => {
  const date = new Date();
  date.setHours(0,0,0,0);
  date.setMonth(date.getMonth()+months);
  return date.toISOString().slice(0,10);
};
const matchesCompletionWindow = (dateValue, window) => {
  if(!window)return true;
  if(!dateValue)return window==='unknown';
  if(window==='unknown')return false;
  const date=String(dateValue).slice(0,10), today=isoDateMonthsFromNow(0);
  if(window==='next-3')return date>=today&&date<=isoDateMonthsFromNow(3);
  if(window==='3-9')return date>=isoDateMonthsFromNow(3)&&date<=isoDateMonthsFromNow(9);
  if(window==='9-18')return date>=isoDateMonthsFromNow(9)&&date<=isoDateMonthsFromNow(18);
  if(window==='past')return date<today;
  return true;
};
const navItems = [
  {id:'projects',label:'Projects',icon:FolderKanban},
  {id:'map',label:'Map',icon:MapIcon},
  {id:'saved',label:'Saved',icon:Bookmark},
  {id:'tasks',label:'Tasks',icon:CheckSquare},
  {id:'outreach',label:'Outreach',icon:Megaphone},
  {id:'research',label:'Research Agent',icon:Bot},
  {id:'insights',label:'Insights',icon:BarChart3},
  {id:'contractors',label:'Contractors',icon:Users},
];

const demoOutreachLeads = [
  {id:'demo-bowmer',project_id:'site520001',project_name:'Office & warehouse, Birmingham',recipient_email:'alex.morgan@example.invalid',recipient_name:'Alex Morgan',company_name:'Bowmer + Kirkland',status:'queued',email_subject:'Painting and spray support for your Birmingham project',email_body:'Hi Alex,\\n\\nI came across Bowmer + Kirkland’s new office and warehouse project in Birmingham and wanted to introduce GSD Decorating.\\n\\nWe support main contractors with high-quality painting, decorating and specialist spray finishes. We would welcome the opportunity to price the relevant packages for this project.\\n\\nWould it be useful if I sent over a short capability summary and examples of similar work?\\n\\nKind regards,\\nSam Ward\\nGSD Decorating',attio_record_id:'demo-attio-1',attio_synced_at:'2026-07-29T10:28:00Z',created_at:'2026-07-29T09:14:00Z',updated_at:'2026-07-29T10:29:00Z'},
  {id:'demo-overbury',project_id:'site517241',project_name:'HQ fit-out, London',recipient_email:'taylor.lee@example.invalid',recipient_name:'Taylor Lee',company_name:'Overbury plc',status:'queued',email_subject:'Decorating support for your London fit-out',email_body:'Hi Taylor,\\n\\nI noticed the new London fit-out and wanted to introduce GSD Decorating.\\n\\nWe support fit-out contractors with commercial decorating and spray finishes across London and the South East.\\n\\nWould you be the right person to speak with about the package?\\n\\nKind regards,\\nSam Ward\\nGSD Decorating',created_at:'2026-07-29T08:41:00Z',updated_at:'2026-07-29T09:41:00Z'},
  {id:'demo-parkeray',project_id:'site520220',project_name:'Retail scheme, Barking',recipient_email:'jordan.patel@example.invalid',recipient_name:'Jordan Patel',company_name:'Parkeray Ltd',status:'approved',email_subject:'Painting support for your Barking retail scheme',email_body:'Hi Jordan,\\n\\nI came across the Barking retail scheme and wanted to introduce GSD Decorating.\\n\\nWe would welcome the opportunity to price the painting and decorating packages.\\n\\nKind regards,\\nSam Ward\\nGSD Decorating',created_at:'2026-07-28T14:18:00Z',updated_at:'2026-07-29T09:18:00Z'},
  {id:'demo-mackley',project_id:'site520831',project_name:'Industrial extension, Leicester',recipient_email:'casey.green@example.invalid',recipient_name:'Casey Green',company_name:'J T Mackley & Co Ltd',status:'sent',email_subject:'Decorating support for your Leicester project',email_body:'Hi Casey,\\n\\nI wanted to introduce GSD Decorating in relation to your Leicester industrial extension.\\n\\nKind regards,\\nSam Ward\\nGSD Decorating',created_at:'2026-07-27T08:32:00Z',updated_at:'2026-07-29T08:32:00Z'},
  {id:'demo-bam',project_id:'site520900',project_name:'Education project, Kent',recipient_email:'commercial@example.invalid',recipient_name:'Commercial Team',company_name:'BAM Construction',status:'followup_due',email_subject:'Follow-up: Kent education project',email_body:'Hi,\\n\\nI wanted to follow up on my note about the Kent education project.\\n\\nKind regards,\\nSam Ward\\nGSD Decorating',created_at:'2026-07-20T08:32:00Z',updated_at:'2026-07-24T08:32:00Z'},
];

function SelectFilter({label,value,onChange,options,allLabel}) {
  return <label className="filter"><span>{label}</span><select value={value} onChange={e=>onChange(e.target.value)}><option value="">{allLabel}</option>{options.map(option=><option key={option} value={option}>{option}</option>)}</select></label>;
}

function App({session,cloudEnabled}){
  const [projects,setProjects]=useState([]), [query,setQuery]=useState(''), [selected,setSelected]=useState(null), [detail,setDetail]=useState(null);
  const [loading,setLoading]=useState(true), [error,setError]=useState(''), [activeView,setActiveView]=useState(()=>new URLSearchParams(window.location.search).get('view')||'projects'), [page,setPage]=useState(1);
  const [mapFitRequest,setMapFitRequest]=useState(0);
  const [mobileMoreOpen,setMobileMoreOpen]=useState(false);
  const cache=useMemo(()=>projectSession(cloudEnabled),[cloudEnabled]);
  const [saved,setSaved]=useState(()=>new Set(cache.restore('saved')));
  const [notes,setNotes]=useState(()=>cache.restore('notes'));
  const requests=useMemo(()=>({feed:latestRequest(),detail:latestRequest()}),[]);
  const [detailError,setDetailError]=useState('');
  const [history,setHistory]=useState({}), [syncStatus,setSyncStatus]=useState(null), [tracking,setTracking]=useState({});
  const [attioLinks,setAttioLinks]=useState({}), [storedEnrichment,setEnrichment]=useState({});
  const [feedStale,setFeedStale]=useState(false);
  const [scheduleIssue,setScheduleIssue]=useState('');
  const [teamState,setTeamState]=useState(cloudEnabled?'loading':'ready');
  const [contactState,setContactState]=useState(cloudEnabled?'loading':'ready');
  const outreachReady=contactState==='ready';
  const contactNotice=outreachReady?null:<div role="status" className="notice">{contactState==='loading'
    ? 'Checking communication history and do-not-contact records…'
    : 'Could not verify communication history or do-not-contact records. Outreach is paused. Reload to retry.'}</div>;
  const enrichment=useMemo(()=>currentEnrichment(projects,history,storedEnrichment),[projects,history,storedEnrichment]);
  const [tasks,setTasks]=useState([]);
  const [outreachLeads,setOutreachLeads]=useState(()=>cloudEnabled?[]:demoOutreachLeads), [communications,setCommunications]=useState([]), [suppressions,setSuppressions]=useState([]);
  const [outreachFocusProjectId,setOutreachFocusProjectId]=useState('');
  const [mailboxes,setMailboxes]=useState([]), [mailboxesLoading,setMailboxesLoading]=useState(cloudEnabled), [mailboxError,setMailboxError]=useState('');
  const [draftFilters,setDraftFilters]=useState({location:'',contractor:'',client:'',recency:'',completionWindow:'',opportunity:'',liveOnly:true}), [filters,setFilters]=useState({location:'',contractor:'',client:'',recency:'',completionWindow:'',opportunity:'',liveOnly:true});
  const draftFiltersRef=useRef(draftFilters);
  const [inbox,setInbox]=useState(emptyInbox);
  const reviewKey=cloudEnabled?'sitefinder:register:legacy:'+session.user.id:'sitefinder:register:preview';
  const [reviewedAt,setReviewedAt]=useState(()=>{
    try {
      const saved=Number(localStorage.getItem(reviewKey));
      return saved>0&&saved<=Date.now()?saved:0;
    } catch { return 0; }
  });
  const [loadedAt,setLoadedAt]=useState(0);
  // Expire an open list without reloading an editor or starting an import.
  const [windowStart, setWindowStart] = useState(() => ccsWindowStart());
  useEffect(() => {
    if (!cloudEnabled) return;
    const update = () => setWindowStart(ccsWindowStart());
    const timer = window.setTimeout(update, Math.max(0, windowStart + 86_400_000 - Date.now() + 50));
    document.addEventListener('visibilitychange',update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',update);
    };
  }, [cloudEnabled,windowStart]);
  const markReviewed=()=>{
    if(!window.confirm('Mark the full project list as reviewed on this device? This only sets the starting point for “Since last review”.'))return;
    if(cloudEnabled && (feedStale || scheduleIssue || importWarning(syncStatus,projects,history))) {
      setError('Refresh the project list before marking it reviewed.');
      return;
    }
    try {
      localStorage.setItem(reviewKey,String(loadedAt));
      setReviewedAt(loadedAt);
      setInbox({...emptyInbox,period:'review'});
    } catch { setError('Cannot save a review date on this device. Use Custom dates instead.'); }
  };
  const contacts=useMemo(()=>contactIndex({projects,history,tracking,leads:outreachLeads,
    communications,suppressions,ready:outreachReady&&teamState==='ready'}),
    [projects,history,tracking,outreachLeads,communications,suppressions,outreachReady,teamState]);

  const load=useCallback(async()=>{
    const signal=requests.feed.start();
    const started=Date.now();
    setLoading(true);
    setError('');
    try {
      const [feed,records]=await Promise.all([
        apiFetch('/api/projects',{cache:'no-store',signal}).then(loadProjectFeed),
        cloudEnabled?projectHistory(supabase):null,
      ]);
      if (signal.aborted) return;
      if(example&&!cloudEnabled){
        const sampleHistory=Object.fromEntries(feed.projects.map(p=>[p.Id,{
          first_seen_at:p.seen,discovered_after_baseline:true,
          site_start_date:p.SiteStartDate,site_end_date:p.SiteEndDate,
        }]));
        setHistory(sampleHistory);
        setProjects(newestFirst(feed.projects,sampleHistory));
        setOutreachLeads(feed.projects.filter(p=>p.status).map(p=>({
          id:p.Id,project_id:p.Id,project_name:p.Name,company_name:p.MainContractor,
          status:p.status,created_at:p.seen,updated_at:p.seen,
        })));
      } else setProjects(records?newestFirst(feed.projects,records.history):feed.projects);
      if (records) {
        const missing = feed.projects.filter(p => !records.history[p.Id]);
        setHistory(missing.length ? {...records.history,
          ...Object.fromEntries(missing.map(p => [p.Id,{checkSite:true}]))} : records.history);
        setSyncStatus(records.sync);
        setAttioLinks(records.links);
        setEnrichment(records.enrichment);
      }
      setFeedStale(feed.stale);
      setScheduleIssue(cloudEnabled && !feed.stale ? scheduleWarning(feed.scheduleComparison) : '');
      setLoadedAt(records ? Date.parse(records.sync?.completed_at) : started);
      setPage(1);
    } catch {
      if (signal.aborted) return;
      setFeedStale(false);
      setScheduleIssue('');
      if (cloudEnabled) {
        setSyncStatus(null);
        requests.detail.cancel();
        setSelected(null);
        setDetail(null);
        setProjects([]);
        setError('Projects unavailable. Check your access and retry.');
      } else {
        setProjects(fallback);
        setError('Feed unavailable. Showing local preview examples.');
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  },[cloudEnabled,requests]);
  useEffect(()=>{
    load();
    return ()=>{requests.feed.cancel();requests.detail.cancel()};
  },[load,requests]);
  const [historyRevision,refreshHistory]=useState(0);
  useEffect(()=>{
    if(!cloudEnabled) return;
    let active=true;
    teamRecords(supabase).then(records=>{
      if(!active)return;
      setSaved(records.saved);
      setNotes(records.notes);
      setTracking(records.tracking);
      setTasks(records.tasks);
      setTeamState('ready');
    }).catch(()=>{if(active)setTeamState('failed')});
    outreachRecords(supabase).then(records=>{
      if(!active)return;
      setOutreachLeads(records.leads);
      setCommunications(records.communications);
      setSuppressions(records.suppressions);
      setContactState('ready');
    }).catch(()=>{if(active)setContactState('failed')});
    return ()=>{active=false};
  },[cloudEnabled,historyRevision]);
  const refreshRegister=()=>{
    if(cloudEnabled){
      setTeamState('loading');
      setContactState('loading');
      refreshHistory(n=>n+1);
    }
    load();
  };
  useEffect(()=>setPage(1),[query,filters,activeView,inbox]);
  const loadMailboxes=useCallback(async()=>{
    if(!cloudEnabled){setMailboxesLoading(false);return}
    setMailboxesLoading(true);
    setMailboxError('');
    const {data,error:mailboxError}=await supabase.functions.invoke('gmail-mailboxes',{body:{action:'list'}});
    let mailboxMessage=data?.error||mailboxError?.message;
    if(mailboxError?.context){const responseBody=await mailboxError.context.clone().json().catch(()=>null);mailboxMessage=responseBody?.error||mailboxMessage}
    if(mailboxError||data?.error)setMailboxError(`Could not load sending mailboxes: ${mailboxMessage}`);
    else setMailboxes(data?.mailboxes||[]);
    setMailboxesLoading(false);
  },[cloudEnabled]);
  useEffect(()=>{if(activeView==='outreach'&&outreachReady)loadMailboxes()},[activeView,loadMailboxes,outreachReady]);
  const connectMailbox=async()=>{
    if(example){setMailboxError('Mailboxes are disabled in the fictional preview.');return}
    if(!cloudEnabled){window.location.assign('https://gsd-sitefinder.onrender.com/?view=outreach');return}
    setMailboxError('');
    const {data,error:mailboxError}=await supabase.functions.invoke('gmail-mailboxes',{body:{action:'begin'}});
    let mailboxMessage=data?.error||mailboxError?.message;
    if(mailboxError?.context){const responseBody=await mailboxError.context.clone().json().catch(()=>null);mailboxMessage=responseBody?.error||mailboxMessage}
    if(mailboxError||data?.error||!data?.auth_url){setMailboxError(`Could not start Gmail connection: ${mailboxMessage||'No connection URL returned'}`);return}
    window.location.assign(data.auth_url);
  };

  const options=useMemo(()=>({locations:unique(projects,'LaId'),contractors:unique(projects,'MainContractor'),clients:unique(projects,'Client')}),[projects]);
  const filtered=useMemo(()=>projects.filter(p=>{
    const intelligence=enrichment[p.Id]||{}, meta=history[p.Id]||{};
    const search=[
      p.Name,p.MainContractor,p.Client,p.LaId,p.Id,meta.address,
      meta.site_manager_name,intelligence.sector,intelligence.work_type,
      timingLabel(intelligence.gsd_timing),programmeLabel(intelligence.programme_stage),
    ].join(' ').toLowerCase();
    return (!query.trim()||search.includes(query.trim().toLowerCase()))
      && (!filters.location||p.LaId===filters.location)
      && (!filters.contractor||p.MainContractor===filters.contractor)
      && (!filters.client||p.Client===filters.client)
      && (!filters.recency||recentActivity(meta)===filters.recency)
      && matchesCompletionWindow(meta?.site_end_date||p.SiteEndDate,filters.completionWindow)
      && (!filters.opportunity
        || (filters.opportunity==='decorating'&&intelligence.gsd_timing==='decorating_3_9m')
        || (filters.opportunity==='fit-out'&&intelligence.fit_out_state==='yes')
        || (filters.opportunity==='new-build-housing'&&intelligence.new_build_housing_state==='yes')
        || (filters.opportunity==='contact'&&Boolean(meta?.marker_email||meta?.site_manager_phone))
        || (filters.opportunity==='attio'&&hasCurrentAttioLink(attioLinks[p.Id]))
        || (filters.opportunity==='needs-classification'&&needsProjectClassification(intelligence)))
      && (!filters.liveOnly||p.TypeOfSite==='CCS'||!p.TypeOfSite);
  }),[projects,query,filters,history,enrichment,attioLinks]);
  const {rows:visibleProjects,counts}=useMemo(()=>projectInbox(
    activeView==='saved'?filtered.filter(p=>saved.has(p.Id)):filtered,history,contacts,{...inbox,reviewedAt}
  ),[activeView,filtered,saved,history,contacts,inbox,reviewedAt]);
  const totalPages=Math.max(1,Math.ceil(visibleProjects.length/PAGE_SIZE));
  useEffect(()=>setPage(p=>Math.min(p,totalPages)),[totalPages]);
  const shown=visibleProjects.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE);
  const contractorStats=useMemo(()=>Object.values(projects.reduce((acc,p)=>{const name=value(p.MainContractor,'Unknown contractor');if(!acc[name])acc[name]={name,count:0,locations:new Set(),saved:0};acc[name].count++;if(p.LaId)acc[name].locations.add(p.LaId);if(saved.has(p.Id))acc[name].saved++;return acc},{})).sort((a,b)=>b.count-a.count),[projects,saved]);
  const importIssue=cloudEnabled&&!loading&&projects.length>0?
    [importWarning(syncStatus,projects,history),scheduleIssue].filter(Boolean).join(' '):'';

  const open=useCallback(async (p,{updateUrl=true}={})=>{
    const signal=requests.detail.start();
    setSelected(p);
    setDetail(null);
    setDetailError('');
    if(updateUrl)window.history.replaceState({},'',projectSearchUrl(window.location,p.Id));
    try {
      const response=await apiFetch(`${API}/projects/${p.Id}`,{cache:'no-store',signal});
      if(!response.ok) throw new Error();
      const record=await response.json();
      if (!signal.aborted) setDetail(record);
    } catch {
      if (!signal.aborted) setDetailError('Project details unavailable. Close and reopen to retry.');
    }
  },[requests]);
  const closeProject=useCallback(()=>{requests.detail.cancel();setSelected(null);setDetail(null);window.history.replaceState({},'',projectSearchUrl(window.location,null))},[requests]);
  const goToView=id=>{
    requests.detail.cancel();
    setActiveView(id);
    if(id!=='outreach')setOutreachFocusProjectId('');
    setSelected(null);
    setDetail(null);
    setMobileMoreOpen(false);
    const url=new URL(window.location.href);
    url.searchParams.delete('project');
    if(id==='projects')url.searchParams.delete('view');
    else url.searchParams.set('view',id);
    window.history.replaceState({},'',`${url.pathname}${url.search}${url.hash}`);
  };
  useEffect(()=>{
    const linkedId=projectIdFromSearch(window.location.search);
    if(!linkedId||!projects.length||selected?.Id===linkedId)return;
    const linkedProject=projects.find(project=>project.Id===linkedId);
    if(linkedProject){setActiveView('projects');open(linkedProject,{updateUrl:false})}
    else setError(`Project ${linkedId.replace('site','')} is not in the current SiteFinder feed.`);
  },[projects,selected?.Id,open]);
  const toggleSave=async p=>{const wasSaved=saved.has(p.Id),next=new Set(saved);wasSaved?next.delete(p.Id):next.add(p.Id);setSaved(next);cache.save('saved',[...next]);if(cloudEnabled){const result=wasSaved?await supabase.from('saved_projects').delete().eq('project_id',p.Id):await supabase.from('saved_projects').upsert({project_id:p.Id,project_name:p.Name,saved_by:session.user.id});if(result.error){setSaved(saved);setError(`Could not update saved projects: ${result.error.message}`)}}};
  const addNote=async p=>{const note=window.prompt('Shared project note',notes[p.Id]||'');if(note===null)return;const next={...notes};note.trim()?next[p.Id]=note.trim():delete next[p.Id];setNotes(next);cache.save('notes',next);if(cloudEnabled){const result=note.trim()?await supabase.from('project_notes').upsert({project_id:p.Id,project_name:p.Name,note:note.trim(),updated_by:session.user.id,updated_at:new Date().toISOString()}):await supabase.from('project_notes').delete().eq('project_id',p.Id);if(result.error){setNotes(notes);setError(`Could not update note: ${result.error.message}`)}}};
  const updateTracking=async(p,changes)=>{const next={...(tracking[p.Id]||{}),project_id:p.Id,...changes,updated_at:new Date().toISOString()};setTracking(x=>({...x,[p.Id]:next}));if(cloudEnabled){const {error:trackingError}=await supabase.from('lead_tracking').upsert({...next,updated_by:session.user.id});if(trackingError){setError(`Could not update lead: ${trackingError.message}`);return false}}return true};
  const createTask=async(p,input)=>{const optimistic={id:crypto.randomUUID(),project_id:p.Id,project_name:p.Name,title:input.title.trim(),assigned_email:input.assigned_email.trim()||null,due_date:input.due_date||null,completed:false,created_at:new Date().toISOString()};if(!optimistic.title)return false;setTasks(current=>[optimistic,...current]);if(cloudEnabled){const {data,error:taskError}=await supabase.from('project_tasks').insert({...optimistic,created_by:session.user.id,updated_by:session.user.id}).select().single();if(taskError){setTasks(current=>current.filter(task=>task.id!==optimistic.id));setError(`Could not create task: ${taskError.message}`);return false}setTasks(current=>current.map(task=>task.id===optimistic.id?data:task))}return true};
  const toggleTask=async task=>{const changes={completed:!task.completed,completed_at:task.completed?null:new Date().toISOString(),updated_at:new Date().toISOString()};setTasks(current=>current.map(item=>item.id===task.id?{...item,...changes}:item));if(cloudEnabled){const {error:taskError}=await supabase.from('project_tasks').update({...changes,updated_by:session.user.id}).eq('id',task.id);if(taskError){setTasks(current=>current.map(item=>item.id===task.id?task:item));setError(`Could not update task: ${taskError.message}`)}}};
  const deleteTask=async task=>{setTasks(current=>current.filter(item=>item.id!==task.id));if(cloudEnabled){const {error:taskError}=await supabase.from('project_tasks').delete().eq('id',task.id);if(taskError){setTasks(current=>[task,...current]);setError(`Could not delete task: ${taskError.message}`)}}};
  const siteReady = id => !cloudEnabled || (!loading && !feedStale &&
    history[id]?.checkSite === false && importCoversSite(syncStatus,history[id]));
  const queueOutreach=async(p,record={})=>{
    if(!outreachReady)return false;
    const existing=outreachLeads.find(lead=>lead.project_id===p.Id);
    setOutreachFocusProjectId(p.Id);
    if(existing){goToView('outreach');return true}
    if(!projectAllowsInitial(contacts.get(p.Id))){
      setError('Review the existing activity or hold before adding outreach.');
      return false;
    }
    if(!siteReady(p.Id)){
      setError('Check the imported site details before adding to outreach.');
      return false;
    }
    const contactName=[record.SiteManagerFirstName,record.SiteManagerLastName].filter(Boolean).join(' ')||null;
    const company=value(record.MainContractor||p.MainContractor,'your team');
    const row={id:crypto.randomUUID(),project_id:p.Id,project_name:p.Name,recipient_email:record.MarkerEmail||null,recipient_name:contactName,company_name:company,status:'queued',email_subject:`Painting and decorating support for ${p.Name}`,email_body:`Hi${contactName?` ${contactName.split(' ')[0]}`:''},\n\nI’m getting in touch from GSD Painting & Decorating regarding ${p.Name}.\n\nWe support main contractors with commercial painting and decorating packages across London and the Home Counties. If this package is still available, we would welcome the opportunity to introduce GSD and understand your requirements.\n\nWould you be the right person to speak with?\n\nKind regards,\nSam\nGSD Painting & Decorating`,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
    setOutreachLeads(current=>[row,...current]);
    if(cloudEnabled){const {data,error:outreachError}=await supabase.from('outreach_leads').insert({...row,created_by:session.user.id,updated_by:session.user.id}).select().single();if(outreachError){setOutreachLeads(current=>current.filter(lead=>lead.id!==row.id));setError(`Could not add outreach lead: ${outreachError.message}`);return false}setOutreachLeads(current=>current.map(lead=>lead.id===row.id?data:lead))}
    goToView('outreach');return true
  };
  const updateOutreach=async(lead,changes)=>{
    const now=new Date().toISOString(), updates={...changes,updated_at:now};
    if(changes.status==='approved'&&cloudEnabled)updates.approved_by=session.user.id;
    if(cloudEnabled){
      let write=supabase.from('outreach_leads').update({...updates,updated_by:session.user.id})
        .eq('id',lead.id).eq('status',lead.status);
      if(lead.updated_at)write=write.eq('updated_at',lead.updated_at);
      if(['approved','queued'].includes(changes.status))write=requireNoPriorContact(write.eq('follow_up_step',0).is('attio_sync_error',null));
      const {data,error:outreachError}=await write.select().single();
      if(outreachError||!data){
        setError('Outreach could not be updated. Reload to check the latest record.');
        return false;
      }
      setOutreachLeads(current=>current.map(item=>item.id===lead.id?data:item));
      return data;
    }
    setOutreachLeads(current=>current.map(item=>item.id===lead.id?{...item,...updates}:item));
    return true
  };
  const currentContact=lead=>{
    if(!cloudEnabled)return true;
    const site=history[lead.project_id];
    const summary=contacts.get(lead.project_id);
    if(!summary || summary.group==='review')return false;
    if(canSendInitial(lead) && !projectAllowsInitial(summary,true))return false;
    return siteReady(lead.project_id) && site.site_closed===false &&
      site.outreach_disposition==='open' && matchesListedContact(lead,site);
  };
  const approveAndSendOutreach=async(lead,changes)=>{
    if(!outreachReady||!canSendInitial(lead))return {ok:false,sent:false,approved:false,error:'This outreach status is not eligible for an initial email.'};
    if(!currentContact(lead))
      return {ok:false,sent:false,approved:false,error:'Check the project history, contact and contractor before approval.'};
    const approved=await updateOutreach(lead,changes);
    if(!approved)return {ok:false,sent:false,approved:false,error:'The draft could not be approved.'};
    if(!cloudEnabled)return {ok:true,sent:false,approved:true};
    const reviewed={...lead,...changes,approved_by:session.user.id};
    const outcome=await deliverApprovedDraft(
      (name,options)=>supabase.functions.invoke(name,options),reviewed,approved,
    );
    if(!outcome.sent || outcome.reconciliationRequired){
      setOutreachLeads(current=>current.map(item=>item.id===lead.id&&item.status==='approved'
        ? {...item,...outcome.link,...(outcome.reconciliationRequired?{status:'reconciliation_required'}:{}),
          ...(outcome.sent?{gmail_message_id:outcome.receipt.gmail_message_id,gmail_thread_id:outcome.receipt.gmail_thread_id}:{})}
        : item));
      return {ok:false,sent:outcome.sent===true,approved:true,error:outcome.error,
        crmReviewRequired:outcome.link?.attio_sync_error != null,reconciliationRequired:outcome.reconciliationRequired};
    }
    const data=outcome.receipt;
    setOutreachLeads(current=>current.map(item=>item.id===lead.id&&item.status==='approved'?{...item,...outcome.link,status:'sent',sent_at:data.sent_at,gmail_message_id:data.gmail_message_id,gmail_thread_id:data.gmail_thread_id,next_follow_up_at:data.next_follow_up_at,follow_up_step:data.follow_up_step,updated_at:data.revision}:item));
    try {
      const historyRows=await communicationHistory(supabase,lead.project_id);
      setCommunications(current=>[...current.filter(item=>item.project_id!==lead.project_id),...historyRows]);
    } catch {
      setContactState('failed');
    }
    return {ok:true,sent:true,approved:true};
  };
  const logCommunication=async(p,channel)=>{
    const label=channel==='phone'?'Call notes':'Communication note', body=window.prompt(label,'');
    if(body===null||!body.trim())return false;
    const lead=outreachLeads.find(item=>item.project_id===p.Id);
    const row={id:crypto.randomUUID(),project_id:p.Id,outreach_lead_id:lead?.id||null,direction:'internal',channel,status:'logged',subject:channel==='phone'?'Call logged':'Note added',body:body.trim(),occurred_at:new Date().toISOString(),created_at:new Date().toISOString()};
    setCommunications(current=>[row,...current]);
    if(cloudEnabled){const {data,error:communicationError}=await supabase.from('outreach_communications').insert({...row,created_by:session.user.id}).select().single();if(communicationError){setCommunications(current=>current.filter(item=>item.id!==row.id));setError(`Could not record communication: ${communicationError.message}`);return false}setCommunications(current=>current.map(item=>item.id===row.id?data:item))}
    return true
  };
  const updateDraftFilter=(key,nextValue)=>setDraftFilters(current=>{const next={...current,[key]:nextValue};draftFiltersRef.current=next;return next});
  const applyFilters=()=>{
    setFilters({...draftFiltersRef.current});
    document.querySelector('aside')?.classList.remove('open');
  };
  const clearFilters=()=>{const empty={location:'',contractor:'',client:'',recency:'',completionWindow:'',opportunity:'',liveOnly:true};draftFiltersRef.current=empty;setDraftFilters(empty);setFilters(empty);setQuery('');setInbox(emptyInbox)};
  if(teamState!=='ready')return <div role="status" className="notice">{teamState==='loading'
    ? 'Loading saved projects, notes and tasks…'
    : <>Team records unavailable. <button onClick={()=>window.location.reload()}>Reload</button><button onClick={()=>supabase.auth.signOut()}>Sign out</button></>}</div>;
  const feedNotice=(feedStale||importIssue)&&
    <div className="notice sync-warning" role="alert">
      {feedStale&&'The project feed or schedule could not refresh. Some data may be out of date. '}
      {importIssue}
      <button onClick={refreshRegister}>Retry</button>
    </div>;
  return <div className="app">
    <header><div className="brand"><Building2/><b>GSD</b> SiteFinder</div><nav aria-label="Primary navigation">{navItems.map(({id,label,icon:Icon})=><button key={id} aria-current={activeView===id?'page':undefined} className={`${activeView===id?'active':''} ${['outreach','insights','contractors'].includes(id)?'secondary-nav':''}`} onClick={()=>goToView(id)}><Icon size={16}/>{label}{id==='saved'&&saved.size>0&&<span>{saved.size}</span>}</button>)}<button className={`more-nav ${mobileMoreOpen||['outreach','insights','contractors'].includes(activeView)?'active':''}`} aria-expanded={mobileMoreOpen} aria-controls="mobile-more-menu" aria-current={['outreach','insights','contractors'].includes(activeView)?'page':undefined} onClick={()=>setMobileMoreOpen(value=>!value)}><MoreHorizontal size={18}/>More</button></nav><button className="user" onClick={()=>cloudEnabled&&supabase.auth.signOut()} title={cloudEnabled?'Sign out':'Local preview'}>{session?.user?.email?.slice(0,2).toUpperCase()||'GC'}</button>{mobileMoreOpen&&<div className="mobile-more-menu" id="mobile-more-menu">{navItems.filter(item=>['outreach','insights','contractors'].includes(item.id)).map(({id,label,icon:Icon})=><button key={id} aria-current={activeView===id?'page':undefined} onClick={()=>goToView(id)}><Icon size={17}/>{label}</button>)}</div>}</header>
    {(activeView==='projects'||activeView==='saved'||activeView==='map')&&<aside><div className="aside-title"><b>Filters</b><button onClick={clearFilters}>Clear all</button></div>
      <SelectFilter label="Location" value={draftFilters.location} onChange={location=>updateDraftFilter('location',location)} options={options.locations} allLabel="All locations"/>
      <label className="filter"><span>Project activity</span><select value={draftFilters.recency} onChange={e=>updateDraftFilter('recency',e.target.value)}>
        <option value="">All project activity</option><option value="new">New in the last 7 days</option><option value="updated">Updated in the last 7 days</option>
      </select></label>
      <label className="filter"><span>Completion window</span><select value={draftFilters.completionWindow} onChange={e=>updateDraftFilter('completionWindow',e.target.value)}><option value="">Any completion date</option><option value="next-3">Completing in 0–3 months</option><option value="3-9">Decorating window: 3–9 months</option><option value="9-18">Completing in 9–18 months</option><option value="past">Past completion date</option><option value="unknown">Completion date unknown</option></select></label>
      <label className="filter"><span>Sales opportunity</span><select value={draftFilters.opportunity} onChange={e=>updateDraftFilter('opportunity',e.target.value)}><option value="">All opportunities</option><option value="decorating">Decorating window</option><option value="fit-out">Confirmed fit-out</option><option value="new-build-housing">Confirmed new-build housing</option><option value="contact">Contact available</option><option value="attio">Current Attio link</option><option value="needs-classification">Needs classification</option></select></label>
      <label className="switch-row"><span>Live Sites Only</span><input type="checkbox" checked={draftFilters.liveOnly} onChange={e=>updateDraftFilter('liveOnly',e.target.checked)}/><i/></label>
      <SelectFilter label="Contractor" value={draftFilters.contractor} onChange={contractor=>updateDraftFilter('contractor',contractor)} options={options.contractors} allLabel="All contractors"/>
      <SelectFilter label="Client" value={draftFilters.client} onChange={client=>updateDraftFilter('client',client)} options={options.clients} allLabel="All clients"/>
      <button className="apply" onClick={applyFilters}><SlidersHorizontal size={16}/> Apply filters</button>
    </aside>}
    <main className={`${(activeView==='insights'||activeView==='contractors'||activeView==='tasks'||activeView==='outreach'||activeView==='research')?'wide':''} ${activeView==='map'?'map-main':''}`}>
      {(activeView==='projects'||activeView==='saved')&&<><section className="toolbar"><div><strong>{visibleProjects.length.toLocaleString()} {activeView==='saved'?'saved':'active'} projects</strong><button className="icon" onClick={refreshRegister} aria-label="Refresh projects"><RefreshCw size={16}/></button></div><label className="search"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects, contractors, clients, locations…" aria-label="Search projects"/></label><button className="filter-mobile" onClick={()=>document.querySelector('aside')?.classList.toggle('open')}><SlidersHorizontal size={17}/> Filters</button></section>
        {error&&<div className="notice" role="alert">{error}<button onClick={()=>setError('')}><X size={15}/></button></div>}
        {feedNotice}
        {example&&<div className="notice">Local preview · fictional projects and contact history</div>}
        <ProjectInbox filters={inbox} counts={counts} onChange={setInbox} reviewedAt={reviewedAt}
          onReview={markReviewed} canReview={activeView==='projects'&&!loading&&!feedStale&&!importIssue&&
            (example||Boolean(syncStatus))&&outreachReady&&projects.length>0&&filtered.length===projects.length}/>
        {contactNotice}
        <ProjectTable loading={loading} projects={shown} selected={selected} saved={saved} notes={notes} history={history} tracking={tracking} enrichment={enrichment} attioLinks={attioLinks} contacts={contacts} open={open} toggleSave={toggleSave} addNote={addNote}/>
        <footer><div><span>Showing {shown.length?((page-1)*PAGE_SIZE)+1:0}–{Math.min(page*PAGE_SIZE,visibleProjects.length)} of {visibleProjects.length.toLocaleString()}</span>{syncStatus?.status==='completed'&&<small className="sync-status">CCS import {new Date(syncStatus.completed_at).toLocaleString('en-GB')} · {syncStatus.new_projects} new · {syncStatus.changed_projects} updated{syncStatus.detail_projects?` · ${syncStatus.detail_projects} details checked`:''}{syncStatus.detail_errors?` · ${syncStatus.detail_errors} detail errors`:''}</small>}</div><div className="pagination"><button disabled={page===1} onClick={()=>setPage(x=>x-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><b>Page {page} of {totalPages}</b><button disabled={page===totalPages} onClick={()=>setPage(x=>x+1)} aria-label="Next page"><ChevronRight size={16}/></button></div></footer>
      </>}
      {activeView==='map'&&<><section className="map-toolbar"><div className="map-toolbar-count"><strong>{filtered.length.toLocaleString()} projects on map</strong><button className="icon" onClick={refreshRegister} aria-label="Refresh projects"><RefreshCw size={16}/></button></div><label className="search"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects, contractors, clients, locations…" aria-label="Search map projects"/></label><button className="filter-mobile" onClick={()=>document.querySelector('aside')?.classList.toggle('open')}><SlidersHorizontal size={17}/> Filters</button><button className="fit-results" onClick={()=>setMapFitRequest(value=>value+1)}><LocateFixed size={17}/><span>Fit results</span></button></section>
        {error&&<div className="notice" role="alert">{error}<button onClick={()=>setError('')}><X size={15}/></button></div>}
        {feedNotice}
        <Suspense fallback={<div className="map-loading">Loading project map…</div>}><ProjectMap projects={filtered} selected={selected} saved={saved} history={history} onSelect={open} fitRequest={mapFitRequest}/></Suspense>
      </>}
      {activeView==='insights'&&<Insights projects={projects} saved={saved} contractorStats={contractorStats}/>}
      {activeView==='tasks'&&<TaskDashboard tasks={tasks} projects={projects} openProject={open} toggleTask={toggleTask} deleteTask={deleteTask}/>}
      {activeView==='outreach'&&contactNotice}
      {activeView==='outreach'&&feedNotice}
      {activeView==='outreach'&&outreachReady&&<OutreachPage currentContact={currentContact} leads={outreachLeads} communications={communications} suppressions={suppressions} mailboxes={mailboxes} mailboxesLoading={mailboxesLoading} mailboxError={mailboxError} connectMailbox={connectMailbox} updateLead={updateOutreach} approveAndSend={approveAndSendOutreach} focusProjectId={outreachFocusProjectId}/>}
      {activeView==='research'&&<ResearchAgentPage cloudEnabled={cloudEnabled} session={session} projects={projects}/>}
      {activeView==='contractors'&&<Contractors stats={contractorStats} onSelect={name=>{updateDraftFilter('contractor',name);setFilters(x=>({...x,contractor:name}));goToView('projects')}}/>}
    </main>
    {selected&&<LeadDrawer siteReady={siteReady(selected.Id)} contactSummary={contacts.get(selected.Id)} contactNotice={contactNotice} detailError={detailError} className={activeView==='map'?'map-drawer':''} selected={selected} detail={detail} close={closeProject} saved={saved.has(selected.Id)} toggleSave={()=>toggleSave(selected)} note={notes[selected.Id]} addNote={()=>addNote(selected)} meta={history[selected.Id]} attioLink={attioLinks[selected.Id]} enrichment={enrichment[selected.Id]} tracking={tracking[selected.Id]} updateTracking={changes=>updateTracking(selected,changes)} tasks={tasks.filter(task=>task.project_id===selected.Id)} createTask={input=>createTask(selected,input)} toggleTask={toggleTask} deleteTask={deleteTask} outreachLead={outreachLeads.find(lead=>lead.project_id===selected.Id)} queueOutreach={()=>queueOutreach(selected,detail||{})} communications={communications.filter(item=>item.project_id===selected.Id)} logCommunication={channel=>logCommunication(selected,channel)}/>}
  </div>
}

function Insights({projects,saved,contractorStats}){
  const locations=useMemo(()=>Object.entries(projects.reduce((acc,p)=>{const k=value(p.LaId,'Unknown');acc[k]=(acc[k]||0)+1;return acc},{})).sort((a,b)=>b[1]-a[1]).slice(0,8),[projects]);
  const max=Math.max(...locations.map(x=>x[1]),1);
  return <section className="dashboard"><div className="page-heading"><div><span>Portfolio overview</span><h1>Project insights</h1><p>Live summary of the CCS projects in your target region.</p></div></div><div className="stats"><article><span>Active projects</span><strong>{projects.length}</strong></article><article><span>Saved leads</span><strong>{saved.size}</strong></article><article><span>Contractors</span><strong>{contractorStats.length}</strong></article><article><span>Locations</span><strong>{locations.length}</strong></article></div><div className="insight-grid"><article className="panel"><h2>Top project locations</h2>{locations.map(([name,count])=><div className="bar-row" key={name}><div><span>{name}</span><b>{count}</b></div><i><em style={{width:`${count/max*100}%`}}/></i></div>)}</article><article className="panel"><h2>Leading contractors</h2>{contractorStats.slice(0,8).map((item,index)=><div className="rank" key={item.name}><span>{index+1}</span><div><b>{item.name}</b><small>{item.locations.size} locations</small></div><strong>{item.count}</strong></div>)}</article></div></section>;
}

function ContractorSortHeader({label,sortKey,sort,onSort,className=''}) {
  const active=sort.key===sortKey, direction=active?sort.direction:null;
  const Icon=!active?ArrowUpDown:direction==='asc'?ArrowUp:ArrowDown;
  return <th className={className} aria-sort={!active?'none':direction==='asc'?'ascending':'descending'}><button type="button" onClick={()=>onSort(sortKey)} aria-label={`Sort contractors by ${label} ${active&&direction==='asc'?'descending':'ascending'}`}>{label}<Icon size={14}/></button></th>;
}

function Contractors({stats,onSelect}){
  const [sort,setSort]=useState({key:'projects',direction:'desc'});
  const rows=useMemo(()=>stats.map(item=>{
    const locationNames=[...item.locations].sort((a,b)=>a.localeCompare(b));
    return {...item,locationNames,primaryLocation:locationNames[0]||'Location not published'};
  }).sort((a,b)=>{
    let result=0;
    if(sort.key==='contractor')result=a.name.localeCompare(b.name);
    if(sort.key==='location')result=a.primaryLocation.localeCompare(b.primaryLocation);
    if(sort.key==='projects')result=a.count-b.count;
    return (sort.direction==='asc'?result:-result)||a.name.localeCompare(b.name);
  }),[sort,stats]);
  const changeSort=key=>setSort(current=>current.key===key
    ? {...current,direction:current.direction==='asc'?'desc':'asc'}
    : {key,direction:key==='projects'?'desc':'asc'});
  return <section className="dashboard contractors-page"><div className="page-heading"><div><span>Directory</span><h1>Contractors</h1><p>Companies delivering active CCS projects in London and the Home Counties.</p></div></div><div className="contractor-table-shell"><table className="contractor-table"><thead><tr><ContractorSortHeader label="Contractor A–Z" sortKey="contractor" sort={sort} onSort={changeSort}/><ContractorSortHeader label="Location" sortKey="location" sort={sort} onSort={changeSort}/><ContractorSortHeader label="Active projects" sortKey="projects" sort={sort} onSort={changeSort} className="number-column"/><th aria-label="Open contractor projects"/></tr></thead><tbody>{rows.map(item=><tr key={item.name}><td><div className="contractor-name"><span className="contractor-icon"><Building2 size={19}/></span><button type="button" onClick={()=>onSelect(item.name)}>{item.name}</button></div></td><td><span>{item.primaryLocation}</span><small>{item.locations.size} location{item.locations.size===1?'':'s'}{item.locationNames.length>1?` · +${item.locationNames.length-1} more`:''}</small></td><td className="number-column"><strong>{item.count}</strong></td><td><button className="contractor-open" type="button" onClick={()=>onSelect(item.name)} aria-label={`View projects for ${item.name}`}><ChevronRight size={18}/></button></td></tr>)}</tbody></table></div></section>
}

function TaskDashboard({tasks,projects,openProject,toggleTask,deleteTask}){
  const openTasks=tasks.filter(task=>!task.completed), completed=tasks.filter(task=>task.completed), overdue=openTasks.filter(task=>task.due_date&&new Date(`${task.due_date}T23:59:59`)<new Date());
  const projectMap=useMemo(()=>new Map(projects.map(project=>[project.Id,project])),[projects]);
  return <section className="dashboard tasks-page"><div className="page-heading"><div><span>Team actions</span><h1>Task list</h1><p>Shared follow-ups across every active lead and project.</p></div></div><div className="stats task-stats"><article><span>Open tasks</span><strong>{openTasks.length}</strong></article><article><span>Overdue</span><strong>{overdue.length}</strong></article><article><span>Completed</span><strong>{completed.length}</strong></article></div><div className="task-board"><article className="panel"><h2>To do</h2>{openTasks.length===0?<p className="task-empty">No open tasks.</p>:openTasks.map(task=><TaskRow key={task.id} task={task} project={projectMap.get(task.project_id)} openProject={openProject} toggleTask={toggleTask} deleteTask={deleteTask}/>)}</article><article className="panel completed-panel"><h2>Completed</h2>{completed.length===0?<p className="task-empty">Completed tasks will appear here.</p>:completed.slice(0,25).map(task=><TaskRow key={task.id} task={task} project={projectMap.get(task.project_id)} openProject={openProject} toggleTask={toggleTask} deleteTask={deleteTask}/>)}</article></div></section>;
}

function TaskRow({task,project,openProject,toggleTask,deleteTask}){
  const overdue=!task.completed&&task.due_date&&new Date(`${task.due_date}T23:59:59`)<new Date();
  return <div className={`task-row ${task.completed?'done':''}`}><button className="task-check" onClick={()=>toggleTask(task)} aria-label={`${task.completed?'Reopen':'Complete'} ${task.title}`}>{task.completed?<CheckCircle2/>:<Circle/>}</button><div><b>{task.title}</b><button className="task-project" onClick={()=>project&&openProject(project)}>{task.project_name}</button><small>{task.assigned_email||'Unassigned'}{task.due_date&&<> · <span className={overdue?'overdue':''}>{overdue?'Overdue · ':''}{fmtDate(task.due_date)}</span></>}</small></div><button className="task-delete" onClick={()=>deleteTask(task)} aria-label={`Delete ${task.title}`}><Trash2 size={15}/></button></div>;
}

function ProjectTaskList({tasks,createTask,toggleTask,deleteTask}){
  const [adding,setAdding]=useState(false), [title,setTitle]=useState(''), [assigned,setAssigned]=useState(''), [due,setDue]=useState('');
  const submit=async event=>{event.preventDefault();if(await createTask({title,assigned_email:assigned,due_date:due})){setTitle('');setAssigned('');setDue('');setAdding(false)}};
  return <section className="project-tasks"><div className="section-title"><h3>Tasks ({tasks.filter(task=>!task.completed).length} open)</h3><button onClick={()=>setAdding(value=>!value)}><Plus size={14}/> Add task</button></div>{adding&&<form className="task-form" onSubmit={submit}><label>Task<input required maxLength="240" value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Call the project manager"/></label><label>Assign to<input type="email" value={assigned} onChange={e=>setAssigned(e.target.value)} placeholder="name@gsdecorating.com"/></label><label>Due date<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label><div><button type="button" onClick={()=>setAdding(false)}>Cancel</button><button type="submit">Create task</button></div></form>}{tasks.length===0?<p className="task-empty">No tasks for this project yet.</p>:tasks.map(task=><TaskRow key={task.id} task={task} toggleTask={toggleTask} deleteTask={deleteTask}/>)}</section>;
}

function OAuthConsent({session}){
  const authorizationId=new URLSearchParams(location.search).get('authorization_id');
  const [details,setDetails]=useState(null), [error,setError]=useState(''), [working,setWorking]=useState(false);
  useEffect(()=>{
    if(!authorizationId){setError('This authorization request is missing its ID.');return}
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({data,error:detailsError})=>{
      if(detailsError||!data){setError(detailsError?.message||'This authorization request is invalid or has expired.');return}
      if(!('authorization_id' in data)&&data.redirect_url){location.assign(data.redirect_url);return}
      setDetails(data);
    });
  },[authorizationId]);
  const decide=async decision=>{
    setWorking(true);setError('');
    const action=decision==='approve'
      ? supabase.auth.oauth.approveAuthorization(authorizationId,{skipBrowserRedirect:true})
      : supabase.auth.oauth.denyAuthorization(authorizationId,{skipBrowserRedirect:true});
    const {data,error:decisionError}=await action;
    if(decisionError||!data?.redirect_url){setError(decisionError?.message||'Unable to complete authorization.');setWorking(false);return}
    location.assign(data.redirect_url);
  };
  return <div className="auth-page"><section className="auth-card consent-card"><div className="auth-brand"><Building2/><b>GSD</b> SiteFinder</div><h1>Connect SiteFinder</h1>{error?<output>{error}</output>:!details?<p>Checking the connection request…</p>:<><p><b>{details.client?.name||'An external application'}</b> is requesting read-only access to SiteFinder for <b>{session.user.email}</b>.</p><dl><dt>Requested access</dt><dd>{details.scope?.split(' ').filter(Boolean).join(', ')||'Email identity'}</dd><dt>SiteFinder tools</dt><dd>Search projects, view CCS details, contractors, locations and service status</dd></dl><div className="consent-actions"><button type="button" className="secondary" disabled={working} onClick={()=>decide('deny')}>Deny</button><button type="button" disabled={working} onClick={()=>decide('approve')}>{working?'Connecting…':'Approve connection'}</button></div></>}</section></div>;
}

function LeadDrawer({siteReady,contactSummary,contactNotice,detailError,className='',selected,detail,close,saved,toggleSave,note,addNote,meta,attioLink,enrichment={},tracking={},updateTracking,tasks,createTask,toggleTask,deleteTask,outreachLead,queueOutreach,communications,logCommunication}){
  const attioRefreshFailed=attioLink?.sync_status==='error';
  return <ProjectDrawer {...{detailError,className,selected,detail,close,meta,attioLink,enrichment}}>
    <div className="drawer-actions">
      <button onClick={toggleSave}><Star size={16} fill={saved?'currentColor':'none'}/>{saved?'Saved':'Save lead'}</button>
      <button onClick={addNote}><StickyNote size={16}/>{note?'Edit note':'Add note'}</button>
      <button disabled={Boolean(contactNotice)||(!outreachLead&&(!detail||!siteReady||!projectAllowsInitial(contactSummary)))} onClick={queueOutreach}><Megaphone size={16}/>{outreachLead?'Open outreach':'Add to outreach'}</button>
      {attioLink?.attio_web_url&&<a className={`attio-action${attioRefreshFailed?' refresh-failed':''}`} href={attioLink.attio_web_url} target="_blank" rel="noreferrer"><ExternalLink size={16}/>{attioRefreshFailed?'Open last linked Attio record':'Open in Attio'}</a>}
    </div>
    <section className="lead-workflow"><h3>Lead workflow</h3><label>Stage<select value={tracking.stage||'new'} onChange={e=>updateTracking({stage:e.target.value})}>{STAGES.map(stage=><option key={stage} value={stage}>{stage[0].toUpperCase()+stage.slice(1)}</option>)}</select></label><label>Next action<input key={tracking.next_action||''} defaultValue={tracking.next_action||''} placeholder="e.g. Call the site manager" onBlur={e=>updateTracking({next_action:e.target.value})}/></label><label>Follow-up date<input type="date" value={tracking.next_action_at?.slice(0,10)||''} onChange={e=>updateTracking({next_action_at:e.target.value?new Date(`${e.target.value}T09:00:00`).toISOString():null})}/></label></section>
    <ProjectTaskList tasks={tasks} createTask={createTask} toggleTask={toggleTask} deleteTask={deleteTask}/>
    {contactSummary?.queued&&<p role="status">In queue · Check pending outreach alongside the project history before taking action.</p>}
    <section><div className="section-title"><h3>Communication history</h3><strong>{contactSummary?.label}</strong></div>{contactNotice||<><CommunicationTimeline communications={communications}/><div className="communication-actions"><button onClick={()=>logCommunication('phone')}><Phone size={15}/> Log call</button><button onClick={()=>logCommunication('note')}><StickyNote size={15}/> Add note</button></div></>}</section>
  </ProjectDrawer>;
}

createRoot(document.getElementById('root')).render(<AuthGate>{props=>location.pathname==='/oauth/consent'?<OAuthConsent {...props}/>:<App {...props}/>}</AuthGate>);
