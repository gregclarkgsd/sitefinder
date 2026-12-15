// Called only by rehearse-handlers.mjs. stdout is a request pipe, not a log.
import assert from 'node:assert/strict';
import { approvalDigest } from '../../supabase/functions/_shared/initial-contact.js';

const api = 'https://fixture.invalid';
const actor = '34567db0-b55a-483f-9ce9-1b1122abe171';
// Exact string required by the frozen database policy; never a connection.
const sender = 'sam.projects@gsdecorating.com';
const env:Record<string,string> = {
  SITEFINDER_ACCESS_MODE:'legacy', SUPABASE_URL:api, SUPABASE_SERVICE_ROLE_KEY:'fixture',
  SUPABASE_ANON_KEY:'public', CCS_SYNC_TOKEN:'import', SITEFINDER_LEGACY_DELIVERY:'enabled',
  FOLLOWUP_CRON_SECRET:'schedule-only',
  SITEFINDER_LEGACY_DELIVERY_OPERATORS:actor, MAILBOX_ENCRYPTION_KEY:'synthetic-only'.repeat(3),
  GMAIL_CLIENT_ID:'oauth-id',GMAIL_CLIENT_SECRET:'oauth-secret',GMAIL_WEBHOOK_SECRET:'webhook-only',
  SITEFINDER_LEGACY_FOLLOWUPS:'enabled',FOLLOWUP_DISPATCH_SECRET:'dispatch-only',
  SITEFINDER_LEGACY_LEAD_SYNC:'enabled',SITEFINDER_LEGACY_LEAD_OPERATORS:actor,
  ATTIO_LEAD_TOKEN:'synthetic',ATTIO_DEFAULT_OWNER_ID:'fiction',
  ATTIO_LEAD_TOKEN_ID:'10000000-0000-4000-8000-000000000004',
  ATTIO_WORKSPACE_ID:'20000000-0000-4000-8000-000000000001',
};
const input = new Uint8Array(64 * 1024);
const decoder = new TextDecoder();
async function rest(req:Request,url:URL) {
  const path=url.pathname.slice('/rest/v1'.length)+url.search;
  console.log(JSON.stringify({path,method:req.method,headers:Object.fromEntries(req.headers),body:await req.text()}));
  let line='';
  while(!line.endsWith('\n')){
    const n=await Deno.stdin.read(input);
    assert(n);
    line+=decoder.decode(input.subarray(0,n),{stream:true});
  }
  const {body,status,headers}=JSON.parse(line);
  if(status>=400) console.error(req.method,url.pathname,status,body.slice(0,350));
  if(url.pathname==='/rest/v1/rpc/publish_legacy_catalogue' && loseReceipt && Number(status)===200){
    assert.equal(JSON.parse(body).added,1);
    lost++;
    throw Error('Synthetic loss after commit');
  }
  return new Response(body || null,{status,headers});
}
const handlers:((req:Request)=>Promise<Response>)[]=[];
Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(Deno,{
  serve:{value:(handler:typeof handlers[number])=>handlers.push(handler)},env:{value:{get:(k:string)=>env[k]}},
})});
let size=1445;
let loseReceipt=false;
let lost=0;
let submissions=0;
const crmWrites:string[]=[];
let crmProject=false;
let profileHistory='123';
let lateOptOut=false;
let unexpected=0;
const stamp=new Date().toISOString();
globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init);
  const url=new URL(req.url);
  if(url.origin===api && url.pathname.startsWith('/rest/v1/')) return rest(req,url);
  if(url.href===api+'/functions/v1/send-approved-outreach' && req.headers.get('authorization')==='Bearer public')
    return handlers[1](req);
  if(url.origin===api && ['/auth/v1/user','/auth/v1/admin/users/'+actor].includes(url.pathname))
    return Response.json({id:actor,email:sender,email_confirmed_at:stamp,is_anonymous:false});
  if(url.hostname==='ccsfilestore.blob.core.windows.net' && url.pathname.endsWith('/sitemarkers.json'))
    return Response.json(Array.from({length:size},(_,i)=>({Id:'site'+(i+1),Name:'Fictional '+(i+1),LaId:'City of London'})));
  const id=Number(url.pathname.match(/\/(\d+)\/null$/)?.[1]);
  if(url.hostname==='portal.ccscheme.org.uk' && id>0 && id<=size)
    return Response.json({Id:id,SiteClosed:false,MainContractor:'Fictional',SiteManagerFirstName:'Test',
      MarkerEmail:'buyer'+id+'@example.test',Summary:'Fictional summary. '.repeat(115)});
  if(url.origin==='https://api.attio.com'){
    assert.equal(req.headers.get('authorization'),'Bearer synthetic');
    assert.equal(req.redirect,'error');
    const workspace_id=env.ATTIO_WORKSPACE_ID;
    if(url.pathname==='/v2/self') return Response.json({
      active:true, workspace_id, sub:workspace_id, client_id:env.ATTIO_LEAD_TOKEN_ID, aud:env.ATTIO_LEAD_TOKEN_ID,
      token_level:'workspace', token_type:'Bearer', iss:'attio.com', exp:null,
      scope:'object_configuration:read record_permission:read-write',
    });
    const record=(id:string)=>({id:{record_id:id,workspace_id}});
    if(url.pathname==='/v2/objects/projects/attributes' && req.method==='GET')
      return Response.json({data:[{id:{workspace_id},api_slug:'ccs_site_id',type:'text',is_writable:true,is_unique:true,is_archived:false}]});
    if(req.method==='POST' && url.pathname.endsWith('/records/query')){
      const filter=(await req.json()).filter;
      return Response.json({data:crmProject && filter.ccs_site_id==='1446'?[record('fictional')]:[]});
    }
    const object=url.pathname.match(/^\/v2\/objects\/(companies|people|projects)\/records$/)?.[1];
    if(object && req.method==='POST'){
      crmWrites.push(object);
      if(object==='projects'){
        assert.equal((await req.json()).data.values.ccs_site_id,'1446');
        crmProject=true;
      }
      return Response.json({data:record(object==='projects'?'fictional':object)});
    }
  }
  if(url.href==='https://oauth2.googleapis.com/token')
    return Response.json({token_type:'Bearer',access_token:'fixture'});
  if(url.origin==='https://gmail.googleapis.com'){
    if(url.pathname.endsWith('/profile')) return Response.json({emailAddress:sender,historyId:profileHistory});
    if(url.pathname.endsWith('/history') && url.searchParams.get('startHistoryId')==='123')
      return Response.json({historyId:profileHistory,history:[{id:profileHistory,
        messagesAdded:[{message:{id:profileHistory==='124'?'fixture-receipt':'unknown'}}]}]});
    if(url.pathname.endsWith('/messages/unknown')) return Response.json({id:'unknown',labelIds:['INBOX'],
      ...(lateOptOut?{threadId:'thread',snippet:'Please unsubscribe',internalDate:String(Date.now()),
        payload:{headers:[{name:'From',value:'Test Buyer <buyer1446@example.test>'}]}}:{})});
    if(url.pathname.endsWith('/messages/send')){
      const message=await req.json();
      submissions++;
      if(submissions===2 && message.threadId==='thread') throw Error('No receipt');
      return Response.json({id:'fixture-receipt',threadId:'thread'});
    }
    if(url.pathname.endsWith('/messages/fixture-receipt')) return Response.json({id:'fixture-receipt',labelIds:['SENT']});
  }
  unexpected++;
  throw Error('Unexpected fixture operation');
};
await import('../../supabase/functions/sync-ccs-projects/index.ts');
await import('../../supabase/functions/send-approved-outreach/index.ts');
await import('../../supabase/functions/sync-approved-leads-to-attio/index.ts');
await import('../../supabase/functions/process-outreach-followups/index.ts');
await import('../../supabase/functions/gmail-outreach-webhook/index.ts');
assert.equal(handlers.length,5);

