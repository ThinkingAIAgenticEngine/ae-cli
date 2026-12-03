import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsMutationApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  parseRegexListFlag,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_add_resource_group_regexes';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
    schemaType: optionalAuthorizableSchema(ctx),
    regexes: parseRegexListFlag(ctx, true, true),
  };
}

export const addResourceGroupRegexes: Command = {
  service: 'dataops_repo',
  command: '+add_resource_group_regexes',
  description: 'Incrementally add full-string Java regex patterns (evaluated via Pattern.matches) to a CUSTOM REGEX resource group (max 10 total). Requires dwDataAuthEdit.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom REGEX resource group code' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'regexes', type: 'string', required: true, variadic: true, desc: 'Repeated or JSON array of full-string Java regex patterns to add' },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsMutationApi(ctx, toolName, buildArgs(ctx), 'Failed to add regexes to resource group.'),
};
