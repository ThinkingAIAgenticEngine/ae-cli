import type { Command, Flag, RuntimeContext } from '../../framework/types.js';
import { CliValidationError } from '../../core/errors.js';
import { buildWorkspaceCliUrl, requestWorkspaceProvision, requestWorkspaceTaskApi, WORKSPACE_CLI_BASE_PATH } from './client.js';
import { queryPath, WORKSPACE_SERVICE } from './shared.js';

export const uuidPattern = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

function taskCommand(resource: 'migration' | 'provision', action: 'show' | 'retry'): Command {
  const copy = resource === 'migration';
  const retry = action === 'retry';
  const paginated = copy && !retry;
  const flags: Flag[] = [{
    name: 'task-id', type: 'string', required: true, maxLength: 191,
    pattern: copy ? uuidPattern : '^[a-zA-Z0-9_-]+$', desc: 'Task ID returned by the server',
  }];
  if (copy && retry) flags.push({
    name: 'request-id', type: 'string', required: true, pattern: uuidPattern,
    desc: 'UUID for this retry; reuse it if the response was lost',
  });
  if (paginated) flags.push(
    { name: 'after-batch', type: 'number', min: 0, desc: 'Return batches after this batch number' },
    { name: 'limit', type: 'number', min: 1, max: 100, desc: 'Maximum batches to return' },
  );
  function request(ctx: RuntimeContext) {
    const path = WORKSPACE_CLI_BASE_PATH + '/' + resource + '/tasks/' + encodeURIComponent(ctx.str('taskId'));
    if (retry) return { method: 'POST' as const, path: path + '/retry', body: copy ? { requestId: ctx.str('requestId') } : {} };
    return { method: 'GET' as const, path: paginated ? queryPath(path, {
      afterBatch: ctx.optionalNum('afterBatch'), limit: ctx.optionalNum('limit'),
    }) : path };
  }
  return {
    service: WORKSPACE_SERVICE, resource, command: action,
    description: retry ? (copy ? 'Retry eligible failures in the same copy task' : 'Resume the failed creation of the same shared AgentSpace') :
      (copy ? 'Show copy counts, reasons and batch history' : 'Read shared AgentSpace creation status, readiness and failure reason as a company administrator'),
    risk: retry ? 'write' : 'read', flags,
    validate(ctx) {
      if (paginated && ['afterBatch', 'limit'].some(key => ctx.optionalNum(key) !== undefined && !Number.isSafeInteger(ctx.optionalNum(key))))
        throw new CliValidationError('Pagination requires whole numbers.');
    },
    dryRun(ctx) {
      const { method, path, body } = request(ctx);
      return { method, url: buildWorkspaceCliUrl(ctx, path), body };
    },
    execute(ctx) {
      const { method, path, body } = request(ctx);
      return copy ? requestWorkspaceTaskApi(ctx, method, path, body) : requestWorkspaceProvision(ctx, method, path, body);
    },
  };
}

export const showWorkspaceMigration = taskCommand('migration', 'show');
export const retryWorkspaceMigration = taskCommand('migration', 'retry');
export const showWorkspaceProvision = taskCommand('provision', 'show');
export const retryWorkspaceProvision = taskCommand('provision', 'retry');
