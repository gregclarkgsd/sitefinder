import assert from 'node:assert/strict';
import test from 'node:test';
import { attachProjectHistory } from './workspace-history.js';
import { bdBrief, taskProjectContext } from './mcp/bd-brief.js';
import { assignmentStatus, assignmentHold, matchesContact, registerCoverage, buyerResearch, packageHold, projectInbox, contactIndex } from './src/projectInbox.js';

const past = '2025-01-01T12:00:00Z';
const future = '2999-01-01T12:00:00Z';
const address = 'buyer@example.test';
const phone = {channel:'phone',direction:'internal',status:'logged',occurred_at:past};

// Same project IDs and recipient in separate workspaces. Exercise the actual
// projection with a one-row response cap, including every page of history.
async function register(id, {userId, leads=[], calls=[], tracking=[], tasks=[], blocks=[], outcomes=[], baseline=true, quote, holdResult, outcomeResult, syntheticOverlay, changeEvidence, change, oldFields=[], deniedField}={}) {
  const projects = ['42','43'].map(Id => ({Id,Name:id+Id,SiteClosed:false,SiteDetailsCheckedAt:past}));
  if (quote) projects[0].Package = {quote_status:quote};
  const data = {
    ccs_projects:projects.map(({Id}) => ({
      project_id:Id, first_seen_at:past, discovered_after_baseline:baseline,
      site_closed:false, marker_email:address, outreach_disposition:'open',
      ...change,
    })),
    project_tasks:tasks, lead_tracking:tracking, outreach_leads:leads, outreach_reply_outcomes:outcomes,
    outreach_communications:calls, outreach_suppressions:blocks,
  };
  const db = {from(table) {
    let held=false, selected;
    return {
      select(fields){
        if(table==='project_tasks') {
          assert.equal(fields,'tenant_id,id,project_id,completed,completed_at,created_at,updated_at,due_date');
          if(deniedField==='project_tasks') throw Object.assign(Error('Denied'),{code:'42501'});
        }
        selected=fields.split(',');
        if(table==='ccs_projects' && selected.includes(deniedField))
          throw Object.assign(Error('Denied'),{code:'42501'});
        if (table==='ccs_projects' && oldFields.some(field=>fields.split(',').includes(field)))
          throw Object.assign(Error('Older register'),{code:'42703'});
        if(table==='outreach_reply_outcomes') assert.equal(fields,'tenant_id,id,project_id,outreach_lead_id');
        assert.doesNotMatch(fields,/send_error|send_claimed_at|reply_message_id|reply_outcome/);
        return this;
      },
      eq(key, value){assert.equal(key,'tenant_id');assert.equal(value,id);return this},
      or(predicate){
        assert.equal(table,'outreach_leads');
        held=predicate==='reply_message_id.not.is.null,reply_outcome.not.is.null'?'reply':'dispatch';
        if (held==='dispatch') assert.equal(predicate,'send_claimed_at.not.is.null,send_error.not.is.null');
        return this;
      },
      order(){return this},
      range(from){
        if (held==='dispatch' && holdResult) return holdResult;
        if (table==='outreach_reply_outcomes' && outcomeResult) return outcomeResult;
        if (table==='outreach_leads') {
          const rows=leads.flatMap(({send_error,send_claimed_at,reply_message_id,reply_outcome,...row},i)=>{
            const leadId=row.id??String(i);
            if (!held) return [{tenant_id:id,id:leadId,project_id:'42',...row}];
            if (held==='reply') return reply_message_id!=null || reply_outcome!=null ? [{tenant_id:id,id:leadId}] : [];
            return send_error!=null || send_claimed_at!=null ? [{tenant_id:id,id:leadId}] : [];
          });
          return {count:rows.length,data:rows.slice(from,from+1)};
        }
        const rows=table==='ccs_projects'
          ? data[table].map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>selected.includes(key))))
          : data[table];
        return {count:rows.length,data:rows.slice(from,from+1).map(row=>({
          tenant_id:id, id:String(from), project_id:'42', ...row,
        }))};
      },
    };
  }};
  await attachProjectHistory({id,db,userId},projects,{syntheticOverlay,changeEvidence});
  assert.ok(!JSON.stringify(projects).includes(address));
  return projects;
}

test('local imported change evidence coexists with synthetic activity without expanding the old hosted query',async()=>{
  const at='2025-01-02T12:00:00.000004Z';
  const evidence={at,kinds:['contractor']};
  const fixture={syntheticOverlay:true,change:{last_changed_at:at,last_change_evidence:evidence}};
  const deniedField='last_change_evidence';
  const [legacy]=await register('Alder',{...fixture,deniedField});
  assert.equal(legacy.LastChangedAt,at);
  assert.equal(legacy.LastChangeEvidence,undefined);
  const local={...fixture,changeEvidence:true};
  assert.deepEqual((await register('Alder',local))[0].LastChangeEvidence,evidence);
  const [older]=await register('Alder',{...local,oldFields:[deniedField]});
  assert.equal(older.LastChangeEvidence,undefined);
  assert.equal(older.LastChangedAt,at);
  await assert.rejects(register('Alder',{...local,deniedField}),{code:'42501'});
});

test('contractor change time remains separate from newer listing facts and degrades on old schemas only',async()=>{
  const at='2025-01-02T12:00:00.000004Z', prior='2025-01-02T12:00:00.000003Z';
  const field='last_contractor_change_at';
  const read=async (value,kinds=['programme'],options={})=>(await register('Alder',{
    change:{last_changed_at:at,last_change_evidence:{at,kinds},[field]:value},...options}))[0];
  const project=await read(prior);
  assert.equal(project.LastContractorChangeAt,prior);
  assert.deepEqual(project.LastChangeEvidence,{at,kinds:['programme']});
  for(const invalid of [at,past,null,undefined,'2025-01-02','2025-01-02T12:00:00.000005Z',
    '2025-02-30T12:00:00Z','2099-01-01T00:00:00Z',{at:prior}])
    assert.equal((await read(invalid)).LastContractorChangeAt,undefined);
  const older={oldFields:[field]};
  assert.equal((await read(prior,['contractor'],older)).LastContractorChangeAt,at);
  assert.equal((await read(prior,['client'],older)).LastContractorChangeAt,undefined);
  await assert.rejects(read(prior,['contractor'],{deniedField:field}),{code:'42501'});
});

