import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsMutationApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  optionalRemark,
  requireExclusiveTablesOrRegexes,
  requireResourceName,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_create_resource_group';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const spaceCode = requireSpaceCode(ctx);
  const resourceName = requireResourceName(ctx);
  const remark = optionalRemark(ctx, false);
  const schemaType = optionalAuthorizableSchema(ctx);
  const { tables, regexes } = requireExclusiveTablesOrRegexes(ctx);
  return {
    spaceCode,
    resourceName,
    remark,
    schemaType,
    tables,
    regexes,
  };
}

export const createResourceGroup: Command = {
  service: 'dataops_repo',
  command: '+create_resource_group',
  description: 'Create a CUSTOM resource group in PRODUCT (default) or IDE schema with either --tables (IN mode, max 50, non-blocking missingTables hint) or --regexes (REGEX mode, max 10 full-string Java patterns). Requires dwDataAuthEdit.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceName', type: 'string', required: true, desc: 'Unique custom resource group name (1-80 characters)' },
    { name: 'remark', type: 'string', desc: 'Optional description (0-255 characters)' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'tables', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of table names (IN mode; mutually exclusive with --regexes)' },
    { name: 'regexes', type: 'string', variadic: true, desc: 'Repeated or JSON array of full-string Java regex patterns (REGEX mode; mutually exclusive with --tables)' },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsMutationApi(ctx, toolName, buildArgs(ctx), 'Failed to create resource group.'),
};
