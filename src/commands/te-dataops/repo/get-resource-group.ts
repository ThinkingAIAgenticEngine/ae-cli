import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import { requireResourceCode, requireSpaceCode } from './data-auth-options.js';

const toolName = 'repo_get_resource_group';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
  };
}

export const getResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+get_resource_group',
  description: 'Get full details of one resource group including IN tables (with missingTables hints), REGEX patterns, and currently granted spaces and projects. Requires dwDataAuthView.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Resource group code' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
