import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsMutationApi } from '../shared.js';
import {
  optionalRemark,
  optionalResourceName,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_update_resource_group';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const spaceCode = requireSpaceCode(ctx);
  const resourceCode = requireResourceCode(ctx);
  const resourceName = optionalResourceName(ctx);
  const remark = optionalRemark(ctx, true);
  if (resourceName === undefined && remark === undefined) {
    throw new CliValidationError('Provide at least one of --resourceName or --remark.');
  }
  return {
    spaceCode,
    resourceCode,
    resourceName,
    remark,
  };
}

export const updateResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+update_resource_group',
  description: 'Update --resourceName and/or --remark of a CUSTOM resource group without modifying its table or regex rules (pass --remark "" to clear remark). Requires dwDataAuthEdit.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom resource group code' },
    { name: 'resourceName', type: 'string', desc: 'Optional new resource group name (1-80 characters)' },
    { name: 'remark', type: 'string', desc: 'Optional new remark (0-255 characters; empty string clears remark)' },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsMutationApi(ctx, toolName, buildArgs(ctx), 'Failed to update resource group.'),
};
