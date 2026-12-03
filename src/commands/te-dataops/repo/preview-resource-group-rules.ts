import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  requireExclusiveTablesOrRegexes,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_preview_resource_group_rules';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const spaceCode = requireSpaceCode(ctx);
  const schemaType = optionalAuthorizableSchema(ctx);
  const { tables, regexes } = requireExclusiveTablesOrRegexes(ctx);
  return {
    spaceCode,
    schemaType,
    tables,
    regexes,
  };
}

export const previewResourceGroupRules: Command = {
  service: 'dataops_repo',
  command: '+preview_resource_group_rules',
  description: 'Preview physical tables currently matched in PRODUCT (default) or IDE schema by either --tables (IN mode) or --regexes (full-string Pattern.matches REGEX mode). Requires dwDataAuthView.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'schemaType', type: 'string', desc: 'Target schema: PRODUCT (default) or IDE' },
    { name: 'tables', type: 'string', variadic: true, desc: 'Comma-separated, repeated, or JSON array of table names (mutually exclusive with --regexes; max 50)' },
    { name: 'regexes', type: 'string', variadic: true, desc: 'Repeated or JSON array of full-string Java regex patterns (mutually exclusive with --tables; max 10)' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
