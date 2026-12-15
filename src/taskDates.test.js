import test from 'node:test';
import assert from 'node:assert/strict';
import {readTaskDates,taskDateReview} from './taskDates.js';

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
