import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {watchRegister} from './workspaceRegister.js';

function browser() {
  const page=new EventTarget();
  const doc=new EventTarget();
  const timers=new Map();
  page.navigator={onLine:true};
  page.setTimeout=(callback,ms)=>{timers.set(callback,ms);return callback};
  page.clearTimeout=callback=>timers.delete(callback);
  function tick(ms) {
    const callback=[...timers.keys()].find(fn=>timers.get(fn)===ms);
    assert.ok(callback,'expected timer '+ms);
    timers.delete(callback);
    return callback();
  }
  return {page,doc,timers,tick};
}

for(const id of ['Alder','Birch']) {
  const projects=[{Id:'42',Name:id}];
  test(id+': a short register or an import error clears the view without an automatic retry',async()=>{
    const env=browser();
    const complete={workspace:id,role:'admin',total:1,coverage:{projects:1},projects};
    let visible,warning,response=()=>Response.json(complete);
    const stop=watchRegister({...env,id,requireRole:true,recover:true,read:async()=>response(),
      reset:(failed,retrying,incomplete)=>{visible=null;warning={failed,retrying,incomplete}},
      show:rows=>visible=rows});
    await flush();
    for(const failure of [()=>Response.json({...complete,projects:[]}),()=>new Response(null,{status:422})]){
      assert.deepEqual(visible,projects);
      response=failure;
      env.doc.dispatchEvent(new Event('visibilitychange'));
      await flush();
      assert.equal(visible,null);
      assert.deepEqual(warning,{failed:true,retrying:false,incomplete:true});
      assert.equal(env.timers.size,0);
      response=()=>Response.json(complete);
      env.doc.dispatchEvent(new Event('visibilitychange'));
      await flush();
      assert.deepEqual(visible,projects);
      assert.equal(warning.incomplete,false);
    }
    stop();
  });
  test(id+': a stalled register cannot show rows after its access window ends',async()=>{
    const env=browser();
    let pending,failed=false,visible=null;
    const stop=watchRegister({...env,id,reset:denied=>{failed=denied;visible=null},show:rows=>visible=rows,
      read:()=>new Promise(resolve=>{pending=resolve})});
    env.tick(20_000);
    pending(Response.json({projects}));
    await flush();
    assert.equal(failed,true);
    assert.equal(visible,null);
    assert.equal(env.timers.size,0);
    stop();
  });
  test(id+': reconnect and page restore fetch new rows; late and unmounted results are ignored',async()=>{
    const env=browser();
    const calls=[];
    const shown=[];
    const stop=watchRegister({...env,id,reset:()=>shown.length=0,show:rows=>shown.push(...rows),
      read:(team,path,signal)=>new Promise(resolve=>calls.push({team,path,signal,resolve}))});
    env.page.dispatchEvent(new Event('offline'));
    assert.equal(calls[0].signal.aborted,true);
    env.page.dispatchEvent(new Event('online'));
    calls[1].resolve(Response.json({projects}));
    calls[0].resolve(Response.json({projects:[{Name:'old'}]}));
    await flush();
    assert.deepEqual(shown,projects);
    env.doc.hidden=true;
    env.doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(shown,[]);
    assert.equal(env.timers.size,0);
    env.doc.hidden=false;
    env.doc.dispatchEvent(new Event('visibilitychange'));
    env.page.dispatchEvent(new Event('pagehide'));
    env.page.dispatchEvent(new Event('pageshow'));
    assert.equal(calls[2].signal.aborted,true);
    stop();
    calls[3].resolve(Response.json({projects}));
    env.page.dispatchEvent(new Event('online'));
    await flush();
    assert.deepEqual(shown,[]);
    assert.equal(calls.length,4);
    assert.ok(calls.every(c=>c.team===id&&c.path==='projects'&&c.signal.aborted));
    assert.equal(env.timers.size,0);
  });

  test(id+': loss of access, wrong workspace, expired login or timeout clears the register',async()=>{
    for(const failure of [401,403,503,'swapped','timeout']) {
      const env=browser();
      let visible,failed,resolvePending,checks=0;
      const stop=watchRegister({...env,id,reset:denied=>{visible=null;failed=denied},show:rows=>visible=rows,
        read:async(team,path)=>{
          assert.equal(team,id);
          if(path==='projects')return Response.json({projects});
          assert.equal(path,'access');
          if(++checks===1)return Response.json({workspace:id});
          if(failure==='timeout')return new Promise(resolve=>{resolvePending=resolve});
          if(failure==='swapped')return Response.json({workspace:'another'});
          return new Response(null,{status:failure});
        }});
      await flush();
      await env.tick(30_000);
      assert.deepEqual(visible,projects);
      const pending=env.tick(30_000);
      if(failure==='timeout'){
        env.tick(10_000);
        resolvePending(Response.json({workspace:id}));
      }
      await pending;
      assert.equal(visible,null);
      assert.equal(failed,true);
      assert.equal(env.timers.size,0);
      stop();
    }
  });
}

