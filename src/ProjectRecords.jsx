import React from 'react';
import {Search, MapPin, ExternalLink, Star, StickyNote, X, Phone, Mail, CalendarDays} from 'lucide-react';
import {postcodeFromAddress} from '../supabase/functions/_shared/project-enrichment.js';

import {recentActivity} from './projectStatus';
export const fmtDate = d => d && Number.isFinite(Date.parse(d)) ? new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London'}).format(new Date(d)) : 'Not published';
export const value = (v, fallbackText='Not published') => String(v || '').trim() || fallbackText;
export const timingLabel = timing => ({
  completing_0_3m:'Completing 0–3 months',
  decorating_3_9m:'Decorating window',
  monitor_9_18m:'Monitor 9–18 months',
  early_over_18m:'Early opportunity',
  overdue:'Past finish date',
  unknown:'Timing unknown',
})[timing||'unknown']||'Timing unknown';
export const programmeLabel = stage => ({
  early:'Early programme',
  mid:'Mid programme',
  late:'Late programme',
  closed:'Closed',
  unknown:'Stage unknown',
})[stage||'unknown']||'Stage unknown';
const projectCompleteness = (project,meta={},intelligence={}) => {
  const fields=[
    project.Name,project.MainContractor,project.Client,project.LaId,
    meta.address,project.Latitude!=null&&project.Longitude!=null,meta.site_start_date,
    meta.site_end_date,meta.site_manager_name,meta.site_manager_phone,
    meta.marker_email,intelligence.programme_stage&&intelligence.programme_stage!=='unknown',
    intelligence.gsd_timing&&intelligence.gsd_timing!=='unknown',
  ];
  return Math.round(fields.filter(Boolean).length/fields.length*100);
};

export function ProjectTable({readOnly=false,loading,projects,selected,saved,notes,history,tracking,enrichment,attioLinks,contacts,open,toggleSave,addNote}){
  return <div className="table-wrap"><table className="projects-table"><thead><tr><th>Project</th><th>Contractor</th><th>Opportunity</th><th>Location</th><th>Finish</th><th>Contact</th>{!readOnly&&<><th>Attio</th><th>Saved</th><th>Notes</th></>}</tr></thead><tbody>{loading?<tr><td colSpan={readOnly?6:9} className="empty">{readOnly?'Loading workspace projects…':'Loading the live CCS feed…'}</td></tr>:projects.length===0?<tr><td colSpan={readOnly?6:9} className="empty"><Search size={24}/><b>No projects found</b><span>Try changing your search or filters.</span></td></tr>:projects.map(p=>{
    const meta=history[p.Id]||{}, intelligence=enrichment[p.Id]||{}, attioLink=attioLinks[p.Id];
    const endDate=meta.site_end_date||p.SiteEndDate;
    const activity=recentActivity(meta);
    const isNew=activity==='new', isUpdated=activity==='updated';
    const contactChannels=[meta.marker_email&&'email',meta.site_manager_phone&&'phone'].filter(Boolean).join(' + ');
    const classification=[intelligence.sector,intelligence.work_type].filter(Boolean).join(' · ');
    return <tr key={p.Id} data-completion-date={endDate||''} className={selected?.Id===p.Id?'selected':''}>
      <td><div className="project-line"><button className="project" onClick={()=>open(p)}>{p.Name}</button>{isNew&&<span className="badge new">New</span>}{isUpdated&&<span className="badge updated">Updated</span>}{tracking[p.Id]?.stage&&tracking[p.Id].stage!=='new'&&<span className={`badge stage-${tracking[p.Id].stage}`}>{tracking[p.Id].stage}</span>}</div><small>CCS {p.Id.replace('site','')} · {!readOnly&&`First seen ${meta.first_seen_at?fmtDate(meta.first_seen_at):'unknown'} · `}{projectCompleteness(p,meta,intelligence)}% data coverage</small></td>
      <td>{value(p.MainContractor)}</td>
      <td className="opportunity-cell"><span className={`timing-pill timing-${intelligence.gsd_timing||'unknown'}`}>{timingLabel(intelligence.gsd_timing)}</span><small>{classification||programmeLabel(intelligence.programme_stage)}</small></td>
      <td><MapPin size={14}/><span>{postcodeFromAddress(meta.address)||value(p.LaId)}</span></td>
      <td className={`date-cell ${endDate?'':'missing'}`}>{fmtDate(endDate)}<small>{programmeLabel(intelligence.programme_stage)}</small></td>
      <td><button className="contact-summary" onClick={()=>open(p)}><b>{meta.checkSite?'Not verified':meta.site_manager_name||'Not published'}</b><small>{!meta.checkSite&&contactChannels||'Open project details'}</small>
        {contacts?.has(p.Id)&&<span className={`inbox-tag ${contacts.get(p.Id).group}`}>{contacts.get(p.Id).label}</span>}
        {contacts?.get(p.Id)?.queued&&<span className="inbox-tag queued">In queue · Review</span>}
      </button></td>
      {!readOnly&&<><td>{attioLink?.attio_web_url?<span className="attio-link-status"><a className="attio-row-link" href={attioLink.attio_web_url} target="_blank" rel="noreferrer">Open <ExternalLink size={13}/></a>{attioLink.sync_status==='error'&&<small className="attio-refresh-error">Refresh failed</small>}</span>:<span className="pending-link">Pending</span>}</td>
      <td><button className={'row-icon '+(saved.has(p.Id)?'saved':'')} onClick={()=>toggleSave(p)} aria-label={`${saved.has(p.Id)?'Remove':'Save'} ${p.Name}`}><Star size={18} fill={saved.has(p.Id)?'currentColor':'none'}/></button></td>
      <td><button className="row-icon" onClick={()=>addNote(p)} aria-label={`Note for ${p.Name}`}><StickyNote size={18}/>{notes[p.Id]&&<em/>}</button></td>
      </>}
    </tr>
  })}</tbody></table></div>
}

