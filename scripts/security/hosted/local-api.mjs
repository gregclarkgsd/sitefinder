import {createServer} from 'node:http';
import {once} from 'node:events';
import express from 'express';
import {stageURL} from './prepare.mjs';

export async function startApi(ref,key,setup,workspaceUI=false,history=false) {
  return listen(stageURL(ref),key,setup,true,workspaceUI,history);
}

// Run the read-only register against the two hosted fixtures, never a Render URL.
export function startCandidate(ref,key,revision,profiles=false) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('Expected candidate SHA');
  return listen(stageURL(ref),key,undefined,true,true,true,revision,profiles);
}

// No hosted project selector, privileged credentials or file bridge.
export function startExpiryApi(key,history=false) {
  return listen('http://127.0.0.1:57981',key,undefined,false,false,history);
}

// One operator process, one route stack. The caller owns the listener.
export async function loadRoutes(settings) {
  const original=express.application.listen;
  const env=process.env;
  let app;
  try {
    express.application.listen=function(){app=this;};
    process.env=settings;
    await import('../../../server.js');
    if(!app)throw Error('Expected a fresh workspace process');
    return app;
  } finally {
    express.application.listen=original;
    process.env=env;
  }
}

async function listen(url,key,setup,files,workspaceUI=false,history=false,revision,profiles=false) {
  let server;
  // Use the same route stack as production, bound to loopback only.
  try {
    server=createServer();
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const port=server.address().port;
    const settings={SITEFINDER_ACCESS_MODE:'workspace',VITE_SUPABASE_URL:url,
      VITE_SUPABASE_PUBLISHABLE_KEY:key,PORT:String(port)};
    if(files) Object.assign(settings,{SITEFINDER_WORKSPACE_FILES:'synthetic',SITEFINDER_LOOPBACK:'enabled'});
    if(workspaceUI) Object.assign(settings, {
      SITEFINDER_WORKSPACE_UI:'enabled',SITEFINDER_LOOPBACK:'enabled',SITEFINDER_URL:'http://127.0.0.1:'+port
    });
    if(history)settings.SITEFINDER_WORKSPACE_HISTORY='enabled';
    if(revision) Object.assign(settings,{
      SITEFINDER_STAGING_REVISION:revision,SITEFINDER_WORKSPACE_IMPORTS:'enabled',
      SITEFINDER_STAGING_CATCHUP:'read-only'
    });
    if(profiles){
      const {profileVersion,stagingProfiles}=await import('../../../deploy/staging-profiles.mjs');
      const preset=stagingProfiles();
      if(!revision || preset.origin!==url)throw Error('Unexpected staging profile target');
      settings.SITEFINDER_STAGING_PROFILES=profileVersion;
      settings.SITEFINDER_SHORTLIST_VIEWS=JSON.stringify(preset);
    }
    if(history&&!files)settings.SITEFINDER_WORKSPACE_NOTES='enabled';
    if(history&&!files && ['--workspace','--private-views'].includes(process.argv[2]) && url==='http://127.0.0.1:57981')
      settings.SITEFINDER_LOCAL_REGISTER_VIEWS='enabled';
    if(history&&!files)settings.SITEFINDER_SYNTHETIC_PACKAGES='enabled';
    if(history && !files && url==='http://127.0.0.1:57981') {
      settings.SITEFINDER_SHORTLIST_VIEWS=JSON.stringify({origin:url,workspaces:[
        {workspace_id:'20000000-0000-4000-8000-000000000001',views:[
          {name:'West locations',new_since:'7',priorities:[{location:'Camden',points:2},{client_id:'10',points:5}]}],
          focus:{locations:['North'],project_types:[],contractor_ids:[],time_zone:'Europe/London',
            research_companies:['Fictional Firm 0'],
            channels:{phone:'owner_review',personal_email:'manager_review',campaign:'disabled'},
            qualification:{before_invitation:'existing_lead',value_rule:'private_minimum',reviewer:'manager'},
            packages:[{trade:'Flooring',roles:['Estimator']}],crm:'external',mail:'external'},
          morning:{order:['tasks','tenders','discovery'],task_source:'external'}},
        {workspace_id:'20000000-0000-4000-8000-000000000002',views:[
          {name:'East locations',new_since:'7',priorities:[{location:'Camden',points:8},{client_id:'10',points:3}]}],
          focus:{locations:['East'],project_types:[],contractor_ids:[],time_zone:'Europe/Dublin',
            research_companies:['Fictional Firm 1'],
            channels:{phone:'manager_review',personal_email:'disabled',campaign:'unknown'},
            qualification:{before_invitation:'watch',value_rule:'none',reviewer:'account_owner'},
            packages:[{trade:'Groundworks',roles:['Project manager']}],crm:'not_configured',mail:'not_configured'},
          morning:{order:['discovery','tenders','tasks'],task_source:'not_configured'}},
      ]});
    }
    const app=await loadRoutes(settings);
    const base='http://127.0.0.1:'+port;
    const wrapper=express();
    wrapper.disable('x-powered-by');
    if(workspaceUI) {
      wrapper.use((req,res,next)=>req.get('host')===new URL(base).host?next():res.sendStatus(403));
    }
    if(setup) setup(wrapper,base);
    wrapper.use(app);
    server.on('request',wrapper);
    return {server,base};
  } catch (error) {
    server?.close();
    throw error;
  }
}