test('a mismatched shortlist profile cannot render even when the register identity matches',async()=>{
  const env=browser();
  let shown=false,denied=false;
  const stop=watchRegister({...env,id:'Alder',requireRole:true,
    reset:failed=>{denied=failed},show:()=>{shown=true},
    read:async()=>Response.json({workspace:'Alder',role:'viewer',projects:[],total:0,coverage:{projects:0},
      shortlistProfile:{workspace_id:'Birch',views:[]}})});
  await flush();
  assert.equal(shown,false);
  assert.equal(denied,true);
  stop();
});

test('the register passes only its own validated morning plan and clears it on an invalid refresh',async()=>{
  for(const [id,morning] of [
    ['Alder',{task_source:'external',order:['tasks','tenders','discovery']}],
    ['Birch',{task_source:'not_configured',order:['discovery','tasks','tenders']}],
  ]) {
    const env=browser();
    let visible=null,denied=false;
    const profile={workspace_id:id,views:[],morning};
    let shortlistProfile=profile;
    const stop=watchRegister({...env,id,requireRole:true,
      show:(projects,receipt,role,views,plan)=>{visible={projects,role,views,plan}},
      reset:failed=>{visible=null;denied=failed},
      read:async()=>Response.json({workspace:id,role:'member',projects:[{Id:'42'}],total:1,coverage:{projects:1},shortlistProfile})});
    await flush();
    assert.deepEqual(visible,{projects:[{Id:'42'}],role:'member',views:[],plan:morning});
    for(const invalid of [
      {...profile,workspace_id:id==='Alder'?'Birch':'Alder'},
      {...profile,morning:{...morning,task_source:'private-provider'}},
      {...profile,morning:{...morning,owner:'private-user'}},
      {...profile,morning:{...morning,order:['tasks','tenders','tasks']}},
    ]) {
      env.page.dispatchEvent(new Event('pagehide'));
      assert.equal(visible,null);
      shortlistProfile=invalid;
      env.page.dispatchEvent(new Event('pageshow'));
      await flush();
      assert.equal(visible,null);
      assert.equal(denied,true);
      assert.equal(env.timers.size,0);
    }
    stop();
  }
});

test('a team settings change without an import invalidates the administrator preview',async()=>{
  const env=browser(), id='Alder',updates=[];
  let version='a'.repeat(64);
  const stop=watchRegister({...env,id,requireRole:true,reset:()=>{},show:()=>{},onUpdate:value=>updates.push(value),
    read:async()=>Response.json({workspace:id,role:'admin',projects:[],total:0,coverage:{projects:0},settingsVersion:version})});
  await flush();
  await env.tick(30_000);
  assert.deepEqual(updates,[]);
  version='b'.repeat(64);
  await env.tick(30_000);
  assert.deepEqual(updates,[true]);
  stop();
  assert.equal(env.timers.size,0);
});

test('the existing access check invalidates changed, removed and newly added team criteria for non-admins',async()=>{
  for (const role of ['viewer','member']) {
    for (const [before,after] of [[undefined,'a'],['a','b'],['b',undefined]]) {
      const env=browser(), updates=[];
      let profileDigest=before?.repeat(64);
      const stop=watchRegister({...env,id:'Birch',requireRole:true,reset:()=>{},onUpdate:changed=>updates.push(changed),
        show:(...args)=>assert.equal(args[6],undefined),
        read:async()=>Response.json({workspace:'Birch',role,projects:[],total:0,coverage:{projects:0},profileDigest})});
      await flush();
      await env.tick(30_000);
      assert.deepEqual(updates,[]);
      profileDigest=after?.repeat(64);
      await env.tick(30_000);
      assert.deepEqual(updates,[true]);
      stop();
      assert.equal(env.timers.size,0);
    }
  }
});
