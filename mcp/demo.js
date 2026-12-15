#!/usr/bin/env node
// Explicit offline entry point. Never fall back to an installed connection.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { checkWorkspaceAgent } from './agent-readiness.js';
import { demoWorkspace } from './demo-workspace.js';
import { assignmentLabels, quoteAwardLabels, londonDay } from '../src/projectInbox.js';
import { preparePrivateDay } from './prepare-day.js';

// Fixed fictional rows only. Never accept a task list in process arguments.
function formatTaskList(name,role,selection) {
  const lines=[
    '# '+name+' · Fictional task list',
    '',selection.day+' · '+selection.time_zone+' · '+role,
    '', 'These rows are examples. Check the original task list and agreed callbacks. No contact authorised.','',
  ];
  const deadlines={today:'Due today',later:'Later',undated:'No deadline',overdue:'Overdue'};
  const promises={today:'Callback today',future:'Wait until',past:'Check callback outcome',window:'Confirm callback window'};
  for (const r of selection.rows) {
    const p=r.project;
    const other=r.overlap?.first_callback;
    const facts=[deadlines[r.deadline],r.due,r.callback && promises[r.callback],r.promised,r.reference,
      p?.name,r.link==='unresolved' && 'No verified match',
      p?.contact,p?.queued && 'In queue',p && assignmentLabels[p.assignment],
      p?.project_task_check && (p.project_task_check==='open'?'Open project task':'Check task status'),
      r.repeated && 'Repeated site.',
      other && 'Row '+other.row+' lists a callback '+(other.day ?? 'window')+'.',
      r.repeated && 'Check whether this is the same buyer before following up.'];
    lines.push(r.row+'. '+facts.filter(Boolean).join(' · '));
  }
  return lines.join('\n');
}

function formatBrief(name,role,day) {
  const {review}=day.morning;
  const lines=[
    '# '+name+' · Fictional morning brief',
    '',review.london_day+' · '+role+' · Offline demo · Internal review only',
    '',review.captured_at
      ? 'Source captured '+review.captured_at+(londonDay(review.captured_at)===review.london_day?'':' · No capture today')
      : 'Source capture unconfirmed',
    '', 'New projects · '+(review.new_projects?.total ?? 'Unknown')+
      (review.new_since==='review' ? ' · Changed since last review · ' : ' · Updated in the same period · ')+
      ((review.updated_since_review ?? review.updated_in_period)?.total ?? 'Unknown')+' · Contact checks · '+review.review.total,
    ...(review.do_not_contact.total ? ['','**Do not contact** · '+
      review.do_not_contact.examples.map(p=>p.project+' (CCS '+p.site_id+')').join(', ')] : []),
    '', 'No external tasks, mail or tender board were read. No contact or changes authorised.',
  ];
  function show(rows) {
    for (const p of rows) {
      const checks=[
        p.needs_review && 'Hold',p.contact,p.queued && 'Check queue',
        ['pricing','different','same','pending'].includes(p.quote_award) && quoteAwardLabels[p.quote_award],
        p.tender_bidder_check?.label,
        assignmentLabels[p.tracking_assignee] ?? assignmentLabels.unknown,
        p.site_check_needed && 'Check site',p.package_hold && 'Check package',
      ].filter(Boolean);
      const timing=p.reasons?.map(r=>r.label+' '+r.day).join(' / ') ??
        (p.quote_timing==='No date'?'Check date':'First seen '+p.first_seen_at);
      lines.push('- **'+p.project+'** · '+p.contractor+' · CCS '+p.site_id+
        ' · '+(p.day && p.day<review.london_day?'Overdue · ':'')+timing+
        ' · '+checks.join(' · '));
    }
  }
  for (const section of day.sections) {
    if (section.name==='tasks') {
      lines.push('','## Tasks · '+section.sitefinder.total+' team review'+(section.sitefinder.total===1?'':'s'),'',
        section.source==='not_configured'?'No CRM task list configured. Check team records.':
          'External task list unavailable. Check assignments and callbacks first.','');
      show(section.sitefinder.examples);
    } else if (section.name==='tenders') {
      lines.push('','## Tenders · '+section.due.total+' due · '+section.undated.total+' undated','',
        ...(section.award_checks?.total ? ['Check the winning contractor and package buyer before chasing a different bidder. The package outcome remains unknown.',''] : []));
      show([...section.due.examples,...section.undated.examples]);
    } else if (section.discovery_unavailable) {
      lines.push('','## New work unavailable','', 'Check import history for '+section.import_checks.total+' projects.');
    } else {
      lines.push('','## New work · '+section.new_work.register_total+' to research','',
        review.new_since==='review'?'Since the saved review.':'Last '+review.new_since+' UK calendar days.',
        'Verify buyer, team activity and restrictions before planning a next step.','');
      show(section.new_work.research);
      const catchUp=section.catch_up;
      const checks=catchUp?.change_checks;
      if(checks){
        lines.push('','### Which changes to check first','',
          (catchUp.reviewed_through?'Since the saved review':'Last 30 UK calendar days')+
          ' · Change details available for '+checks.identified+' of '+catchUp.changes.total+
          ' older jobs. These may already appear under tasks or tenders.','');
        for(const row of checks.examples){
          const info=row.latest_source_change;
          const facts=[row.review_reason,row.review_due,info?.labels.join(', ') ?? 'Change details unavailable',
            row.needs_review && 'Hold',row.contact,row.queued && 'Check queue',
            assignmentLabels[row.tracking_assignee] ?? assignmentLabels.unknown].filter(Boolean);
          lines.push('- **'+row.project+'** · CCS '+row.site_id+' · '+facts.join(' · '),
            '  '+(info?.check ?? 'Compare the latest listing with your team records.'));
        }
      }
    }
  }
  return lines.join('\n');
}

