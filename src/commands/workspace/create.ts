import { CliValidationError } from '../../core/errors.js';
import type { Command, RuntimeContext } from '../../framework/types.js';
import { buildWorkspaceCliUrl, postWorkspaceApi, requestWorkspaceProvision, WORKSPACE_CLI_BASE_PATH } from './client.js';
import { optional, WORKSPACE_SERVICE } from './shared.js';

function createBody(ctx: RuntimeContext) {
  const type = ctx.str('type') || 'personal';
  return {
    name: ctx.str('name'),
    description: optional(ctx, 'description'),
    type,
    ...(type === 'shared' ? {
      ownerId: ctx.str('ownerId').trim(),
      idempotencyKey: ctx.str('idempotencyKey'),
    } : {}),
    operationSource: 'ae_cli',
  };
}

export const createWorkspace: Command = {
  service: WORKSPACE_SERVICE,
  command: 'create',
  description: 'Create a personal AgentSpace or provision a shared one as root or agent_admin with available organization and cluster capacity',
  flags: [
    { name: 'name', type: 'string', required: true, minLength: 1, maxLength: 100, desc: 'AgentSpace name' },
    { name: 'description', type: 'string', required: false, maxLength: 500, desc: 'Optional AgentSpace description' },
    { name: 'type', type: 'string', default: 'personal', desc: 'AgentSpace type: personal (default) or shared' },
    { name: 'owner-id', type: 'string', maxLength: 191, desc: 'Required for shared spaces: active same-company Agent user ID' },
    {
      name: 'idempotency-key', type: 'string',
      // Match the Workspace API's Zod UUID check, including the nil and max UUIDs.
      pattern: '^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$',
      desc: 'Required for shared spaces: UUID to reuse when replaying the same request',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    const type = ctx.str('type');
    if (type !== 'personal' && type !== 'shared') {
      throw new CliValidationError('--type must be personal or shared.');
    }
    if (type === 'shared') {
      if (!optional(ctx, 'ownerId') || !optional(ctx, 'idempotencyKey')) {
        throw new CliValidationError('Shared creation requires --owner-id and --idempotency-key.');
      }
      const length = ctx.str('name').trim().length;
      if (length < 2 || length > 30 || ctx.str('description').trim().length > 200) {
        throw new CliValidationError('Shared names must be 2-30 characters and descriptions at most 200 characters.');
      }
    } else if (optional(ctx, 'ownerId') || optional(ctx, 'idempotencyKey')) {
      throw new CliValidationError('--owner-id and --idempotency-key require --type shared.');
    }
  },
  dryRun: (ctx) => ({
    method: 'POST',
    url: buildWorkspaceCliUrl(ctx, `${WORKSPACE_CLI_BASE_PATH}/agent-spaces`),
    body: createBody(ctx),
  }),
  execute: (ctx) => ctx.str('type') === 'shared'
    ? requestWorkspaceProvision(ctx, 'POST', `${WORKSPACE_CLI_BASE_PATH}/agent-spaces`, createBody(ctx))
    : postWorkspaceApi(ctx, `${WORKSPACE_CLI_BASE_PATH}/agent-spaces`, createBody(ctx)),
};
