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

const body = (ctx: RuntimeContext) => ({ version: pageVersion(ctx) });

export const confirmWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'confirm',
  description: 'Record confirmation of the exact current page version; does not execute business actions',
  flags: [...pageTargetFlags, pageIdFlag, versionFlag],
  risk: 'write',
  validate: (ctx) => {
    body(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', `${pagePath(ctx)}/confirm`, body(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'POST', `${pagePath(ctx)}/confirm`, body(ctx)),
};
