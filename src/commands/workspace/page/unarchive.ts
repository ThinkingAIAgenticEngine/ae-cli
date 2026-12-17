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
const body = (ctx: RuntimeContext) => ({ version: pageVersion(ctx), archived: false });
export const unarchiveWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'unarchive',
  description: 'Restore an authorized archived page without enabling its paused refresh schedule',
  flags: [...pageTargetFlags, pageIdFlag, versionFlag],
  risk: 'high-risk-write',
  validate: (ctx) => {
    body(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'PATCH', pagePath(ctx), body(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'PATCH', pagePath(ctx), body(ctx)),
};
