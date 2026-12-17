// Use only with an already authenticated, independently trusted SDK client.
// Tool annotations describe the contract. They cannot establish permissions.
import { z } from 'zod/v4';
import { isDeepStrictEqual } from 'node:util';
import { openWorkspaceSession } from './workspace-session.js';

const expected=z.strictObject({
  workspace_id:z.guid(),role:z.enum(['admin','member','viewer']),
  staging_revision:z.string().regex(/^[a-f0-9]{40}$/).optional(),
  offline_demo:z.boolean(),
}).refine(value=>!value.offline_demo || value.staging_revision===undefined);

const names=['get_workspace_context','get_task_project_context','get_bd_brief','search_projects',
  'list_contractors','list_locations','get_project','sitefinder_status'];

function check(ok) {
  if (!ok) throw Error('Unverified workspace contract.');
}

// No register, research, CRM or mailbox reads. Do not return transport
// errors, source names, team configuration or connection details to logs.
export async function checkWorkspaceAgent(client,selection) {
  try {
    const target=expected.parse(selection);
    const demo=target.offline_demo;
    const service=client.getServerVersion()?.name;
    check(service===(demo?'sitefinder-offline-demo':'sitefinder'));
    const tools=structuredClone(await client.listTools());
    const missing=new Set(names);
    check(tools.nextCursor===undefined);
    for (const tool of tools.tools) {
      const {name,inputSchema:schema,annotations}=tool;
      check(missing.delete(name) && annotations?.readOnlyHint===true &&
        annotations.destructiveHint===false && annotations.idempotentHint===true);
      check(schema.type==='object');
      if (name==='get_workspace_context') {
        check(!Object.keys(schema.properties ?? {}).length && !schema.required?.length);
      } else {
        check(schema.properties?.expected_workspace_id?.type==='string' &&
          schema.properties?.expected_revision?.type==='string');
        if (name==='get_project') check(schema.properties.task_context_digest?.type==='string');
        if (name==='get_task_project_context' || name==='get_bd_brief')
          check(Array.isArray(schema.required) && schema.required.includes('expected_workspace_id') &&
            schema.properties.task_context_digest?.type==='string');
      }
    }
    check(missing.size===0);
    const identityOnly={async callTool(request) {
      check(request.name==='get_workspace_context');
      const reply=await client.callTool(request);
      const data=JSON.parse(reply.content[0].text);
      check(data.offline_demo===(demo ? true : undefined));
      return reply;
    }};
    const session=await openWorkspaceSession(identityOnly,target.workspace_id,target.staging_revision);
    check(session.identity.role===target.role);
    // Validate the same inventory around the identity check. listChanged
    // is a supported capability and by itself says nothing has changed.
    const again=await client.listTools();
    const ordered=list=>[...list.tools].sort((a,b)=>a.name.localeCompare(b.name));
    check(again.nextCursor===undefined && isDeepStrictEqual(ordered(tools),ordered(again)));
    await session.confirmRole();
    return {state:'checked',offline_demo:demo,tools:names.length,role:target.role,
      versioned:target.staging_revision!==undefined,contact_authorised:false};
  } catch {
    throw Error('Cannot confirm the SiteFinder connection. Check the service, tool list, workspace, role and release.');
  }
}
