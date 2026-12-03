import type { Command, RuntimeContext } from '../../../framework/types.js';
import { callDataopsMutationApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  parseRegexListFlag,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_remove_resource_group_regexes';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
    schemaType: optionalAuthorizableSchema(ctx),
    regexes: parseRegexListFlag(ctx, true, false),
  };
}

export const removeResourceGroupRegexes: Command = {
  service: 'dataops_repo',
  command: '+remove_resource_group_regexes',
  description: 'Incrementally remove regex patterns from a CUSTOM REGEX resource group (requires dwDataAuthEdit and --yes confirmation; blocks removing all patterns down to 0).',
  helpText: 'Run --dry-run first to inspect affectedSpaces and affectedProjects on the server, then pass --yes after explicit user confirmation.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom REGEX resource group code' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'regexes', type: 'string', required: true, variadic: true, desc: 'Repeated or JSON array of Java regex patterns to remove' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    { ...buildArgs(ctx), preview: true },
    'Failed to preview regex removal from resource group.',
  ),
  execute: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    buildArgs(ctx),
    'Failed to remove regexes from resource group.',
  ),
};
