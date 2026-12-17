// No HTTP transport, credentials, environment selection or provider calls.
// Browser edits stay in their originating tab. Every agent starts afresh.
import { demoDetail, demoRegister, demoResearch } from '../src/demoRegister.js';
import { buyerRole, londonDay, workspaceSitePattern } from '../src/projectInbox.js';
import { researchSignals } from '../src/companyResearch.js';
import { correspondencePractice, targetPosition } from '../src/teamFocus.js';
import { createSiteFinderMcpServer } from './sitefinder-mcp.js';

const teams=new Map([
  ['alder',{name:'Alder Finishes',id:'de000000-0000-4000-8000-000000000001'}],
  ['birch',{name:'Birch Roofing',id:'de000000-0000-4000-8000-000000000002'}],
]);

export function demoWorkspace(team,role) {
  const company=teams.get(team);
  if (!company || !['admin','viewer'].includes(role)) throw Error('Select a fictional team and role.');
  const now=Date.now();
  const today=londonDay(now);
  const feed=demoRegister(team,role,now);
  const workspace_id=company.id;
  feed.workspace=workspace_id;
  feed.shortlistProfile.workspace_id=workspace_id;
  const {focus,morning}=feed.shortlistProfile;
  const target={workspace_id,role,offline_demo:true};
  function current() {
    if (londonDay(Date.now())!==today) throw Error('New register day. Restart the demo.');
  }
  const client={
    workspace:true,workspaceId:workspace_id,
    identity(){
      current();
      return {workspace_id,workspace_name:'Offline demo · '+company.name,role,
        workspace_focus:focus,workspace_morning:morning};
    },
    listProjects(){
      current();
      return {...feed,total:feed.projects.length,updatedAt:feed.lastImport.importedAt,source:'fictional'};
    },
    getProject(id){
      current();
      const project=feed.projects.find(p=>p.Id===workspaceSitePattern.exec(id)?.[1]);
      if (!project) throw Error('No such project in this fictional workspace.');
      return {...demoDetail(project),contactChannels:focus.channels,correspondencePractice:correspondencePractice(focus)};
    },
    researchCoverage(){
      current();
      const results=demoResearch(team,now).map(row=>({
        company:row.company,domain:row.domain,role:buyerRole(row.title),
        ...targetPosition(row.title,focus),decision:row.decision,
        foundAt:row.foundAt+'T12:00:00Z',
        signals:researchSignals(row.comparison,row.emailStatus,row.kind),
      }));
      return {workspace_id,workspace_focus:focus,results};
    },
    health(){current();return {ok:true}},
  };
  return {target,name:company.name,server:createSiteFinderMcpServer({client,offlineDemo:true})};
}
