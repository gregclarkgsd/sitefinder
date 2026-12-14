// Wrap a connected MCP SDK client for one read-only briefing. Older servers
// can silently ignore expected_revision; check the reply before returning it.
export async function openWorkspaceSession(agent, workspaceId, expectedRevision) {
  if (typeof workspaceId !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(workspaceId) ||
      (expectedRevision !== undefined && (typeof expectedRevision !== 'string' ||
        !/^[a-f0-9]{40}$/.test(expectedRevision))))
    throw Error('Verify the intended workspace and release before connecting.');
  let stopped = false;
  function stop() {
    stopped = true;
    throw Error('Cannot verify this workspace read. Discard the briefing and reconnect.');
  }
  async function receive(name, args) {
    if (stopped) stop();
    let data;
    try {
      const response = await agent.callTool({name, arguments:args});
      if (!response.isError && response.content?.length === 1 && response.content[0].type === 'text')
        data = JSON.parse(response.content[0].text);
    } catch {
      stop();
    }
    if (stopped || data?.workspace_id !== workspaceId ||
        data.staging_revision !== expectedRevision) stop();
    return data;
  }
  const identity = await receive('get_workspace_context', {});
  return {
    identity,
    async read(name, args = {}) {
      if (!['search_projects','get_project','list_contractors','list_locations',
            'get_task_project_context','get_bd_brief','sitefinder_status'].includes(name) ||
          (args.expected_workspace_id !== undefined && args.expected_workspace_id !== workspaceId) ||
          (args.expected_revision !== undefined && args.expected_revision !== expectedRevision)) stop();
      return receive(name, {...args, expected_workspace_id:workspaceId,
        ...(expectedRevision ? {expected_revision:expectedRevision} : {})});
    },
  };
}
