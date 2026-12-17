import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import {
  pageTargetFlags,
  pageIdFlag,
  versionFlag,
  pagePath,
  pageVersion,
  pageTargetCall,
  pageTargetDryRun,
} from './shared.js';
function suffix(ctx: RuntimeContext) {
  const limit = ctx.has?.('limit') ? ctx.num('limit') : 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new CliValidationError('--limit must be an integer between 1 and 100.');
  const includeUi = ctx.bool('includeUi');
  if (includeUi && !ctx.has?.('version')) throw new CliValidationError('--include-ui requires --version.');
  const query = new URLSearchParams({ limit: String(limit) });
  if (includeUi) query.set('includeUi', 'true');
  if (ctx.has?.('version')) query.set('version', String(pageVersion(ctx)));
  return `${pagePath(ctx)}/revisions?${query}`;
}
export const listWorkspacePageRevisions: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'revisions',
  description: 'List visible page revision metadata or read one historical report',
  flags: [
    ...pageTargetFlags,
    pageIdFlag,
    { name: 'limit', type: 'number', desc: 'Maximum revision metadata rows: 1–100, default 20' },
    { ...versionFlag, required: false },
    { name: 'include-ui', type: 'boolean', desc: 'Include reportJson for the specified version' },
  ],
  risk: 'read',
  validate: (ctx) => {
    suffix(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'GET', suffix(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'GET', suffix(ctx)),
};
