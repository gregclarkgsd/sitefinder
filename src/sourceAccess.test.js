import test from 'node:test';
import assert from 'node:assert/strict';
import {validConnectionState,connectionLabel,verificationDeadline} from './sourceAccess.js';
import {sourceCoverage} from './morning.js';

const response={workspace:'alder',role:'admin',admin:true,available:['attio']};
const accepts=patch=>validConnectionState({...response,...patch},'alder','admin');
test('connection status belongs to one workspace and role',()=>{
  assert.ok(accepts({}));
  for (const patch of [{workspace:'birch'},{role:'member'},{admin:false},{available:['unknown']},
      {available:['attio','attio']},{available:'gmail'},{compareTestContact:1},
      {attioPairing:'denied',attioRemainingMs:1},{attioConfiguredMs:0},{gmailConfiguredMs:1},
      {gmailPairing:'unknown'},{attioRemainingMs:1},{gmailPairing:'ready',gmailRemainingMs:1}])
    assert.ok(!accepts(patch));
  for(const role of ['viewer','member']){
    const valid=patch=>validConnectionState({...response,role,admin:false,available:[],...patch},'alder',role);
    assert.ok(valid({}));
    for(const patch of [{available:['attio']},{admin:true},{compareTestContact:true},{gmailPairing:'ready'},
      {attioConfiguredMs:0},{gmailRemainingMs:1}]) assert.ok(!valid(patch));
  }
});
test('a test identity is distinct from configuration, pending consent and expiry',()=>{
  for (const [state,label] of Object.entries({waiting:'Awaiting consent',returned:'Confirmation required',
      denied:'Consent denied',busy:'In use',ready:'Ready to connect'})) {
    const temporary=!['ready','busy'].includes(state);
    assert.ok(accepts({gmailPairing:state,...(temporary&&{gmailRemainingMs:300000})}));
    assert.ok(!accepts({gmailPairing:state,gmailRemainingMs:300001}));
    assert.equal(connectionLabel(false,state,false),label);
  }
  assert.ok(accepts({attioConfiguredMs:1,gmailConfiguredMs:0}));
  assert.ok(accepts({attioPairing:'paired',attioRemainingMs:1800000}));
  assert.equal(connectionLabel(true,'paired',false),'Connected for this sign-in');
  assert.equal(connectionLabel(false,undefined,true),'Access expired');
  assert.equal(connectionLabel(true,undefined,false),'Configured');
  assert.equal(connectionLabel(false,undefined,false),'Not configured');
});
test('a verified response cannot combine or extend grant lifetimes',()=>{
  assert.equal(verificationDeadline(3,true,100),103);
  assert.equal(verificationDeadline(3,false,undefined,100),103);
  assert.equal(verificationDeadline(3,false),undefined);
  assert.throws(()=>verificationDeadline(3,true,1,1));
  assert.throws(()=>verificationDeadline(3,false,1));
  assert.throws(()=>verificationDeadline(3,true,1800001));
  assert.throws(()=>verificationDeadline(3,true));
  for(const ms of [-1,0.1,'1',Infinity,null,NaN]){
    assert.throws(()=>verificationDeadline(3,true,ms));
    assert.throws(()=>verificationDeadline(3,false,undefined,ms));
    assert.ok(!accepts({attioConfiguredMs:ms}));
  }
});
test('unrecognised systems and unsupported checks never grant access',()=>{
  const source={practice:'unknown',record_access:'not_checked'};
  assert.deepEqual(sourceCoverage({crm:'connected',mail:true},{task_source:'live'},'verified'),
    {crm:source,mail:source,tasks:source,contact_authorised:false});
});