test('change categories require the exact update and never project old values or inferred changes',async()=>{
  const at='2025-01-02T12:00:00.000004Z', kinds=['contractor','programme'];
  async function inspect(evidence,oldFields=[],first=past){
    const [row]=await register('Alder',{change:{first_seen_at:first,last_changed_at:at,
      last_change_evidence:evidence},oldFields});
    return row;
  }
  const row=await inspect({at,kinds});
  assert.deepEqual(row.LastChangeEvidence,{at,kinds});
  const exact=await inspect({at:'2025-01-02T13:00:00.000004+01:00',kinds});
  assert.deepEqual(exact.LastChangeEvidence,row.LastChangeEvidence);
  for(const evidence of [{at:'2025-01-02T12:00:00.000005Z',kinds},{at,kinds,old_phone:'private'},
    {at,kinds:['contact','details_unavailable']},{at,kinds:['contractor','contractor']},
    {at,kinds:['unknown']},{at,kinds:[]},null]) {
    const project=await inspect(evidence);
    assert.equal(project.LastChangeEvidence,undefined);
    assert.equal(project.LastChangedAt,at);
  }
  assert.equal((await inspect({at,kinds},[],at)).LastChangeEvidence,undefined);
  assert.equal((await inspect(undefined,['last_change_evidence'])).LastChangedAt,at);
  assert.ok((await inspect(undefined,['last_changed_at'])).Contact.label);
});

