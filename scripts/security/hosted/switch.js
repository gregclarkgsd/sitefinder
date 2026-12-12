const result=document.querySelector('#result');
const role=document.querySelector('#role');
const buttons=document.querySelectorAll('button');
let revision=0;
let loginId='';
let expiry;

async function run({user,team}){
  const request=++revision;
  result.textContent='Checking access…';
  if(user){
    for(const button of buttons) button.disabled=true;
    role.textContent='Changing session…';
  }
  try{
    if(user){
      clearTimeout(expiry);
      const r=await fetch('./session/'+user,{method:'POST',cache:'no-store',headers:{'X-Fixture-Session':loginId}});
      if(!r.ok) throw Error();
      const data=await r.json();
      if(request!==revision) return;
      loginId=data.revision||'';
      if(loginId)expiry=setTimeout(()=>{
        revision++;
        role.textContent='Session expired';
        result.textContent='Sign in again';
      },Math.max(0,data.expiresAt*1000-Date.now()));
      role.textContent=data.user||'Signed out';
      result.textContent=data.user?'Choose a workspace.':'Signed out';
      return;
    }
    const [list,detail,file]=await Promise.all(['list','detail','file'].map(async kind=>{
      const r=await fetch('./read/'+team+'/'+kind,{cache:'no-store',headers:{'X-Fixture-Session':loginId}});
      if(!r.ok) throw Error();
      return r.json();
    }));
    if(request!==revision) return;
    if(list.projects.length!==1 || list.projects[0].Name!==detail.Name) throw Error();
    result.textContent=[list.projects[0].MainContractor,detail.Name+' · '+list.projects[0].LaId,'File: '+file.text].join(' | ');
  }catch{
    if(request===revision){
      result.textContent='Access unavailable';
      if(user) role.textContent='Session not confirmed';
    }
  }finally{
    if(user) for(const button of buttons) button.disabled=false;
  }
}
for(const button of buttons) button.addEventListener('click',()=>run(button.dataset));
addEventListener('pagehide',()=>{revision++;loginId='';clearTimeout(expiry);result.textContent='';role.textContent='Refresh session';});