async function local(mode,{server,target,name}) {
  const sdk=new Client({name:'sitefinder-offline-reader',version:'1.0.0'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await sdk.connect(left);
    const receipt=await checkWorkspaceAgent(sdk,target);
    if (mode==='--check') return JSON.stringify(receipt,null,2);
    const {workspace_id,role}=target;
    const source=await sdk.callTool({name:'get_workspace_context',arguments:{}});
    const identity=JSON.parse(source.content[0].text);
    if (!identity.offline_demo || identity.workspace_id!==workspace_id || identity.role!==role)
      throw Error('Unexpected demo workspace.');
    const state=identity.workspace_morning.task_source==='not_configured'?'not_configured':'unavailable';
    const {day,reviewTaskList}=await preparePrivateDay(sdk,{workspace_id,role},{state},{limit:10});
    if(mode==='--tasks') {
      const text='14/12/2026,17/12/2026,CCS 44\n-,window,CCS 46\n15/12/2026,,CCS 44\n-,,CCS 51\n-,,CCS 600';
      return formatTaskList(name,role,await reviewTaskList({workspace_id,role,text}));
    }
    return formatBrief(name,role,day);
  } finally {
    await sdk.close();
    await server.close();
  }
}

const [mode,team,role]=process.argv.slice(2);
if (process.argv.length!==5 || !['--check','--brief','--tasks','--stdio'].includes(mode) ||
    !['alder','birch'].includes(team) || !['admin','viewer'].includes(role)) {
  console.error('Use node mcp/demo.js [--check|--brief|--tasks|--stdio] [alder|birch] [admin|viewer]');
  process.exitCode=2;
} else {
  try {
    const demo=demoWorkspace(team,role);
    if (mode==='--stdio') await demo.server.connect(new StdioServerTransport());
    else console.log(await local(mode,demo));
  } catch {
    console.error('Offline demo unavailable. Restart with a fictional team and role.');
    process.exitCode=1;
  }
}
