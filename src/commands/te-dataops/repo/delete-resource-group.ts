import type { Command, RuntimeContext } from '../../../framework/types.js';
import { callDataopsMutationApi } from '../shared.js';
import { requireResourceCode, requireSpaceCode } from './data-auth-options.js';

const toolName = 'repo_delete_resource_group';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
  };
}

export const deleteResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+delete_resource_group',
  description: 'Delete a CUSTOM resource group and cascade-delete its bound space/project authorization strategies (requires dwDataAuthEdit and --yes confirmation).',
  helpText: 'Run --dry-run first to inspect cascadeStrategyCount, affectedSpaces, and affectedProjects, then pass --yes after explicit user confirmation.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom resource group code to delete' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    { ...buildArgs(ctx), preview: true },
    'Failed to preview resource group deletion.',
  ),
  execute: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    buildArgs(ctx),
    'Failed to delete resource group.',
  ),
};
