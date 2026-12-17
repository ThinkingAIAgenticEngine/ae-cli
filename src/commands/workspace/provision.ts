import type { Command, RuntimeContext } from '../../framework/types.js';
import { buildWorkspaceCliUrl, requestWorkspaceProvision } from './client.js';
import { WORKSPACE_SERVICE } from './shared.js';
import { workspaceResourcePath } from './target.js';

function readinessPath(ctx: RuntimeContext) {
  return workspaceResourcePath(ctx.str('workspaceId'), '/ready');
}

export const getWorkspaceReadiness: Command = {
  service: WORKSPACE_SERVICE,
  command: 'ready',
  description: 'Check whether a shared AgentSpace and its dedicated sandbox are ready',
  flags: [
    { name: 'workspace-id', type: 'string', required: true, maxLength: 191, pattern: '^[A-Za-z0-9_-]+$', desc: 'Shared AgentSpace ID' },
  ],
  risk: 'read',
  dryRun: (ctx) => ({ method: 'GET', url: buildWorkspaceCliUrl(ctx, readinessPath(ctx)) }),
  execute: (ctx) => requestWorkspaceProvision(ctx, 'GET', readinessPath(ctx)),
};
