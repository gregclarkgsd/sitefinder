// Synthetic fresh-process readback for team-settings-release.test.js.
// All Auth and project requests terminate in this process.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {loadRoutes} from './local-api.mjs';
import {loadProjectFeed} from '../../../src/projectSession.js';
import {prepareTeamProposal} from '../../../src/teamProposal.js';
import {londonDay} from '../../../src/projectInbox.js';
import {openWorkspaceSession} from '../../../mcp/workspace-session.js';

const raw=readFileSync(0,'utf8');
const teams=[1,2].map(n=>'20000000-0000-4000-8000-00000000000'+n);
const origin='https://first.test';
const server=createServer().listen(0,'127.0.0.1');
await once(server,'listening');
const port=String(server.address().port);
const base='http://127.0.0.1:'+port;
const local=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
  const url=new URL(input.url??input);
  if (url.origin===base) return local(input,{...init,redirect:'error'});
  assert.equal(url.origin,origin);
  assert.equal(init?.method??'GET','GET');
  const auth=new Headers(init?.headers??input.headers).get('authorization');
  assert.ok(['Bearer owner','Bearer colleague'].includes(auth));
  const admin=auth==='Bearer owner';
  if(url.pathname==='/auth/v1/user')
    return Response.json({id:'10000000-0000-4000-8000-00000000000'+(admin?'1':'2'),is_anonymous:false});
  const team=teams.find(id=>url.searchParams.get(url.pathname==='/rest/v1/tenants'?'id':'tenant_id')==='eq.'+id);
  assert.ok(team);
  const data=rows=>Response.json(rows.map(row=>({...row,tenant_id:team})),
    {headers:{'Content-Range':rows.length?'0-'+(rows.length-1)+'/'+rows.length:'*/0'}});
  switch(url.pathname){
    case '/rest/v1/tenant_members':return data([{role:admin?'admin':'viewer'}]);
    case '/rest/v1/tenants':return data([{id:team,name:team===teams[0]?'Alder':'Birch'}]);
    case '/rest/v1/ccs_projects':return data([]);
    default:throw Error('Unknown local fixture read');
  }
};
try {
  const app=await loadRoutes({
    PORT:port,SITEFINDER_ACCESS_MODE:'workspace',
    SITEFINDER_LOOPBACK:'enabled',SITEFINDER_URL:base,VITE_SUPABASE_URL:origin,
    VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',SITEFINDER_SHORTLIST_VIEWS:raw,
  });
  server.on('request',app);
  const results=[];
  for(const id of teams) {
    const headers=token=>({Authorization:'Bearer '+token,'X-SiteFinder-Workspace':id});
    const read=(workspace,action,signal)=>{
      assert.equal(workspace,id);
      assert.equal(action,'projects');
      return fetch(base+'/api/projects',{headers:headers('owner'),signal});
    };
    const admin=await loadProjectFeed(await read(id,'projects'));
    const viewer=await loadProjectFeed(await fetch(base+'/api/projects',{headers:headers('colleague')}));
    assert.equal(admin.role,'admin');
    assert.equal(viewer.role,'viewer');
    assert.equal(viewer.settingsVersion,undefined);
    assert.deepEqual(viewer.shortlistProfile,admin.shortlistProfile);
    assert.equal(viewer.shortlistProfile.workspace_id,id);
    for(const [token,feed] of [['owner',admin],['colleague',viewer]]){
      const access=await (await fetch(base+'/api/workspace/access',{headers:headers(token)})).json();
      assert.equal(access.workspace,id);
      assert.equal(access.role,feed.role);
      assert.equal(access.settingsVersion,feed.settingsVersion);
      assert.equal(access.profileDigest,feed.profileDigest);
    }
    const current=admin.shortlistProfile;
    const proposal=id===teams[0] && !current.morning ? await prepareTeamProposal({
      id,read,projects:admin.projects,version:admin.settingsVersion,
      signal:AbortSignal.timeout(5000),today:londonDay(Date.now()),
      current:{morning:null,focus:null},
      draft:{morning:{order:['discovery','tasks','tenders'],task_source:'not_configured'},
        focus:{locations:['Southwark'],project_types:[],contractor_ids:[],time_zone:'Europe/London',
          crm:'not_configured',mail:'not_configured',packages:[{trade:'Painting',roles:['Estimator']}]}},
    }):null;
    const client=new Client({name:'profile-check',version:'1'});
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{
        requestInit:{headers:headers('colleague')},
      }));
      const session=await openWorkspaceSession(client,id);
      assert.equal(session.identity.role,'viewer');
      assert.deepEqual(session.identity.workspace_morning,current.morning);
      assert.deepEqual(session.identity.workspace_focus,current.focus);
      await session.confirmRole();
    } finally {await client.close()}
    results.push({profile:current,proposal,version:admin.settingsVersion,digest:viewer.profileDigest});
  }
  console.log(JSON.stringify(results));
} finally {
  globalThis.fetch=local;
  server.close();
  server.closeAllConnections();
}