for (const team of ['Alder','Birch']) {
  test(team+': a completed task must have been edited at or after completion before the project can look new',async()=>{
    const task={created_at:past,completed:true,completed_at:'2025-01-02T11:00:00.000002Z',
      updated_at:'2025-01-02T11:00:00.000002Z',due_date:'2025-01-03'};
    const [clean]=await register(team,{tasks:[task]});
    assert.equal(matchesContact(clean,'new_uncontacted'),true);
    for (const patch of [{updated_at:'2025-01-02T11:00:00.000001Z'},
      {updated_at:null},{updated_at:future},{created_at:future},{updated_at:'bad'},
      {completed:false,completed_at:null,updated_at:'2024-12-25T01:00:00Z'},
      {completed:false,completed_at:null,updated_at:future},
      {completed:false,completed_at:null,created_at:null}]) {
      const [held]=await register(team,{tasks:[{...task,...patch}]});
      assert.equal(held.Contact.projectTasks,'verify');
      assert.equal(held.Contact.projectTaskDay,undefined);
      assert.equal(matchesContact(held,'new_uncontacted'),false);
    }
  });
  test(team+': an opt-out stays ahead of an assignment check after recovery',async()=>{
    const [held]=await register(team,{tracking:[{assigned_email:address,updated_at:past}],blocks:[{email:address}]});
    const context=taskProjectContext({workspace:team,projects:[held]},['42']);
    assert.equal(context.results[0].tracking_assignee,'verify');
    const {checks}=context.call_preparation_by_site['42'];
    assert.match(checks[0],/contact block/);
    assert.ok(checks.some(text=>text.includes('assignment')));
  });
  test(team+': only the earliest valid open task date reaches its exact project',async()=>{
    const open={completed:false,completed_at:null,created_at:past,updated_at:past};
    const first='2026-01-05';
    const tasks=[{...open,due_date:'2026-11-01'},{...open,due_date:null},
      {...open,due_date:first},{...open,due_date:'2025-02-29'},
      {completed:true,created_at:past,completed_at:past,updated_at:past,due_date:'2025-01-01'},
      {...open,project_id:'43',due_date:'2025-01-03',completed_at:past}];
    for(const batch of [tasks,[...tasks].reverse()]) {
      const [due,uncertain]=await register(team,{tasks:batch,blocks:[{email:address}]});
      assert.equal(due.Contact.projectTaskDay,first);
      assert.equal(due.Contact.label,'Do not contact');
      assert.equal(uncertain.Contact.projectTaskDay,undefined);
      assert.equal(uncertain.Contact.projectTasks,'verify');
      assert.equal(due.Contact.next,undefined);
    }
    const [conflict]=await register(team,{tasks:[...tasks,{...open,project_id:'site42'}]});
    assert.equal(conflict.Contact.projectTaskDay,undefined);
  });
  test(team+': restored tasks pause new approaches without disclosing details or implying a conversation',async()=>{
    const closed={completed:true,completed_at:past,updated_at:past,created_at:'2024-10-01T00:00:00Z'};
    const open={completed:false,completed_at:null,created_at:past,updated_at:past,title:'private-title',assigned_email:address};
    const [held,fresh]=await register(team,{tasks:[closed,open,{...closed,project_id:'43'}]});
    assert.equal(matchesContact(held,'new_uncontacted'),false);
    assert.equal(matchesContact(held,'no_contact_logged'),true);
    assert.equal(held.Contact.projectTasks,'open');
    assert.equal(held.Contact.next,undefined);
    assert.equal(assignmentStatus(held),'unknown');
    assert.doesNotMatch(JSON.stringify(held),/private-title/);
    assert.ok(matchesContact(fresh,'new_uncontacted'));
    for (const task of [{},{...closed,completed_at:null},{...closed,completed_at:future},
      {...closed,created_at:future},{...closed,completed:false}]) {
      const [unclear]=await register(team,{tasks:[task]});
      assert.equal(unclear.Contact.projectTasks,'verify');
      assert.equal(matchesContact(unclear,'new_uncontacted'),false);
    }
    const [blocked]=await register(team,{tasks:[open],blocks:[{email:address}]});
    assert.equal(blocked.Contact.label,'Do not contact');
    const [conflict]=await register(team,{tasks:[{...open,project_id:'site0042'}]});
    assert.equal(conflict.Contact.referenceConflict,true);
    assert.equal(conflict.Contact.projectTasks,undefined);
    await assert.rejects(register(team,{tasks:[{...open,tenant_id:'elsewhere'}]}),/Workspace mismatch/);
    await assert.rejects(register(team,{deniedField:'project_tasks'}),{code:'42501'});
  });
  test(team+': a bounce linked only by lead ID stops another approach without copying activity',async()=>{
    const lead={id:'old-message',project_id:'inactive',status:'sent',recipient_email:address,
      sent_at:past,gmail_message_id:'private-receipt'};
    const bounced={project_id:'inactive',outreach_lead_id:lead.id,channel:'email',
      direction:'outbound',status:'bounced',occurred_at:past};
    const jobs=await register(team,{leads:[lead],calls:[bounced]});
    assert.equal(jobs.filter(p=>matchesContact(p,'new_uncontacted')).length,0);
    assert.ok(jobs.every(p=>matchesContact(p,'other_job') && !p.Contact.last && !p.Contact.bounceReview));
    for(const event of [{...bounced,outreach_lead_id:null},{...bounced,outreach_lead_id:'different'},
      {...bounced,status:'sent'},{...bounced,direction:'inbound',status:'received'}]){
      const unrelated=await register(team,{leads:[lead],calls:[event]});
      assert.ok(unrelated.every(p=>matchesContact(p,'new_uncontacted')));
    }
    for(const change of [{status:'failed'},{status:'draft'},{status:'received',direction:'inbound',occurred_at:new Date().toISOString()}]){
      const related=await register(team,{leads:[lead],calls:[{...bounced,...change}]});
      assert.ok(related.every(p=>matchesContact(p,'other_job') && !p.Contact.last));
    }
  });

  test(team+': review bounces separately from sent evidence, opt-outs and open dispatch checks',async()=>{
    const lead={id:'first',status:'sent',recipient_email:address,sent_at:past,
      gmail_message_id:'private-receipt',gmail_thread_id:'private-thread',follow_up_step:0,
      follow_up_enabled:true,next_follow_up_at:'2025-01-03T09:00:00Z'};
    const message={channel:'email',direction:'outbound',status:'bounced',occurred_at:past};
    for(const data of [
      {leads:[{...lead,status:'bounced'}]}, {leads:[{...lead,last_bounce_at:future}]},
      {leads:[lead],calls:[{...message,outreach_lead_id:'first'}]},
      {calls:[message]}, {calls:[message],leads:[{...lead,send_error:'private'}]},
      {calls:[message],blocks:[{email:address}]},
    ]){
      const projects=await register(team,data);
      const [job]=projects;
      assert.equal(job.Contact.bounceReview,true);
      assert.equal(job.Contact.label,data.blocks?'Do not contact':data.leads?.[0]?.send_error?'Check send':'Check bounce');
      assert.ok(matchesContact(job,'email_check') && matchesContact(job,'bounce'));
      assert.equal(matchesContact(job,'contacted'),!!data.leads);
      assert.equal(job.Contact.next,undefined);
      const context=taskProjectContext({projects,workspace:team},['42','43']);
      const mail=bdBrief({projects,workspace:team},{limit:3}).bounce_check;
      assert.equal(mail.total,1);
      assert.equal(mail.examples[0].bounce_review,true);
      assert.equal(context.results[0].bounce_review,true);
      assert.ok(context.call_preparation_by_site['42'].checks.some(check=>check.includes('bounce')));
      assert.doesNotMatch(JSON.stringify([context,mail]),/private|old-message|@example.test/);
    }
  });

  test(team+': an earlier email review keeps the team deadline on the same daily card',async()=>{
    const sent={id:'first',status:'sent',recipient_email:address,gmail_message_id:'receipt',gmail_thread_id:'thread',
      sent_at:past,follow_up_step:0,follow_up_enabled:true,next_follow_up_at:'2025-01-02T08:00:00.000001Z'};
    for(const [at,labels] of [
      ['2025-01-03T12:00:00Z',['Review follow-up','Team action']],
      ['2025-01-02T08:00:00.000002Z',['Review follow-up','Team action']],
      [sent.next_follow_up_at,['Team action','Review follow-up']],
      ['2025-01-02T08:00:00.000000Z',['Team action','Review follow-up']],
    ]){
      const projects=await register(team,{leads:[sent],tracking:[{stage:'contacted',next_action_at:at}]});
      const feed={projects,workspace:team};
      const day=bdBrief(feed,{limit:5});
      assert.equal(day.daily_review.total,1);
      assert.equal(day.morning_counts.team_actions,1);
      const [card]=day.daily_review.examples;
      assert.deepEqual(card.reasons.map(r=>r.label),labels);
      assert.equal(card.sitefinder_review.label,labels[0]);
      assert.equal(card.additional_action.label,labels[1]);
      assert.equal(taskProjectContext(feed,['42']).results[0].additional_action.at,card.additional_action.at);
      assert.doesNotMatch(JSON.stringify(day),/buyer@example|receipt|thread-id/);
    }
  });

  test(team+': a reply on a separate lead for the same buyer stops the email review only',async()=>{
    const sent={id:'first',status:'sent',recipient_email:address,gmail_message_id:'receipt',gmail_thread_id:'thread',
      sent_at:past,follow_up_step:0,follow_up_enabled:true,next_follow_up_at:'2025-01-02T08:00:00Z'};
    const replyAt='2025-01-01T14:00:00Z';
    const reply={channel:'email',direction:'inbound',status:'received',occurred_at:replyAt,
      outreach_lead_id:'second',sender_email:' BUYER@example.test '};
    const second={id:'second',recipient_email:address,status:'sent',sent_at:past,gmail_message_id:'separate'};
    for(const input of [
      {leads:[sent,second],calls:[reply]},
      {leads:[sent,second],calls:[{...reply,sender_email:null}]},
      {leads:[sent,{...second,status:'replied',last_reply_at:replyAt}]},
      {leads:[sent,second],calls:[{...reply,occurred_at:past}]},
    ]){
      const [job]=await register(team,input);
      assert.equal(job.Contact.last.label,'Reply received');
      assert.equal(job.Contact.next,undefined);
      const [assigned]=await register(team,{...input,tracking:[{stage:'contacted',next_action_at:future}]});
      assert.deepEqual(assigned.Contact.next,{label:'Team action',at:future});
      assert.equal(assigned.Contact.additionalAction,undefined);
    }
    for(const input of [
      {leads:[sent,{...second,recipient_email:'rival@example.test'}],calls:[{...reply,sender_email:'rival@example.test'}]},
      {leads:[sent,second],calls:[{...reply,occurred_at:'2025-01-01T11:59:59.999999Z'}]},
    ]){
      const [job]=await register(team,input);
      assert.equal(job.Contact.next.label,'Review follow-up');
    }
  });

  test(team+': a reply linked to another project flags both references',async()=>{
    const leads=[{id:'first',recipient_email:'separate@example.test',status:'sent',gmail_message_id:'receipt',
      gmail_thread_id:'thread',sent_at:past,follow_up_enabled:true,follow_up_step:0,next_follow_up_at:future}];
    const calls=[{project_id:'43',channel:'email',direction:'inbound',status:'received',occurred_at:past,
      outreach_lead_id:'first',sender_email:'separate@example.test'}];
    const tracking=[{project_id:'43',stage:'contacted',next_action_at:future}];
    const projects=await register(team,{leads,calls,tracking});
    for(const job of projects){
      assert.equal(job.Contact.referenceConflict,true);
      assert.equal(job.Contact.label,'Check project reference');
      assert.equal(job.Contact.next,undefined);
      assert.equal(job.Contact.additionalAction,undefined);
    }
    assert.doesNotMatch(JSON.stringify(projects),/separate@example|receipt|thread/);
  });

  test(team+': incomplete team deadline cannot appear as an untouched job',async()=>{
    for(const next_action_at of ['2026-02-29T00:00:00Z','2026','invalid']){
      const [job]=await register(team,{tracking:[{stage:'new',next_action_at}]});
      assert.equal(job.Contact.label,'Check history');
      assert.equal(matchesContact(job,'new_uncontacted'),false);
      assert.equal(job.Contact.next,undefined);
    }
  });

  test(team+': unresolved reply references never suggest another chase or another job',async()=>{
    const sent={id:'a',status:'sent',recipient_email:address,sent_at:past,gmail_message_id:'receipt',
      gmail_thread_id:'thread',next_follow_up_at:future,follow_up_enabled:true,follow_up_step:0};
    const outcomes=[{outreach_lead_id:'a'}];
    for (const extra of [{reply_message_id:'private-reply'}, {reply_outcome:'negative'}, {}]) {
      const jobs=await register(team,{leads:[{...sent,...extra}],outcomes:Object.keys(extra).length?[]:outcomes});
      const [own,other]=jobs;
      assert.equal(own.Contact.group,'review');
      assert.equal(own.Contact.label,'Check reply');
      assert.equal(own.Contact.last.label,'Email sent');
      assert.equal(own.Contact.next,undefined);
      assert.equal(other.Contact.label,'Check other job');
      assert.equal(other.Contact.last,undefined);
      assert.doesNotMatch(JSON.stringify(jobs),/private-reply|negative/);
    }
    await assert.rejects(register(team,{leads:[sent],outcomes:[{project_id:'43',outreach_lead_id:'a'}]}),/Reply history changed/);
    const [,fresh]=await register(team,{leads:[{...sent,status:'replied',last_reply_at:past,
      follow_up_enabled:false,next_follow_up_at:null}],outcomes});
    assert.equal(matchesContact(fresh,'new_uncontacted'),true);
  });
  test(team+': show the team what to check without leaking the evidence or weakening a block',async()=>{
    const sent={id:'a',status:'sent',recipient_email:address,sent_at:past,gmail_message_id:'receipt'};
    const read=async (extra,blocks=[])=>{
      const projects=await register(team,{leads:[{...sent,...extra}],blocks});
      return taskProjectContext({projects,workspace:team},['42','43']);
    };
    const dispatch={send_error:'private-error'};
    const reply={reply_message_id:'private-reply'};
    for (const [extra,label] of [[dispatch,'Check send'],[reply,'Check reply'],[{...dispatch,...reply},'Check send & reply']]) {
      const context=await read(extra);
      const [own,other]=context.results;
      assert.equal(own.contact,label);
      assert.equal(own.last_contact.label,'Email sent');
      assert.equal(own.sitefinder_review,null);
      const prep=context.call_preparation_by_site['42'];
      assert.equal(prep.checks.some(line=>line.includes('Do not retry')),Boolean(extra.send_error));
      assert.equal(prep.checks.some(line=>line.includes('possible reply')),Boolean(extra.reply_message_id));
      assert.equal(other.contact,'Check other job');
      assert.doesNotMatch(JSON.stringify(context),/private-|@example.test|receipt/);
      const blocked=await read(extra,[{email:address}]);
      assert.ok(blocked.results.every(item=>item.contact==='Do not contact'));
      assert.match(blocked.call_preparation_by_site['42'].checks[0],/block/);
    }
  });
  test(team+': only a missing synthetic reply table is optional and dispatch warnings survive',async()=>{
    const leads=[{status:'sent',sent_at:past,gmail_message_id:'receipt',send_error:'private'}];
    for (const code of ['PGRST205','42P01']) {
      const missing={leads,outcomeResult:{error:{code}}};
      await assert.rejects(register(team,missing),{code});
      const [held]=await register(team,{...missing,syntheticOverlay:true});
      assert.equal(held.Contact.group,'review');
    }
    for (const syntheticOverlay of [true,false]) {
      await assert.rejects(register(team,{leads,syntheticOverlay,outcomeResult:{error:{code:'42501'}}}),{code:'42501'});
      await assert.rejects(register(team,{leads,syntheticOverlay,outcomeResult:{count:1,data:[]}}),/Incomplete database result/);
    }
  });
  test(team+': dispatch flags paginate, fail closed and tolerate only the thin synthetic schema',async()=>{
    const sent={status:'sent',sent_at:past,gmail_message_id:'receipt'};
    const leads=[{...sent,send_error:''},{...sent,project_id:'43',send_claimed_at:past}];
    const jobs=await register(team,{leads});
    assert.ok(jobs.every(job=>job.Contact.group==='review' && job.Contact.last.label==='Email sent'));
    for(const [tenant_id,id] of [[team,'new-id'],['foreign','0']]){
      await assert.rejects(register(team,{leads,holdResult:{count:1,data:[{tenant_id,id}]}}),
        /Dispatch history changed|Workspace mismatch/);
    }
    const missing={leads:[sent],holdResult:{error:{code:'42703'}}};
    await assert.rejects(register(team,missing),{code:'42703'});
    assert.equal((await register(team,{...missing,syntheticOverlay:true}))[0].Contact.group,'contacted');
    await assert.rejects(register(team,{leads,syntheticOverlay:true,holdResult:{error:{code:'42501'}}}),{code:'42501'});
  });
  test(team+': reference disputes never join a call, erase a block or suggest a chase',async()=>{
    const alias={...phone,project_id:'site0042'};
    const [held,clean]=await register(team,{calls:[alias],tracking:[{stage:'new',next_action_at:past}]});
    assert.equal(held.Contact.label,'Check project reference');
    assert.equal(held.Contact.next,undefined);
    assert.equal(held.Contact.last,undefined);
    assert.equal(matchesContact(held,'contacted'),false);
    assert.equal(matchesContact(clean,'new_uncontacted'),true);
    const [blocked]=await register(team,{calls:[phone,alias],leads:[{status:'suppressed'}]});
    assert.equal(blocked.Contact.referenceConflict,true);
    assert.equal(blocked.Contact.label,'Do not contact');
    assert.equal(blocked.Contact.last.label,'Call logged');
    assert.equal(matchesContact(blocked,'contacted'),true);
    assert.equal(buyerResearch(blocked),null);
  });
  test(team+': unresolved email-only history holds other jobs even after a day',async()=>{
    const event={project_id:'inactive',channel:'email',direction:'outbound',recipient_email:address,occurred_at:past};
    for(const c of [
      {...event,status:'failed'}, {...event,status:'bounced'}, {...event,status:'logged',direction:'internal'},
      {...event,status:'failed',direction:'inbound',sender_email:address,recipient_email:'us@example.test'},
    ]){
      const jobs=await register(team,{calls:[c]});
      assert.ok(jobs.every(p=>p.Contact.label==='Check other job' && !p.Contact.last),c.status);
    }
    const separate=await register(team,{calls:[{...event,status:'sent'}]});
    assert.ok(separate.every(p=>matchesContact(p,'new_uncontacted')));
  });

  test(team+': communication-only buyers pick up another project’s pending work',async()=>{
    const pending={project_id:'inactive',recipient_email:'other@example.test',status:'queued'};
    const event={channel:'email',occurred_at:past,recipient_email:'other@example.test'};
    for(const c of [
      {...event,direction:'outbound',status:'draft'},
      {...event,direction:'inbound',status:'received',sender_email:pending.recipient_email,recipient_email:address},
    ]){
      const [job,unrelated]=await register(team,{leads:[pending],calls:[c]});
      assert.equal(job.Contact.label,'Check other job');
      assert.equal(matchesContact(job,'queued'),c.status==='draft');
      assert.equal(matchesContact(job,'contacted'),c.status==='received');
      assert.equal(unrelated.Contact.group,'none');
      assert.equal((await register(team,{calls:[c]}))[0].Contact.group,c.status==='draft'?'queued':'contacted');
    }
  });
  test(team+': a pending enquiry remains visible alongside a call or hold, never as a fresh job',async()=>{
    const pending={channel:'email',direction:'outbound',status:'draft',recipient_email:address,occurred_at:past};
    for(const blocks of [[],[{email:address}]]) {
      for(const input of [
        {calls:[phone,pending]},
        {calls:[phone],leads:[{status:'reviewing',recipient_email:address}]},
        {calls:[phone,pending],leads:[{status:'approved',recipient_email:address}]},
      ]) {
        const [own,other]=await register(team,{...input,blocks});
        assert.equal(own.Contact.label,blocks.length?'Do not contact':'Call logged');
        assert.equal(own.Contact.last.label,'Call logged');
        assert.equal(matchesContact(own,'queued'),true);
        assert.equal(matchesContact(own,'review'),Boolean(blocks.length));
        assert.equal(matchesContact(own,'contacted'),true);
        assert.equal(matchesContact(own,'new_uncontacted'),false);
        assert.equal(matchesContact(other,'queued'),false);
        assert.equal(matchesContact(other,'contacted'),false);
        assert.equal(other.Contact.label,blocks.length?'Do not contact':'Check other job');
        const contacts=new Map([own,other].map(p=>[p.Id,p.Contact]));
        const history={42:{first_seen_at:past,discovered_after_baseline:true}};
        const {rows,counts}=projectInbox([own,other],history,contacts,{view:'queued',includeQueued:true});
        assert.deepEqual(rows,[own]);
        assert.deepEqual(counts,{all:2,new:0,contacted:1,queued:1,review:blocks.length?2:1});
      }
    }
    const [inbound]=await register(team,{calls:[{...pending,direction:'inbound'}]});
    assert.equal(inbound.Contact.group,'review');
    assert.equal(matchesContact(inbound,'queued'),false);
    const input={projects:[{Id:'42'}],history:{},tracking:{},leads:[{status:'queued',project_id:'42'}],
      communications:[],suppressions:[],ready:false};
    assert.deepEqual(contactIndex(input).get('42'),{group:'review',label:'History unavailable'});
  });

  test(team+': outstanding emails are not fresh prospects or proof of contact on another job', async () => {
    const recipient_email=' BUYER@example.test ';
    for (const pending of ['queued','approved','reviewing','draft']) {
      const lead={recipient_email,status:pending};
      const event={...lead,channel:'email',direction:'outbound',occurred_at:past};
      const cases=[];
      if (pending!=='draft') cases.push({leads:[lead]});
      if (pending!=='reviewing') cases.push({calls:[event]});
      for (const input of cases) {
        const [own,other]=await register(team,input);
        assert.equal(own.Contact.group,'queued');
        assert.equal(other.Contact.label,'Check other job');
        assert.equal(matchesContact(other,'new_uncontacted'),false);
        assert.equal(matchesContact(other,'contacted'),false);
        assert.equal(other.Contact.last,undefined);
        assert.equal(buyerResearch(other),null);
      }
    }
    for (const input of [
      {leads:[{recipient_email,status:'skipped'}]},
      {leads:[{recipient_email:'other@example.test',status:'queued'}]},
      {calls:[{channel:'note',direction:'internal',recipient_email,status:'draft'}]},
    ]) assert.ok(matchesContact((await register(team,input))[1],'new_uncontacted'));
  });

  test(team+': recent phone records protect a shared address without borrowing another job’s call',async t=>{
    const now=Date.parse('2026-09-04T12:00:00Z');
    t.mock.timers.enable({apis:['Date'],now});
    const recipient_email='\u202fBUYER@example.test\ufeff';
    const original={id:'private-link',project_id:'inactive',recipient_email,status:'sent',sent_at:past,gmail_message_id:'older'};
    const call={...phone,project_id:'inactive',occurred_at:new Date(now-86400000).toISOString()};
    const linked={...call,outreach_lead_id:original.id};
    const direct={...call,direction:'outbound',recipient_email};
    const inbound={...call,direction:'inbound',sender_email:recipient_email,recipient_email:'team@example.test'};
    for(const event of [linked,direct,inbound,{...linked,occurred_at:null},{...direct,occurred_at:future},
        {...inbound,status:'failed',occurred_at:past}]){
      const jobs=await register(team,{leads:[original],calls:[event]});
      const cards=taskProjectContext({workspace:team,projects:jobs},['42','43']);
      for (const job of jobs) {
        assert.equal(job.Contact.label,'Check other job');
        assert.equal(job.Contact.last,undefined);
        assert.equal(job.Contact.next,undefined);
        assert.equal(matchesContact(job,'new_uncontacted'),false);
        assert.equal(matchesContact(job,'contacted'),false);
      }
      assert.ok(cards.results.every(row=>row.contact==='Check other job' && row.last_contact===null));
      assert.doesNotMatch(JSON.stringify([jobs,cards]),/private-link|@example|Call logged|inactive/);
    }
    for(const event of [call,{...linked,occurred_at:new Date(now-86400001).toISOString()},
        {...linked,channel:'note'},{...linked,project_id:'different'},{...linked,outreach_lead_id:'missing'},
        {...inbound,sender_email:'other@example.test',recipient_email}]){
      const jobs=await register(team,{leads:[original],calls:[event]});
      assert.ok(jobs.every(p=>matchesContact(p,'new_uncontacted')));
    }
    const [called,held]=await register(team,{calls:[{...direct,project_id:'42'}]});
    assert.equal(called.Contact.last.label,'Call logged');
    assert.equal(called.Contact.label,'Call logged');
    assert.equal(held.Contact.label,'Check other job');
    const [blocked]=await register(team,{calls:[direct],blocks:[{email:address}]});
    assert.equal(blocked.Contact.label,'Do not contact');
  });

  test(team+': colleague ownership holds an older linked buyer even when the site has no marker',async()=>{
    const mine='10000000-0000-4000-8000-000000000001';
    const other='10000000-0000-4000-8000-000000000002';
    const tracking=[{project_id:'inactive',assigned_to:mine,updated_at:past,stage:'new'}];
    const old={project_id:'inactive',recipient_email:address,status:'sent',sent_at:past,gmail_message_id:'earlier'};
    for (const evidence of [{leads:[old]},{calls:[{...phone,project_id:'inactive',recipient_email:address}]},
        {calls:[{...phone,channel:'email',direction:'inbound',project_id:'inactive',sender_email:address,status:'received'}]}]){
      const [held]=await register(team,{tracking,userId:other,...evidence});
      assert.equal(held.Contact.label,'Check other job');
      assert.equal(held.Contact.assignment,undefined);
      assert.equal(held.Contact.last,undefined);
      const [free]=await register(team,{tracking,userId:mine,...evidence});
      assert.ok(matchesContact(free,'new_uncontacted'));
    }
  });

  test(team+': matching buyer on another job needs review, not borrowed contact history', async () => {
    const recipient_email='\u202fBUYER@example.test\ufeff';
    const old={project_id:'inactive',recipient_email,status:'sent',sent_at:past,gmail_message_id:'older'};
    const recent=new Date(Date.now()-3600_000).toISOString();
    const reply={project_id:'inactive',channel:'email',direction:'inbound',sender_email:recipient_email,
      status:'received',occurred_at:recent};
    for (const input of [
      {leads:[{...old,gmail_message_id:'\t\u202f'}]},
      {leads:[{...old,sent_at:recent}]},
      {leads:[{...old,status:'reconciliation_required'}]},
      {leads:[{...old,send_claimed_at:past}]},
      {leads:[{...old,send_error:'private-error'}]},
      {leads:[{project_id:'inactive',recipient_email,status:'failed'}]},
      {leads:[{...old,next_follow_up_at:future,follow_up_enabled:true,follow_up_step:0,gmail_thread_id:'thread'}]},
      {calls:[reply]},
      {calls:[{...reply,occurred_at:null}]},
      {calls:[{...reply,direction:'outbound',recipient_email,status:'sent'}]},
    ]) {
      const [held,called]=await register(team,{...input,calls:[...(input.calls??[]),{...phone,project_id:'43'}]});
      assert.equal(held.Contact.label,'Check other job');
      assert.equal(held.Contact.last,undefined);
      assert.equal(matchesContact(held,'contacted'),false);
      assert.equal(matchesContact(held,'new_uncontacted'),false);
      assert.equal(buyerResearch(held),null);
      assert.equal(called.Contact.last.label,'Call logged');
      assert.ok(matchesContact(called,'contacted'));
    }
    const [own,other]=await register(team,{calls:[{...reply,project_id:'42'}]});
    assert.equal(own.Contact.label,'Reply received');
    assert.equal(other.Contact.label,'Check other job');
    for (const input of [{leads:[old]},{calls:[{...reply,occurred_at:past}]},
      {calls:[{...reply,sender_email:'other@example.test',recipient_email}]}]) {
      assert.ok((await register(team,input)).every(p=>matchesContact(p,'new_uncontacted')));
    }
  });

  test(team+': require a paired send on one lead, keep separate activity and hold uncertain chases', async () => {
    const sent = {status:'sent',sent_at:past,gmail_message_id:'private-id',gmail_thread_id:'thread',
      follow_up_step:0,follow_up_enabled:true,next_follow_up_at:future};
    const [valid] = await register(team,{leads:[sent]});
    assert.deepEqual(valid.Contact.last,{label:'Email sent',at:past});
    assert.deepEqual(valid.Contact.next,{label:'Review follow-up',at:future});
    assert.ok(!JSON.stringify(valid).includes('private-id'));
    for (const leads of [
      [{...sent,gmail_message_id:null},{...sent,sent_at:null}],
      [{...sent,gmail_message_id:'\u202f\ufeff'}],
      [{...sent,sent_at:'2025-02-30T12:00:00Z'}],
      [{...sent,sent_at:'2025'}],
    ]) {
      const [job] = await register(team,{leads});
      assert.equal(job.Contact.group,'review');
      assert.equal(job.Contact.last,undefined);
      assert.equal(job.Contact.next,undefined);
      assert.equal(matchesContact(job,'contacted'),false);
      assert.equal(matchesContact(job,'new_uncontacted'),false);
      const [called] = await register(team,{leads,calls:[phone]});
      assert.equal(called.Contact.last.label,'Call logged');
      assert.equal(matchesContact(called,'contacted'),true);
      assert.equal(called.Contact.group,'review');
    }
    for (const change of [{gmail_thread_id:' '},{follow_up_enabled:false},
      {send_error:'private-error'},{send_claimed_at:past},
      {status:'followup_due'}, {last_unsubscribe_at:past}, {last_bounce_at:past}]) {
      const [held] = await register(team,{leads:[{...sent,...change}]});
      assert.equal(held.Contact.group,'review');
      assert.equal(held.Contact.next,undefined);
      assert.equal(held.Contact.last.label,'Email sent');
      assert.ok(!JSON.stringify(held).includes('private-error'));
    }
  });

  test(team+': quote evidence survives pipeline lag without borrowing sales dates or reopening outcomes', async () => {
    for (const quote of ['Pricing','Returned']) {
      const [job,other] = await register(team,{quote,tracking:[{stage:'contacted',next_action_at:past}]});
      assert.deepEqual(job.Contact.quoteReview,{source:'package',at:null});
      assert.equal(job.Contact.next.at,past);
      assert.equal(other.Contact.quoteReview,undefined);
      assert.equal(buyerResearch(job),'missing');
      const [fresh] = await register(team,{quote});
      assert.match(packageHold(fresh),/estimating/);
      assert.equal(packageHold(other),undefined);
      assert.equal(matchesContact(fresh,'new_uncontacted'),false);
      assert.equal(matchesContact(fresh,'contacted'),false);
      const [held] = await register(team,{quote,blocks:[{email:address}],tracking:[{stage:'quoting',next_action_at:future}]});
      assert.deepEqual(held.Contact.quoteReview,{at:future});
      assert.equal(held.Contact.label,'Do not contact');
      assert.equal(held.Contact.next,undefined);
      for (const stage of ['won','lost']) {
        const [done] = await register(team,{quote,tracking:[{stage}]});
        assert.equal(done.Contact.quoteReview,undefined);
      }
    }
  });

  test(team+': uncertain dates and conflicting statuses are not first-contact leads', async () => {
    for (const inputs of [
      {calls:[{...phone,occurred_at:future}]},
      {calls:[{...phone,occurred_at:null}]},
      {leads:[{status:'sent',sent_at:future}]},
      {leads:[{status:'sent',gmail_message_id:'unknown'}]},
      {leads:[{status:'replied',last_reply_at:'invalid'}]},
      {leads:[{status:'queued',next_follow_up_at:future}]},
      {tracking:[{stage:'unrecognised'}]},
    ]) {
      const [job,other] = await register(team,inputs);
      assert.equal(job.Contact.group,'review');
      assert.equal(job.Contact.last,undefined);
      assert.equal(job.Contact.next,undefined);
      assert.equal(matchesContact(job,'contacted'),false);
      assert.equal(matchesContact(job,'new_uncontacted'),false);
      assert.equal(buyerResearch(job),null);
      assert.equal(matchesContact(other,'new_uncontacted'),true);
    }
  });

  test(team+': preserve an earlier real call when a later event needs review', async () => {
    const [job] = await register(team,{calls:[phone,{...phone,occurred_at:future}],
      tracking:[{stage:'new',next_action_at:future}]});
    assert.equal(matchesContact(job,'review'),true);
    assert.equal(matchesContact(job,'contacted'),true);
    assert.deepEqual(job.Contact.last,{at:past,label:'Call logged'});
    assert.equal(job.Contact.next,undefined);
    const [queued] = await register(team,{leads:[{status:'queued'}]});
    assert.equal(matchesContact(queued,'queued'),true);
    assert.equal(matchesContact(queued,'contacted'),false);
    const [assigned] = await register(team,{tracking:[{stage:'new',next_action_at:future}]});
    assert.equal(assigned.Contact.next.label,'Team action');
    assert.equal(matchesContact(assigned,'new_uncontacted'),false);
  });
}