async function table(path:string,method='GET',data?:object){
  const r=await fetch(api+'/rest/v1/'+path,{method,body:JSON.stringify(data),
    headers:{'Content-Type':'application/json',Prefer:'return=representation',Authorization:'Bearer fixture'}});
  assert(r.ok,path);
  return await r.json();
}
for(const [total,baseline,added] of [[1445,true,0],[1446,false,1],[1446,false,0]] as const){
  size=total;
  loseReceipt=added===1;
  const response=await handlers[0](new Request(api,{method:'POST',headers:{'x-sync-token':'import'}}));
  const result=await response.json();
  if(loseReceipt){
    assert.equal(lost,1,JSON.stringify(result));
    assert.equal(response.status,500);
    assert.equal(result.run_persistence_error,'Check the stored import status');
  } else {
    assert.equal(response.status,200,JSON.stringify(result));
    assert.deepEqual([result.total,result.baseline,result.newProjects,result.changedProjects,result.detailErrors,
      result.attioAutoSyncEnabled],[total,baseline,added,0,0,false]);
  }
  assert.deepEqual(await table('ccs_sync_runs?select=status,total_projects,new_projects&order=id.desc&limit=1'),
    [{status:'completed',total_projects:total,new_projects:added}]);
  assert.deepEqual(await table('outreach_leads?select=project_id,status'),
    baseline?[]:[{project_id:'site1446',status:'queued'}]);
  console.error('PASS',total,'sites,',added,'new',loseReceipt?'(lost receipt)':'');
}
assert.equal(unexpected,0);

