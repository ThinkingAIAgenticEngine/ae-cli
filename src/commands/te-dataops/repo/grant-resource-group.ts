import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsMutationApi } from '../shared.js';
import {
  requireGrantOrRevokeTargets,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_grant_resource_group';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const spaceCode = requireSpaceCode(ctx);
  const resourceCode = requireResourceCode(ctx);
  const { targetSpaceCodes, projectIds } = requireGrantOrRevokeTargets(ctx, spaceCode);
  return {
    spaceCode,
    resourceCode,
    targetSpaceCodes,
    projectIds,
  };
}

export const grantResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+grant_resource_group',
  description: 'Incrementally grant read access on a BUILD_IN or CUSTOM resource group to other DataOps spaces (--targetSpaceCodes) and/or analytics projects (--projectIds). Preserves existing grants and re-enables disabled strategies. Requires dwDataAuthEdit.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Owner space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Resource group code (BUILD_IN or CUSTOM)' },
    { name: 'targetSpaceCodes', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of target space codes (excluding current spaceCode)' },
    { name: 'projectIds', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of positive numeric analytics projectIds' },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsMutationApi(ctx, toolName, buildArgs(ctx), 'Failed to grant resource group.'),
};
