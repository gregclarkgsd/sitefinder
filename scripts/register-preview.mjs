// Standalone walkthrough: no cloud configuration, remote API or mail transport.
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
const rows=[
  ['Elm Works','Alder Finishes','Greenwich',0,'queued'],
  ['Riverside Studios','Birch Roofing','Southwark',1,''],
  ['North Quay Library','Alder Finishes','Greenwich',1,'sent'],
  ['Foundry Square','Kite Construction','Bromley',3,'replied'],
  ['Station Place','Birch Roofing','Croydon',5,'suppressed'],
  ['Kingsway House','Kite Construction','Greenwich',8,'approved'],
  ['Meadow Court','Cedar Build','Guildford',12,''],
  ['Parkside School','Cedar Build','Bromley',16,'bounced'],
  ['Orchard Exchange','Alder Finishes','Reading',25,''],
  ['Mill Yard','Kite Construction','Croydon',42,'sent'],
];
const projects=rows.map(([Name,MainContractor,LaId,days,status],i)=>({
  Id:'site'+(990001+i),Name,MainContractor,LaId,Client:i%2?'Meridian Estates':'Ashford Homes',
  TypeOfSite:'CCS',SiteStartDate:new Date(Date.now()-86400000*(90+i)).toISOString().slice(0,10),
  SiteEndDate:new Date(Date.now()+86400000*(60+i*35)).toISOString().slice(0,10),
  seen:new Date(Date.now()-86400000*days-i*1000).toISOString(),status,
}));
const server=await createServer({
  configFile:false,envDir:false,publicDir:false,plugins:[react(),{
    name:'register-example',
    configureServer(vite){
      vite.middlewares.use('/api',(req,res)=>{
        const path=req.url.split('?')[0];
        res.setHeader('Content-Type','application/json');
        if(req.method==='GET'&&path==='/projects')return res.end(JSON.stringify({projects,fictional:true}));
        const project=projects.find(p=>path==='/projects/'+p.Id);
        if(req.method==='GET'&&project)return res.end(JSON.stringify({...project,Summary:'Fictional construction project for the SiteFinder walkthrough.'}));
        res.statusCode=404;res.end('{}');
      });
    }
  }],
  define:{'import.meta.env.VITE_SUPABASE_URL':'""','import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':'""',
    'import.meta.env.VITE_REGISTER_EXAMPLE':'true'},
  server:{host:'127.0.0.1',port:5198,strictPort:true},
});
await server.listen();
server.printUrls();