test('unsubscribed recipients stay blocked on related jobs only within their workspace',async()=>{
  for (const [team,other] of [['Alder','Birch'],['Birch','Alder']]) {
    const held=await register(team,{leads:[{project_id:'inactive',status:'suppressed',
      recipient_email:'\u202fBUYER@example.test\ufeff'}]});
    assert.ok(held.every(p=>!matchesContact(p,'new_uncontacted') && buyerResearch(p)===null));
    assert.ok(held.every(p=>p.Contact.label==='Do not contact'));
    assert.ok(held.every(p=>matchesContact(p,'do_not_contact') && !matchesContact(p,'other_job')));
    const optedOut = await register(team,{leads:[{project_id:'inactive',status:'suppressed',
      recipient_email:' Buyer@Example.Test ',last_unsubscribe_at:past}],calls:[phone]});
    assert.deepEqual(optedOut.map(p=>p.Contact.label),['Do not contact','Do not contact']);
    assert.deepEqual(optedOut.map(p=>matchesContact(p,'contacted')),[true,false]);
    const separate = await register(other);
    assert.ok(separate.every(p=>matchesContact(p,'new_uncontacted')));
    const incomplete = await register(team,{baseline:null});
    assert.equal(registerCoverage(incomplete).missingDiscovery,2);
    assert.ok(incomplete.every(p=>!matchesContact(p,'new_uncontacted')));
  }
});

