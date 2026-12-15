// All criteria are fictional. Only the dedicated staging entry point may
// activate these profiles. They grant no provider, account or write rights.
import {stageURL} from '../scripts/security/hosted/prepare.mjs';

export const profileVersion='synthetic-v1';

export function stagingProfiles() {
  return {
    origin:stageURL('ezkqrrufvstfvbtrdjao'),
    workspaces:[
      {
        workspace_id:'20000000-0000-4000-8000-000000000001',
        views:[{name:'Finishing work',new_since:'30',priorities:[
          {location:'London',points:3},{trade:'Decorating',points:5},
        ]}],
        morning:{task_source:'external',order:['tasks','tenders','discovery']},
        focus:{
          locations:['London'],project_types:[],contractor_ids:[],
          packages:[{trade:'Decorating',roles:['Commercial manager','Estimator']}],
          time_zone:'Europe/London',crm:'external',mail:'external',
          qualification:{before_invitation:'linked_task',value_rule:'private_minimum',reviewer:'commercial'},
        },
      },
      {
        workspace_id:'20000000-0000-4000-8000-000000000002',
        views:[{name:'Roof packages',new_since:'30',priorities:[
          {location:'Leeds',points:6},{trade:'Roofing',points:4},
        ]}],
        morning:{task_source:'not_configured',order:['discovery','tenders','tasks']},
        focus:{
          locations:['Leeds'],project_types:[],contractor_ids:[],
          packages:[{trade:'Roofing',roles:['Buyer','Project manager']}],
          time_zone:'Europe/London',crm:'not_configured',mail:'not_configured',
          qualification:{before_invitation:'watch',value_rule:'none',reviewer:'account_owner'},
        },
      },
    ],
  };
}
