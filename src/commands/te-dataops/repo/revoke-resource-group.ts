import type { Command, RuntimeContext } from '../../../framework/types.js';
import { callDataopsMutationApi } from '../shared.js';
import {
  requireGrantOrRevokeTargets,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_revoke_resource_group';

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

export const revokeResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+revoke_resource_group',
  description: 'Revoke read access on a resource group from specified DataOps spaces (--targetSpaceCodes) and/or analytics projects (--projectIds) (requires dwDataAuthEdit and --yes confirmation).',
  helpText: 'Run --dry-run first to inspect spacesToRevoke and projectsToRevoke, then pass --yes after explicit user confirmation.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Owner space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Resource group code' },
    { name: 'targetSpaceCodes', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of target space codes to revoke' },
    { name: 'projectIds', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of positive numeric analytics projectIds to revoke' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    { ...buildArgs(ctx), preview: true },
    'Failed to preview resource group revocation.',
  ),
  execute: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    buildArgs(ctx),
    'Failed to revoke resource group.',
  ),
};
