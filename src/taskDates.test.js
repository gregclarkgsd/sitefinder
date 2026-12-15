import test from 'node:test';
import assert from 'node:assert/strict';
import {readTaskDates,taskDateReview,taskProjectRows} from './taskDates.js';
import {demoRegister} from './demoRegister.js';
import {taskProjectContext} from '../mcp/bd-brief.js';
import {assignmentStatus} from './projectInbox.js';

test('browser and agent share project and ownership checks with and without a CRM',()=>{
  for (const workspace of ['alder','birch']) for (const role of ['admin','viewer']) {
    const {projects}=demoRegister(workspace,role);
    const keys=['44','46','51','600','44'];
    const manual=taskProjectRows(readTaskDates(keys.map(k=>'-,,CCS '+k).join('\n')).rows,projects);
    const agent=taskProjectContext({projects,workspace},keys);
    assert.deepEqual(agent.results.map(r=>r.matched?[r.project,r.contact,r.tracking_assignee]:null),
      manual.map(({project:p})=>p?[p.Name,p.Contact.label,assignmentStatus(p)]:null));
    for (const Id of ['site44','044','44','Site44',' 44']) {
      const conflicted=[...projects,{...projects[0],Id}];
      assert.throws(()=>taskProjectContext({projects:conflicted,workspace},keys),/Conflicting site/);
      assert.equal(taskProjectRows([{reference:'CCS 44'}],conflicted)[0].project,null);
    }
  }
});

test('same-site callbacks stay visible outside a filter without inheriting another buyer’s date',()=>{
  const {rows}=readTaskDates('15/12/2026,,CCS 44\n-,window,CCS 46\n-,17/12/2026,CCS 44\n-\n-,window,CCS 44\n-,17/12/2026,CCS 44');
  const links=taskProjectRows(rows,[]);
  assert.deepEqual(links.map(l=>l.overlap),[
    {other_rows:3,callback_count:3,first_callback:{row:3,day:'2026-12-17'}},null,
    {other_rows:3,callback_count:2,first_callback:{row:5,day:null}},null,
    {other_rows:3,callback_count:2,first_callback:{row:3,day:'2026-12-17'}},
    {other_rows:3,callback_count:2,first_callback:{row:3,day:'2026-12-17'}},
  ]);
  assert.equal(rows[0].callback,null);
  assert.ok(links.every(l=>l.project===null));
  const shorter=taskProjectRows(rows.slice(0,3),[]);
  assert.deepEqual(shorter[2].overlap,{other_rows:1,callback_count:0,first_callback:null});
  assert.equal(taskProjectRows(rows.slice(0,1),[])[0].overlap,null);
});

test('optional third column takes only an explicit, exact CCS reference and keeps source positions',()=>{
  const ref='CCS 9007199254740993';
  const list=readTaskDates('1/2/2026\t\t'+ref+'\r\n-, window, CCS 44\r\n-,15/2/2026,\r\n');
  assert.deepEqual(list,{invalid:null,rows:[
    {due:'2026-02-01',callback:null,reference:ref},
    {due:null,callback:{window:true},reference:'CCS 44'},
    {due:null,callback:{day:'2026-02-15'}},
  ]});
  for (const bad of ['44','CCS 044','site44','CCS 0','CCS 4.4','CCS '+'5'.repeat(65),
    'CCS 44,','CCS 44@example.test','+441234567890','=CCS 44','CCS 44 and 45']) {
    assert.deepEqual(readTaskDates('-,window,CCS 44\n-,,'+bad),{invalid:2,rows:[]});
  }
});

test('manual task references keep repeats and holds within the current authorised register only',()=>{
  const {rows}=readTaskDates('-,window,CCS 44\n-\n-,,CCS 51\n-,1/1/2027,CCS 44\n-,,CCS 600');
  const projects=id=>demoRegister(id,'viewer').projects;
  const alder=taskProjectRows(rows,projects('alder'));
  const birch=taskProjectRows(rows,projects('birch'));
  assert.deepEqual(alder.map(r=>r.project?.Name),['Foundry Court',undefined,'Market Yard','Foundry Court',undefined]);
  assert.deepEqual(birch.map(r=>r.project?.Name),['Victoria Mills',undefined,undefined,'Victoria Mills',undefined]);
  assert.equal(alder[2].project.Contact.label,'Do not contact');
  assert.deepEqual(alder.map(r=>r.repeated),[true,false,false,true,false]);
  const current=alder[0].project;
  for (const other of [current,{...current,Id:'site44'},{...current,Id:'044'},
    {...current,Id:'44',Contact:{referenceConflict:true,label:'Check project reference'}}]) {
    assert.equal(taskProjectRows(rows,[current,other])[0].project,null);
    assert.equal(taskProjectRows(rows,[other,current])[0].project,null);
  }
  for (const Contact of [null,{label:'History unavailable'},{referenceConflict:true,label:'Call logged'}]) {
    assert.equal(taskProjectRows(rows,[{...current,Contact}])[0].project,null);
  }
});

test('a column of open tasks preserves blank deadlines, repeat dates and callback windows',()=>{
  const {rows,invalid}=readTaskDates('29/2/2028\t1/3/2028\r\n-\tWINDOW\r\n2028-02-29\t\r\n\t29/02/2028\r\n-\r\n');
  assert.equal(invalid,null);
  assert.deepEqual(rows,[
    {due:'2028-02-29',callback:{day:'2028-03-01'}},
    {due:null,callback:{window:true}},
    {due:'2028-02-29',callback:null},
    {due:null,callback:{day:'2028-02-29'}},
    {due:null,callback:null},
  ]);
  assert.deepEqual(readTaskDates('29/02/2028, 01/03/2028').rows,[rows[0]]);
  const review=day=>rows.map(row=>taskDateReview(day,row.due,row.callback));
  assert.deepEqual(review('2028-02-29'),[
    {deadline:'today',callback:'future'},{deadline:'undated',callback:'window'},
    {deadline:'today',callback:null},{deadline:'undated',callback:'today'},
    {deadline:'undated',callback:null},
  ]);
  assert.deepEqual(review('2028-03-01')[0],{deadline:'overdue',callback:'today'});
  assert.deepEqual(review('2028-03-01')[3],{deadline:'undated',callback:'past'});
});

test('one invalid cell rejects the whole list without echoing names, text, formulas or dates',()=>{
  for (const line of ['','\t',',','1/1/26','2026-02-29','29/2/2027','12/15/2026','2026-03-02T00:00:00Z',
    '2026-01-01,31/11/2026','buyer@example.test','window','2026-03-01\t-\t-','1/3/2026,=SUM(A1)','1/3/2026,sometime']){
    assert.deepEqual(readTaskDates('1/1/2026\n'+line+'\n2/1/2026'),{invalid:2,rows:[]});
  }
  assert.throws(()=>taskDateReview('2026-03-01','2026-02-29',null));
  assert.throws(()=>taskDateReview('2026-02-29',null,null));
});