test('tracking assignments are personal, tenant-local and independent of contact history',async()=>{
  const own='10000000-0000-4000-8000-000000000001';
  const other='10000000-0000-4000-8000-000000000002';
  const row={stage:'new',assigned_to:own,updated_at:past};
  for (const [team,userId,expected] of [['Alder',own,'mine'],['Birch',other,'other']]) {
    const projects=await register(team,{userId,tracking:[row]});
    const [tracked,untracked]=projects;
    assert.equal(assignmentStatus(tracked),expected);
    assert.equal(assignmentStatus(untracked),'unknown');
    assert.equal(matchesContact(untracked,'other_job'),expected==='other');
    assert.equal(matchesContact(untracked,'new_uncontacted'),expected==='mine');
    assert.equal(matchesContact(untracked,'contacted'),false);
    assert.equal(tracked.Contact.assignment.trackingUpdatedAt,past);
    assert.equal(matchesContact(tracked,'contacted'),false);
    assert.equal(matchesContact(tracked,'new_uncontacted'),expected==='mine');
    assert.equal(Boolean(assignmentHold(tracked)),expected==='other');
    const context=taskProjectContext({workspace:team,projects},['42','43']);
    assert.equal(context.results[0].tracking_assignee,expected);
    assert.equal(context.results[1].tracking_assignee,'unknown');
    assert.doesNotMatch(JSON.stringify([projects,context]),/10000000-|@example/);
  }
  for(const changes of [{assigned_to:'invalid'},{assigned_email:address},{updated_at:future},
    {assigned_to:null,assigned_email:address},{updated_at:null}]) {
    const [project]=await register('Alder',{userId:own,tracking:[{...row,...changes}]});
    assert.equal(assignmentStatus(project),'verify');
    assert.equal(matchesContact(project,'new_uncontacted'),false);
    assert.doesNotMatch(JSON.stringify(project),/10000000-|@example/);
  }
  const [disputed]=await register('Alder',{userId:own,tracking:[row],calls:[{...phone,project_id:'site42'}]});
  const shared=contactIndex({projects:[{Id:'43'},{Id:'44'}],tracking:{inactive:{assignment:{status:'verify'}}},
    history:{inactive:{marker_email:address},43:{marker_email:address.toUpperCase()},44:{marker_email:'else@example.test'}},
    communications:[],leads:[],suppressions:[],ready:true});
  assert.equal(shared.get('43').label,'Check other job');
  assert.equal(shared.get('44').group,'none');
  assert.equal(assignmentStatus(disputed),'unknown');
  assert.equal(disputed.Contact.referenceConflict,true);
  const [stopped]=await register('Alder',{userId:own,tracking:[row],blocks:[{email:address}]});
  assert.equal(stopped.Contact.label,'Do not contact');
  assert.equal(matchesContact(stopped,'new_uncontacted'),false);
});
