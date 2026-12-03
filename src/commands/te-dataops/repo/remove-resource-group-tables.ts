import type { Command, RuntimeContext } from '../../../framework/types.js';
import { callDataopsMutationApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  parseTableListFlag,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_remove_resource_group_tables';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
    schemaType: optionalAuthorizableSchema(ctx),
    tables: parseTableListFlag(ctx, true, false),
  };
}

export const removeResourceGroupTables: Command = {
  service: 'dataops_repo',
  command: '+remove_resource_group_tables',
  description: 'Incrementally remove tables from a CUSTOM IN resource group (requires dwDataAuthEdit and --yes confirmation; blocks removing all tables down to 0).',
  helpText: 'Run --dry-run first to inspect affectedSpaces and affectedProjects on the server, then pass --yes after explicit user confirmation.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom IN resource group code' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'tables', type: 'string', required: true, variadic: true, desc: 'Comma-separated, repeated, or JSON array of table names to remove' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    { ...buildArgs(ctx), preview: true },
    'Failed to preview table removal from resource group.',
  ),
  execute: async (ctx) => callDataopsMutationApi(
    ctx,
    toolName,
    buildArgs(ctx),
    'Failed to remove tables from resource group.',
  ),
};
