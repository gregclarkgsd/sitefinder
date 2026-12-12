// One synthetic login per fixture. Never fall through to another tab's identity.
import {randomUUID} from 'node:crypto';

const users=['Alder admin','Birch admin','Shared viewer'];
const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];

export function browserSession({client,accounts,origin,files=false}){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Expected loopback');
  let current,locked=false;
  async function close(){
    const active=current;
    current=null;
    if(active&&(await active.db.auth.signOut({scope:'local'})).error)throw Error('Logout failed');
  }
  async function login(mode,revision){
    if(locked)return {status:409};
    if(mode==='logout'&&current&&revision!==current.revision)return {status:409};
    const index=['alder','birch','viewer'].indexOf(mode);
    if(index<0&&mode!=='logout')return {status:400};
    locked=true;
    try{
      await close();
      if(mode==='logout')return {status:200,body:{user:null}};
      const db=client();
      const {data,error}=await db.auth.signInWithPassword(accounts[index]);
      if(error||!data.session)return {status:401};
      const {access_token:token,expires_at:expiresAt}=data.session;
      current={db,token,revision:randomUUID()};
      // Pin this login: an SDK read must not renew a short-lived bearer.
      const memberships=await client(async()=>token).from('tenants').select('id,name').order('name');
      if(memberships.error||!memberships.data?.length||!Number.isSafeInteger(expiresAt)
        ||memberships.data.some(t=>!teams.includes(t.id))){
        await close();
        return {status:403};
      }
      return {status:200,body:{user:users[index],workspaces:memberships.data,
        revision:current.revision,expiresAt}};
    }finally{locked=false}
  }
  async function read(revision,team,kind){
    const active=current;
    if(!active||locked||active.revision!==revision)return {status:401};
    const path=new Map([['projects','/api/projects'],['projects/42','/api/projects/42'],
      ['access','/api/workspace/access'],['file',files?'/api/workspace/file':null]]).get(kind);
    if(!teams.includes(team)||!path)return {status:400};
    const response=await fetch(origin+path,{headers:{Authorization:'Bearer '+active.token,
      'X-SiteFinder-Workspace':team},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!response.ok)return {status:[401,403].includes(response.status)?response.status:503};
    const body=await response.json();
    if(current!==active||locked)return {status:401};
    return {status:200,body};
  }
  return {close,login,read};
}