function projectDescription(detail,selected){
  if(detail.Summary||detail.ContractorText)return detail.Summary||detail.ContractorText;
  const contractor=value(detail.MainContractor||selected.MainContractor,'the published main contractor');
  const client=value(detail.Client||selected.Client,'the published client');
  const address=value(detail.Address||selected.LaId,'the registered CCS location');
  const period=detail.SiteStartDate||detail.SiteEndDate?` The registered project period is ${fmtDate(detail.SiteStartDate)} to ${fmtDate(detail.SiteEndDate)}.`:'';
  return `${selected.Name} is an active CCS-registered construction project at ${address}, being delivered by ${contractor} for ${client}.${period} CCS has not published a more detailed scope of works for this registration.`;
}

export function ProjectDrawer({detailError,className='',selected,detail,close,meta,attioLink,enrichment={},children,readOnly=false}){
  const label=value=>String(value||'unknown').split('_').map(word=>word[0].toUpperCase()+word.slice(1)).join(' ');
  const mapUrl=enrichment.map_url||(selected.Latitude&&selected.Longitude?`https://www.google.com/maps/search/?api=1&query=${selected.Latitude},${selected.Longitude}`:null);
  const detailContactName=[detail?.SiteManagerFirstName,detail?.SiteManagerLastName].filter(Boolean).join(' ');
  const contactName=detailContactName||meta?.site_manager_name||'Not published';
  const contactRole=detail?.SiteManagerJobTitle||meta?.site_manager_job_title||'Site contact';
  const contactPhone=detail?.SiteManagerPhone||meta?.site_manager_phone;
  const contactEmail=detail?.MarkerEmail||meta?.marker_email;
  const address=detail?.Address||meta?.address||selected.LaId;
  const postcode=postcodeFromAddress(address);
  const completeness=projectCompleteness(selected,meta,enrichment);
  const attioRefreshFailed=attioLink?.sync_status==='error';
  return <div className={`drawer ${className}`} role="dialog" aria-label={`${selected.Name} project details`}>
    <div className="drawer-head"><div><h2>{selected.Name}</h2><p>CCS {selected.Id.replace('site','')}{meta&&` · First seen ${fmtDate(meta.first_seen_at)}`}</p></div><button className="icon" onClick={close} aria-label="Close project details"><X/></button></div>
    {!readOnly&&meta?.checkSite&&<div role="alert" className="notice sync-warning">Latest site check unavailable. Stored details may be out of date. Outreach is on hold.</div>}
    {!readOnly&&children}
    {detailError?<div className="drawer-loading" role="alert">{detailError}</div>:!detail?<div className="drawer-loading">Loading verified project record…</div>:<>
      {(!readOnly||detail.Summary||detail.ContractorText)&&<section><h3>Project description</h3><p>{projectDescription(detail,selected)}</p></section>}
      <section><h3>CCS site contact</h3><h4>{contactName}</h4><p>{contactRole}</p>{!readOnly&&!meta?.checkSite&&contactPhone&&<a href={`tel:${contactPhone}`}><Phone size={15}/>{contactPhone}</a>}{!readOnly&&!meta?.checkSite&&contactEmail&&<a href={`mailto:${contactEmail}`}><Mail size={15}/>{contactEmail}</a>}{!readOnly&&!meta?.checkSite&&<small className="native-source">Published by CCS and held in SiteFinder</small>}</section>
      {!readOnly&&<section className="facts"><h3>Project intelligence</h3><dl>
        <dt>GSD Timing</dt><dd>{label(enrichment.gsd_timing)}</dd>
        <dt>Estimated programme</dt><dd>{label(enrichment.programme_stage)}</dd>
        <dt>Months to planned finish</dt><dd>{enrichment.gsd_timing==='overdue'?'Past planned finish':enrichment.months_remaining??'Unknown'}</dd>
        <dt>Fit Out</dt><dd>{label(enrichment.fit_out_state)}</dd>
        <dt>New Build Housing</dt><dd>{label(enrichment.new_build_housing_state)}</dd>
        <dt>Sector</dt><dd>{enrichment.sector||'Unknown'}</dd>
        <dt>Work Type</dt><dd>{enrichment.work_type||'Unknown'}</dd>
        <dt>CCS Rating</dt><dd>{enrichment.ccs_rating||'Not published'}</dd>
        <dt>Complaints</dt><dd>{enrichment.complaints_count??'Not published'}</dd>
        <dt>Registrations</dt><dd>{enrichment.registration_count??'Not published'}</dd>
        <dt>Data Coverage</dt><dd>{completeness}%</dd>
      </dl>{enrichment.classification_evidence?.length>0&&<p className="classification-evidence">{enrichment.classification_evidence.join(' · ')}</p>}</section>}
      <section className="facts"><h3>Project details</h3><dl><dt>Main Contractor</dt><dd>{value(detail.MainContractor||selected.MainContractor)}</dd><dt>Client</dt><dd>{value(detail.Client||selected.Client)}</dd><dt>Project Period</dt><dd><CalendarDays size={14}/>{fmtDate(detail.SiteStartDate||meta?.site_start_date)} – {fmtDate(detail.SiteEndDate||meta?.site_end_date)}</dd><dt>Address</dt><dd>{value(address)}</dd><dt>Postcode</dt><dd>{postcode||'Not published'}</dd><dt>Local Authority</dt><dd>{value(detail.LocalAuthority||selected.LaId)}</dd><dt>Last CCS Visit</dt><dd>{fmtDate(detail.LastVisitDate||meta?.last_visit_date)}</dd><dt>Last Detail Check</dt><dd>{meta?.detail_last_checked_at?new Date(meta.detail_last_checked_at).toLocaleString('en-GB'):'Not published'}</dd></dl></section>
      {!readOnly&&<section className="record-links"><h3>Connected records</h3>{attioLink?.attio_web_url?<><a className="source" href={attioLink.attio_web_url} target="_blank" rel="noreferrer">Open linked Attio Project <ExternalLink size={15}/></a>{attioRefreshFailed&&<small className="attio-refresh-error">Latest refresh failed. This opens the last successfully linked record.</small>}<small>Last successfully linked {attioLink.synced_at?new Date(attioLink.synced_at).toLocaleString('en-GB'):'date not published'}</small></>:<p>Attio project link pending.</p>}{mapUrl&&<a className="source" href={mapUrl} target="_blank" rel="noreferrer">Open project map <MapPin size={15}/></a>}<a className="source" href={detail.SourceUrl} target="_blank" rel="noreferrer">Open verified CCS source record <ExternalLink size={15}/></a></section>}
    </>}
  </div>
}
