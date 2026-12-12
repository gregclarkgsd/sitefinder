import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {createServer} from 'vite';

test('shared project components separate normal controls from read-only records',async t=>{
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,watch:null},
    appType:'custom',optimizeDeps:{noDiscovery:true}});
  t.after(()=>vite.close());
  const {ProjectDrawer,ProjectTable}=await vite.ssrLoadModule('/src/ProjectRecords.jsx');
  const {WorkspaceProjects}=await vite.ssrLoadModule('/src/WorkspaceProjects.jsx');
  const teams=[{id:'a',name:'Alder Finishes'},{id:'b',name:'Birch Roofing'}];
  const picker=render(h(WorkspaceProjects,{sessionKey:'viewer',workspaces:teams}));
  assert.match(picker,/Choose a workspace/);
  assert.doesNotMatch(picker,/<table|dialog/);
  const projects=[
    {Id:'42',Name:'Alder Mill',MainContractor:teams[0].name,LaId:'London'},
    {Id:'42',Name:'Birch Hall',MainContractor:teams[1].name,LaId:'Leeds'}
  ];
  for(const i of [0,1]) {
    const p=projects[i];
    const attioLink={attio_web_url:'https://example.test/linked'};
    const props={projects:[p],history:{},tracking:{},attioLinks:{42:attioLink},
      enrichment:{},notes:{42:'note'},saved:new Set(['42'])};
    const drawer={selected:p,attioLink,detail:{...p,SiteManagerPhone:'0123',MarkerEmail:'buyer@example.test'}};
    const standard=render(h(ProjectTable,props))+render(h(ProjectDrawer,drawer,'Mutable controls'));
    assert.match(standard,/Mutable controls/);
    assert.match(standard,/Remove /);
    assert.match(standard,/Note for /);
    assert.match(standard,/mailto:/);
    assert.match(standard,/example.test\/linked/);
    const html=render(h(ProjectTable,{...props,readOnly:true}))+
      render(h(ProjectDrawer,{...drawer,readOnly:true},'Mutable controls'));
    assert.ok(html.includes(p.Name)&&html.includes(p.LaId)&&html.includes(p.MainContractor));
    assert.ok(!html.includes(projects[1-i].Name));
    assert.doesNotMatch(html,/Mutable controls|Note for |Remove |mailto:|tel:|example.test|Attio/);
  }
});
