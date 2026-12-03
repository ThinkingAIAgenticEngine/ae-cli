import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  optionalAuthorizableSchema,
  optionalBoundedInt,
  optionalKeyword,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_list_auth_tables';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    schemaType: optionalAuthorizableSchema(ctx),
    keyword: optionalKeyword(ctx),
    pageNum: optionalBoundedInt(ctx, 'pageNum', 1, 10000),
    pageSize: optionalBoundedInt(ctx, 'pageSize', 1, 200),
  };
}

export const listAuthTables: Command = {
  service: 'dataops_repo',
  command: '+list_auth_tables',
  description: 'List authorizable tables in PRODUCT and/or IDE schemas of a space (DEV tables are excluded from data authorization; publish to PRODUCT first). Requires dwDataAuthView.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'schemaType', type: 'string', desc: 'Optional schema filter: PRODUCT or IDE (omit to include both; DEV is not authorizable)' },
    { name: 'keyword', type: 'string', desc: 'Optional case-insensitive table name keyword' },
    { name: 'pageNum', type: 'number', desc: 'Page number >= 1 (default: 1)' },
    { name: 'pageSize', type: 'number', desc: 'Page size 1-200 (default: 50)' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
