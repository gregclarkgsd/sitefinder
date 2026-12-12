import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSession,loadProjectList,latestRequest} from './projectSession.js';

test('cloud projects never read or write saved IDs or notes in browser storage',()=>{
  let calls=0;
  const cloud=projectSession(true,()=>{calls++; throw Error('Browser storage access')});
  assert.deepEqual(cloud.restore('saved'),[]);
  assert.deepEqual(cloud.restore('notes'),{});
  cloud.save('saved',['site42']);
  cloud.save('notes',{site42:'Private'});
  assert.equal(calls,0);
});

test('local preview does not load or overwrite historic cloud keys',()=>{
  const data=new Map([['gsd-notes','{"site42":"Private"}'],['gsd-saved','["site42"]']]);
  const preview=projectSession(false,()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}));
  assert.deepEqual(preview.restore('saved'),[]);
  assert.deepEqual(preview.restore('notes'),{});
  preview.save('notes',{site42:'Preview'});
  assert.deepEqual(preview.restore('notes'),{site42:'Preview'});
  assert.equal(data.get('gsd-notes'),'{"site42":"Private"}');
  data.set('sitefinder-preview-saved','invalid');
  assert.deepEqual(preview.restore('saved'),[]);
});

test('unauthorised or malformed project lists are not valid empty feeds',async()=>{
  for (const response of [new Response(null,{status:403}),Response.json({}),Response.json({projects:{}})]) {
    await assert.rejects(loadProjectList(response));
  }
  assert.deepEqual(await loadProjectList(Response.json({projects:[]})),[]);
});

test('changing or closing a project cancels the previous detail request',()=>{
  const requests=latestRequest();
  const a=requests.start(),b=requests.start();
  assert.ok(a.aborted);
  assert.equal(b.aborted,false);
  requests.cancel();
  assert.ok(b.aborted);
});
