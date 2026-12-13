const london = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit',
});
export function londonDay(time) {
  const date = new Date(time);
  if (!time || !Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(london.formatToParts(date).map(p=>[p.type,p.value]));
  return [parts.year,parts.month,parts.day].join('-');
}
export const emptyInbox = {view:'all',period:'',since:'',until:'',includeQueued:true};

// Separate a missing or unverified site record from an inspected record
// with no published name. Closed sites aren't prospecting tasks.
export function siteCheckNeeded(project) {
  return project.SiteClosed !== true &&
    (project.SiteClosed !== false || !londonDay(project.SiteDetailsCheckedAt) ||
      Date.parse(project.SiteDetailsCheckedAt)>Date.now());
}
export function inboxRange({period,since,until}, today) {
  const ago = n => new Date(Date.parse(today)-n*86400000).toISOString().slice(0,10);
  if (period==='custom') return [since,until];
  if (period==='review') return ['',''];
  if (period==='yesterday') return [ago(1),ago(1)];
  if (period) return [ago(Number(period)-1),today];
  return ['',''];
}

// Project evidence, never company-wide. This is a work list, not consent to send.
export function contactIndex({projects,history,tracking,leads,communications,suppressions,ready}) {
  const email = v=>String(v||'').trim().toLowerCase();
  const blocked = new Set(suppressions.map(s=>email(s.email)).filter(Boolean));
  const records = new Map(projects.map(({Id,SiteClosed})=>[Id,{
    blocked:blocked.has(email(history[Id]?.marker_email)),
    manual:tracking[Id]?.stage==='contacted',
    closed:SiteClosed===true || history[Id]?.site_closed===true,
    disposition:history[Id]?.outreach_disposition,
    review:['won','lost','quoting'].includes(tracking[Id]?.stage),
  }]));
  for (const lead of leads) {
    const r=records.get(lead.project_id);
    if (!r) continue;
    r.blocked ||= lead.status==='suppressed'||Boolean(lead.last_unsubscribe_at)||blocked.has(email(lead.recipient_email));
    r.review ||= Boolean(lead.last_bounce_at);
    r.review ||= !['sent','replied','followup_due','approved','queued','reviewing'].includes(lead.status);
    r.reply ||= Boolean(lead.last_reply_at)||lead.status==='replied';
    r.sent ||= Boolean(lead.sent_at)||['sent','followup_due'].includes(lead.status);
    r.queued ||= ['approved','queued','reviewing'].includes(lead.status);
    if ((lead.gmail_message_id||lead.gmail_thread_id) && !lead.sent_at &&
        !['sent','replied','followup_due'].includes(lead.status)) r.review=true;
  }
  for (const c of communications) {
    const r=records.get(c.project_id);
    if (!r || c.channel==='note') continue;
    r.blocked ||= blocked.has(email(c.direction==='inbound'?c.sender_email:c.recipient_email));
    if (c.channel==='phone'&&c.status==='logged') r.call=true;
    else if (c.direction==='outbound'&&['delivered','sent'].includes(c.status)) r.sent=true;
    else if (c.direction==='inbound'&&['replied','received'].includes(c.status)) r.reply=true;
    else if (['draft','approved','queued'].includes(c.status)) r.queued=true;
    else r.review=true;
  }
  return new Map([...records].map(([id,r])=>{
    const evidence=r.reply?'Reply received':r.sent?'Email sent':r.call?'Call logged':r.manual?'Marked contacted':'';
    if (!ready) return [id,{group:'review',label:'History unavailable'}];
    if (r.blocked) return [id,{group:'review',label:'Do not contact',contacted:Boolean(evidence)}];
    if (r.closed || (r.disposition && r.disposition!=='open')) {
      const label=r.closed?'Site closed':r.disposition==='deal_created'?'Deal created':
        r.disposition==='dead'?'Opportunity closed':'Manual review';
      return [id,{group:'review',label,contacted:Boolean(evidence)}];
    }
    if (r.review) return [id,{group:'review',label:evidence?evidence+' · Review':'Check history',contacted:Boolean(evidence)}];
    if (evidence) return [id,{group:'contacted',label:evidence}];
    if (r.queued) return [id,{group:'queued',label:'In queue'}];
    return [id,{group:'none',label:'No contact logged'}];
  }));
}

export function projectInbox(projects,history,contacts,filters,now=Date.now()) {
  const [from,to]=inboxRange(filters,londonDay(now));
  const counts={all:0,new:0,contacted:0,queued:0,review:0};
  const rows=projects.filter(({Id})=>{
    const meta=history[Id];
    const time=Date.parse(meta?.first_seen_at);
    const day=time<=now?londonDay(time):'';
    if (filters.period==='review'&&(!day||!(time>filters.reviewedAt))) return false;
    if ((from||to)&&(!day||day<from||(to&&day>to))) return false;
    const status=contacts.get(Id);
    const contact=status?.group;
    const fresh=day&&meta.discovered_after_baseline===true&&
      (contact==='none'||(filters.includeQueued&&contact==='queued'));
    counts.all++;
    if (fresh) counts.new++;
    if (status?.contacted) counts.contacted++;
    if (contact in counts) counts[contact]++;
    return filters.view==='all'||filters.view===contact||(filters.view==='new'&&fresh)||
      (filters.view==='contacted'&&status?.contacted);
  });
  return {rows,counts};
}
