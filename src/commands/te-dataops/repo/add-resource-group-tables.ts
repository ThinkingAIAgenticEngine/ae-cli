import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsMutationApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  parseTableListFlag,
  requireResourceCode,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_add_resource_group_tables';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    resourceCode: requireResourceCode(ctx),
    schemaType: optionalAuthorizableSchema(ctx),
    tables: parseTableListFlag(ctx, true, true),
  };
}

export const addResourceGroupTables: Command = {
  service: 'dataops_repo',
  command: '+add_resource_group_tables',
  description: 'Incrementally add explicit tables to a CUSTOM IN resource group (idempotent; preserves existing tables; max 50 total; returns missingTables hint). Requires dwDataAuthEdit.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceCode', type: 'string', required: true, desc: 'Custom IN resource group code' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'tables', type: 'string', required: true, variadic: true, desc: 'Comma-separated, repeated, or JSON array of table names to add' },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsMutationApi(ctx, toolName, buildArgs(ctx), 'Failed to add tables to resource group.'),
};
