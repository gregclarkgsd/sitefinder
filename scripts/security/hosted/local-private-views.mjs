import assert from 'node:assert/strict';

// Called only by the network-disabled fixture. The third user is a member in
// the first workspace and a viewer in the second, for this isolated run only.
export async function verifyPrivateViews(base,client,accounts,previous) {
  const teams=[1,2].map(n=>'20000000-0000-4000-8000-00000000000'+n);
  const table='workspace_personal_views';
  const logins=accounts.map(()=>client());
  const tokens=[],readers=[],ids=[];
  async function request(i,t,status,change,origin=base) {
    const response=await fetch(base+'/api/workspace/my-views',{
      method:change?'PUT':'GET',redirect:'error',
      headers:{Authorization:'Bearer '+tokens[i],Origin:origin,
        'Content-Type':'application/json','X-SiteFinder-Workspace':teams[t]},
      body:JSON.stringify(change)
    });
    assert.equal(response.status,status);
    if(status===200) {
      assert.match(response.headers.get('cache-control'),/no-store/);
      const result=await response.json();
      assert.equal(result.workspace,teams[t]);
      assert.equal(result.role,i===2?'member':'admin');
      assert.deepEqual(Object.keys(result).sort(),['entries','revision','role','workspace']);
      return result;
    }
  }
  const filters={view:'All projects',range:false,query:'',contactFilter:'all',buyerFilter:'all',
    quoteFilter:null,comparison:'',sinceReview:false,since:'',untilSeen:'',firm:'',location:'',projectType:'',
    assignee:'',finish:'',awardFilter:'',tradeStart:'',subset:null};
  const list=i=>[{name:'Private '+i,filters:{...filters,query:['Mill','Hall','Quay'][i],
    ...(i===1 && {rolling:'last_week',range:true}),
    awardFilter:i===1?'check':'Tender',sorting:[{id:'packageStart',desc:i!==0},{id:'Name',desc:false}]}}];
  const initial=i=>({revision:null,entries:list(i)});
  try {
    for(const [i,db] of logins.entries()) {
      const {data,error}=await db.auth.signInWithPassword(accounts[i]);
      if(error || !data.session)throw Error();
      tokens.push(data.session.access_token);
      ids.push(data.user.id);
      readers.push(client(async()=>tokens[i]));
    }
    for(const [i,t] of [[0,0],[1,1],[2,0]]) {
      if(previous) {
        const restored=await request(i,t,200);
        assert.deepEqual(restored.entries,list(i));
        assert.notEqual(restored.revision,previous[i]);
        await request(i,t,409,{revision:previous[i],entries:[]});
        assert.deepEqual(await request(i,t,200),restored);
        continue;
      }
      assert.deepEqual((await request(i,t,200)).entries,[]);
      await request(i,t,400,{...initial(i),user_id:ids[0]});
      await request(i,t,403,initial(i),'https://unrelated.invalid');
      const first=await request(i,t,200,initial(i));
      await request(i,t,409,initial(i));
      const second=await request(i,t,200,{revision:first.revision,entries:list(i)});
      assert.notEqual(first.revision,second.revision);
      await request(i,t,409,{revision:first.revision,entries:[]});
      assert.deepEqual((await request(i,t,200)).entries,list(i));
    }
    console.log(previous?'PASS new sign-ins, exact recovered filters, old writes refused for all owners':
      'PASS personal views admin and member, origin, owner, first-save and update conflicts');
    await request(2,1,403);
    await request(2,1,403,initial(2));
    for(const [i,t] of [[0,0],[1,1],[2,0]]) {
      const db=readers[i];
      const own=await db.from(table).select('tenant_id,user_id,entries');
      assert.deepEqual(own.data,[{tenant_id:teams[t],user_id:ids[i],entries:list(i)}]);
      const foreign=await db.from(table).update({entries:[]}).neq('user_id',ids[i]).select();
      assert.deepEqual(foreign.data,[]);
      const denied=await db.from(table).insert({tenant_id:teams[1-t],workspace_role:'member',entries:list(i)});
      assert.equal(denied.status,403);
      const impersonate=await db.from(table).insert({tenant_id:teams[t],user_id:ids[(i+1)%3],workspace_role:'member',entries:[]});
      assert.equal(impersonate.status,403);
      const deniedRevision=await db.from(table).update({revision:ids[i]}).eq('tenant_id',teams[t]);
      assert.equal(deniedRevision.status,403);
    }
    console.log('PASS direct database reads and writes isolated by user, team and role');
  } finally {
    for(const db of logins)if((await db.auth.signOut({scope:'local'})).error)throw Error();
  }
  for(const reader of readers) {
    const expired=await reader.from(table).select('entries');
    assert.ok(expired.status===401 || (expired.status===200 && expired.data.length===0));
  }
  console.log('PASS old sessions reveal no saved views after sign-out');
}
