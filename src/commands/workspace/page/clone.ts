import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { optional, WORKSPACE_SERVICE } from '../shared.js';
import { pageIdFlag, pagePath, pageTargetCall, pageTargetDryRun, pageTargetFlags } from './shared.js';

function cloneBody(ctx: RuntimeContext) {
  const targetSpaceId = optional(ctx, 'targetWorkspaceId');
  const pageKey = optional(ctx, 'pageKey');
  const title = optional(ctx, 'title');

  if (ctx.has?.('targetWorkspaceId') && (!targetSpaceId || targetSpaceId.length > 191)) {
    throw new CliValidationError('--target-workspace-id must be 1 to 191 characters.');
  }
  if (ctx.has?.('pageKey') && (!pageKey || pageKey.length > 120)) {
    throw new CliValidationError('--page-key must be 1 to 120 characters.');
  }
  if (ctx.has?.('title') && (!title || title.length > 120)) {
    throw new CliValidationError('--title must be 1 to 120 characters.');
  }

  return {
    ...(targetSpaceId ? { targetSpaceId } : {}),
    ...(pageKey ? { pageKey } : {}),
    ...(title ? { title } : {}),
  };
}

export const cloneWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'clone',
  risk: 'write',
  sensitiveOutput: true,
  description: 'Clone a native WorkspacePage within or across AgentSpaces, clearing app-table rows',
  flags: [
    ...pageTargetFlags,
    pageIdFlag,
    { name: 'target-workspace-id', type: 'string', maxLength: 191, desc: 'Target AgentSpace ID; defaults to the source AgentSpace' },
    { name: 'page-key', type: 'string', minLength: 1, maxLength: 120, desc: 'Optional idempotency key for the cloned page' },
    { name: 'title', type: 'string', minLength: 1, maxLength: 120, desc: 'Optional title override for the cloned page' },
  ],
  validate: (ctx) => {
    cloneBody(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', `${pagePath(ctx)}/clone`, cloneBody(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'POST', `${pagePath(ctx)}/clone`, cloneBody(ctx)),
};
