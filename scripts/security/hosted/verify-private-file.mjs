// Only from the network-disabled expiry runner. Real local Auth and PostgREST;
// replace Storage with a deterministic response and an in-flight logout hook.
import assert from 'node:assert/strict';
import {privateFixture} from '../../../deploy/supabase/functions/staging-private-file/handler.js';

const project='https://ezkqrrufvstfvbtrdjao.supabase.co';
const env=name=>({
  SUPABASE_URL:project,
  SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_fixture"}',
  SUPABASE_SECRET_KEYS:'{"default":"sb_secret_fixture"}',
})[name];

export async function fileCheck(token,team,status,beforeReply) {
  const req=new Request(project+'/functions/v1/staging-private-file',{
    headers:{authorization:'Bearer '+token,'X-SiteFinder-Workspace':team}
  });
  const expected=team.endsWith('1')?'Synthetic alpha':'Synthetic beta';
  let reads=0;
  const result=await privateFixture(req,env,async (url,init)=>{
    const {origin,pathname,search}=new URL(url);
    assert.equal(origin,project);
    assert.equal(init.redirect,'error');
    if(pathname==='/storage/v1/object/authenticated/sitefinder-phase-zero/'+team+'/fixture.txt'){
      reads++;
      assert.deepEqual(init.headers,{apikey:'sb_secret_fixture'});
      if(beforeReply)await beforeReply();
      return new Response(expected);
    }
    assert.ok(['/auth/v1/user','/rest/v1/tenant_members'].includes(pathname));
    assert.equal(init.headers.apikey,'sb_publishable_fixture');
    assert.equal(init.headers.Authorization,'Bearer '+token);
    return fetch('http://127.0.0.1:57981'+pathname+search,init);
  });
  assert.equal(result.status,status);
  assert.match(result.headers.get('cache-control'),/no-store/);
  assert.equal(await result.text(),status===200?expected:'');
  assert.equal(reads,status===200||beforeReply?1:0);
}
