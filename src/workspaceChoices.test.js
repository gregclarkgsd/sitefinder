import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceChoices } from './workspaceChoices.js';

const first={id:'20000000-0000-4000-8000-000000000001',name:'Oak Build',slug:'oak-west'};
const second={...first,id:'20000000-0000-4000-8000-000000000002',slug:'oak-east'};
test('similar company names keep stable workspace codes and independent IDs in any order',()=>{
  for (const name of ['Oak Build','OAK BUILD',' oak   build ','Oak\u00a0Build','Oak\u200b Build','Ｏak Build']){
    const other={...second,name};
    for (const choices of [[first,other],[other,first]]) {
      const result=workspaceChoices(choices);
      assert.deepEqual(result,choices.map(({id,name,slug})=>({id,name,code:slug})));
    }
  }
  assert.deepEqual(workspaceChoices([]),[]);
  assert.deepEqual(workspaceChoices([{...first,private:'hidden'}]),[{id:first.id,name:first.name}]);
  assert.deepEqual(workspaceChoices([first,{...second,name:'Elm'}]),[
    {id:first.id,name:first.name},{id:second.id,name:'Elm'},
  ]);
});

test('ambiguous identities, invalid codes or invisible names suppress the entire picker',()=>{
  for (const bad of [null,{...second,id:first.id},{...second,slug:first.slug},
    ...[null,undefined,'','a--b','x-','x'.repeat(64),'public@example.test','X'].map(slug=>({...second,slug})),
    ...[' ','\u200b','\u202e',null].map(name=>({...second,name}))])
    assert.throws(()=>workspaceChoices([first,bad]),/Workspace list unavailable/);
  assert.throws(()=>workspaceChoices(null),/Workspace list unavailable/);
});