// Exercise the real approval handoff against an intercepted CRM and isolated REST.
const encode = (value:string)=>new TextEncoder().encode(value);
const raw = await crypto.subtle.digest('SHA-256',encode(env.MAILBOX_ENCRYPTION_KEY));
const key = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encode('fixture'));
await table('outreach_mailbox_state','POST',{mailbox_email:sender,connected_by:actor,connected_at:stamp,
  is_active:true,refresh_token_iv:btoa(String.fromCharCode(...iv)),
  refresh_token_ciphertext:btoa(String.fromCharCode(...new Uint8Array(encrypted)))});
const revision=new Date().toISOString();
const [lead]=await table('outreach_leads?project_id=eq.site1446&status=eq.queued','PATCH',{
  sender_email:sender,status:'approved',approved_by:actor,approved_at:revision,updated_by:actor,
  updated_at:revision,follow_up_enabled:true,
});
assert.equal(lead.recipient_email,'buyer1446@example.test');
const approval={lead_id:lead.id,revision:lead.updated_at,approval:await approvalDigest(lead)};
const sync=()=>handlers[2](new Request(api,{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify(approval)}));
let body=JSON.stringify({...approval,mode:'initial',follow_up:true});
const send=()=>handlers[1](new Request(api,{method:'POST',headers:{Authorization:'Bearer fixture'},body}));
await table('ccs_projects?project_id=eq.site1446','PATCH',{marker_email:'replacement@example.test'});
const stale=await sync();
assert.equal(stale.status,409);
assert.match((await stale.json()).error,/current site contact/);
assert.equal((await send()).status,409);
assert.equal(submissions,0);
assert.equal(unexpected,0);
await table('ccs_projects?project_id=eq.site1446','PATCH',{marker_email:lead.recipient_email});
console.error('PASS changed site contact held before CRM and delivery');
assert.deepEqual(crmWrites,[]);
const handoff=await sync();
const receipt=await handoff.json();
assert.equal(handoff.status,200,JSON.stringify(receipt));
const [linked]=await table('outreach_leads?id=eq.'+lead.id);
assert.equal(receipt.revision,linked.updated_at);
assert.equal(receipt.attio_record_id,'fictional');
assert.equal(linked.attio_record_id,receipt.attio_record_id);
assert.equal(linked.attio_project_record_id,receipt.attio_record_id);
assert.equal(linked.attio_sync_error,null);
assert.equal((await sync()).status,409);
assert.deepEqual(crmWrites,['companies','people','projects']);
body=JSON.stringify({...approval,mode:'initial',follow_up:true,revision:receipt.revision,attio_record_id:'other'});
assert.equal((await (await send()).json()).attio_blocked,true);
body=JSON.stringify({...approval,mode:'initial',follow_up:true,revision:receipt.revision,attio_record_id:receipt.attio_record_id});
console.error('PASS exact CRM link persisted, stale approval and wrong receipt held');
const mailboxPath='outreach_mailbox_state?mailbox_email=eq.'+encodeURIComponent(sender);
const heldTracking=async (response:Response,expected:number)=>{
  assert.equal(response.status,409);
  assert.equal((await response.json()).reply_tracking_blocked,true);
  assert.equal(submissions,expected);
};
await heldTracking(await send(),0);
await table(mailboxPath,'PATCH',{gmail_history_id:'123',watch_expiration:new Date(Date.now()+3600000).toISOString()});
profileHistory='125';
await heldTracking(await send(),0);
assert.equal((await table('outreach_leads?id=eq.'+lead.id))[0].status,'approved');
profileHistory='123';
console.error('PASS untracked and unread mail stopped before claim');
const first=await send();
const outcome=await first.json();
assert.equal(first.status,200,JSON.stringify(outcome));
assert.equal(outcome.gmail_message_id,'fixture-receipt');
const [savedSend]=await table('outreach_leads?id=eq.'+lead.id);
assert.equal(outcome.sent_at,savedSend.sent_at);
assert.equal(outcome.revision,savedSend.updated_at);
assert(Date.parse(outcome.sent_at)<=Date.now());
assert.equal((await send()).status,409);
assert.equal(submissions,1);
assert.equal(unexpected,0);
assert.deepEqual(await table('outreach_communications?select=outreach_lead_id,provider_message_id'),
  [{outreach_lead_id:lead.id,provider_message_id:'fixture-receipt'}]);
console.error('PASS one simulated submission, one stored receipt, replay held');

// Make the previous contact old enough to follow up. A missing receipt
// must leave a hold, not another sent row or a retryable job.
assert(Date.parse(outcome.next_follow_up_at)>Date.now());
console.log(JSON.stringify({advance:true}));
const [due]=await table('outreach_leads?id=eq.'+lead.id);
const follow=()=>handlers[1](new Request(api,{method:'POST',headers:{'x-sitefinder-cron-secret':'dispatch-only'},
  body:JSON.stringify({mode:'followup',lead_id:due.id,revision:due.updated_at,step:0})}));
const schedule=()=>handlers[3](new Request(api,{method:'POST',headers:{'x-sitefinder-cron-secret':'schedule-only'}}));
await table('outreach_leads?id=eq.'+lead.id,'PATCH',{attio_record_id:'other',attio_project_record_id:'other'});
const changed=await (await schedule()).json();
assert.deepEqual([changed.due,changed.held,changed.attempted],[22,22,0]);
assert.equal(submissions,1);
await table('outreach_leads?id=eq.'+lead.id,'PATCH',{attio_record_id:'fictional',attio_project_record_id:'fictional'});
console.error('PASS a different CRM project cannot inherit the scheduled follow-up');
profileHistory='125';
await heldTracking(await follow(),1);
assert.equal((await table('outreach_leads?id=eq.'+lead.id))[0].updated_at,due.updated_at);
profileHistory='124';
console.error('PASS follow-up held for unread mail; retry fixture contains only the known sent copy');
const missing=await schedule();
const hold=await missing.json();
assert.equal(missing.status,502,JSON.stringify(hold));
assert.deepEqual([hold.due,hold.held,hold.attempted,hold.reconciliationRequired],[22,21,1,1],JSON.stringify(hold));
const after=await (await schedule()).json();
assert.deepEqual([after.due,after.held,after.attempted],[21,21,0]);
assert.equal((await follow()).status,409);
assert.equal(submissions,2);
assert.equal((await table(mailboxPath))[0].gmail_history_id,'123');
assert.equal(unexpected,0);
assert.deepEqual(await table('outreach_leads?select=status&id=eq.'+lead.id),[{status:'reconciliation_required'}]);
console.error('PASS follow-up without receipt held for review, replay blocked');

// A late opt-out must still be captured while submission is ambiguous.
// Leave the held thread and the old cursor intact, even on push replay.
lateOptOut=true;
profileHistory='125';
await table(mailboxPath,'PATCH',{watch_expiration:stamp,last_error:'Simulated expired watch'});
delete env.SITEFINDER_LEGACY_DELIVERY;
delete env.SITEFINDER_LEGACY_DELIVERY_OPERATORS;
const notification=JSON.stringify({message:{data:btoa(JSON.stringify({emailAddress:sender,historyId:profileHistory}))}});
for(let delivery=0;delivery<2;delivery++){
  const response=await handlers[4](new Request(api+'?token=webhook-only',{method:'POST',body:notification}));
  const result=await response.json();
  assert.equal(response.status,409,JSON.stringify(result));
  assert.deepEqual([result.held,result.processed],[1,0]);
  assert.deepEqual(await table('outreach_suppressions?select=email,source'),
    [{email:lead.recipient_email,source:'gmail-reply'}]);
  assert.equal((await table(mailboxPath))[0].gmail_history_id,'123');
  assert.deepEqual(await table('outreach_leads?select=status&id=eq.'+lead.id),[{status:'reconciliation_required'}]);
}
assert.equal(submissions,2);
assert.equal(unexpected,0);
console.error('PASS late opt-out and replay preserved on an expired watch without clearing the pending send');
