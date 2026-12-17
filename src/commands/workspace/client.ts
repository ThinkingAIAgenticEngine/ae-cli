import type { RuntimeContext } from '../../framework/types.js';
import { clearCliTokenCache } from '../../core/cli-token.js';
import { isApiErrorType, PermissionError } from '../../core/errors.js';
import { createTeAgentApiError, fetchSigned, parseResponse, TeAgentApiError } from '../../core/te-agent-client.js';
import { resolveTeClaudeBaseUrl } from '../../core/te-claude-base-url.js';
import {
  deleteAgentApi,
  getAgentApi,
  patchAgentApi,
  postAgentApi,
  putAgentApi,
  uploadAgentApi,
} from '../te-agent/api-client.js';

export const WORKSPACE_CLI_BASE_PATH = '/api/cli/workspace/v1';

export function resolveWorkspaceApiBaseUrl(host: string): string {
  return resolveTeClaudeBaseUrl(host);
}

export function buildWorkspaceCliUrl(ctx: RuntimeContext, path: string): string {
  return `${resolveWorkspaceApiBaseUrl(ctx.host())}${path}`;
}

function unwrapWorkspaceResponse<T>(response: unknown): T {
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    const envelope = response as { ok?: boolean; data?: unknown; error?: { type?: unknown; code?: unknown; message?: unknown } };
    if (envelope.ok === true) return envelope.data as T;
    if (envelope.ok === false) {
      const error = envelope.error;
      if (error && isApiErrorType(error.type) && typeof error.code === 'string' && error.code.trim()
        && typeof error.message === 'string' && error.message.trim()) {
        throw createTeAgentApiError(response, 200, 'Workspace API request failed');
      }
      throw new TeAgentApiError('The Workspace API returned an invalid error response.', 200, 'WORKSPACE_INVALID_RESPONSE');
    }
  }
  return response as T;
}

export async function getWorkspaceApi<T>(ctx: RuntimeContext, path: string): Promise<T> {
  return unwrapWorkspaceResponse<T>(await getAgentApi(ctx, path));
}

interface ProvisionResponse {
  space: { id: string };
  task: { id: string } | null;
  ready?: boolean;
}

const taskMessages: Record<string, string> = {
  WORKSPACE_COPY_PLAN_CHANGED: 'The copy plan changed. Preview the same scope and review it again.',
  WORKSPACE_COPY_NOT_RETRYABLE: 'No failed items are eligible for retry. Preview pending items again after resolving their dependencies.',
  WORKSPACE_COPY_TARGET_FORBIDDEN: 'The target requires Owner or Admin access.',
  WORKSPACE_COPY_TARGET_NOT_READY: 'The shared target and its dedicated sandbox must be ready.',
  WORKSPACE_COPY_PAUSED: 'Copy writes are paused. Existing tasks can still be queried.',
  WORKSPACE_PROVISION_ADMIN_REQUIRED: 'Only a company Agent administrator can create shared spaces or view provisioning tasks.',
  SHARED_SANDBOX_BUDGET_EXCEEDED: 'Insufficient sandbox capacity. Check the company and cluster quotas before retrying.',
  SHARED_AGENT_SPACE_OWNER_NOT_FOUND: 'Choose an active owner in your company with --owner-id.',
  SHARED_AGENT_SPACE_NAME_CONFLICT: 'A shared space with this name already exists.',
  SHARED_AGENT_SPACE_OPERATION_CONFLICT: 'This idempotency key conflicts with an existing operation. Check the current space and original request.',
  SHARED_AGENT_SPACE_NOT_FOUND: 'The shared space or provisioning task was not found or is inaccessible.',
  INVALID_SHARED_SANDBOX_PROFILE: 'The configured shared sandbox profile is invalid.',
  ACCOUNT_DISABLED: 'Your Agent account is disabled.',
};

function workspaceTaskError(error: unknown): never {
  if (!(error instanceof PermissionError || error instanceof TeAgentApiError)) throw error;
  const localized = /[^\x00-\x7f]/;
  const type = error instanceof PermissionError ? 'permission' : error.errorType;
  const message = !localized.test(error.message) ? error.message
    : error.code && Object.hasOwn(taskMessages, error.code) ? taskMessages[error.code]
    : {
      auth: 'Your session is invalid. Run ae-cli auth login.',
      permission: 'You do not have access to this Workspace operation.',
      validation: 'The Workspace service rejected the request. Check the command arguments.',
      not_found: 'The requested space or task was not found.',
      api: 'The Workspace service could not complete this request.',
    }[type];
  const hint = localized.test(error.hint ?? '') ? undefined : error.hint;
  if (error instanceof PermissionError) throw new PermissionError(message, error.code, hint, error.details);
  throw new TeAgentApiError(message, error.status, error.code, error.body, type, hint, error.details);
}

/** Pending spaces may not yet be resolvable through the active member target. */
export async function requestWorkspaceProvision(
  ctx: RuntimeContext, method: 'GET' | 'POST', path: string, body?: unknown,
): Promise<ProvisionResponse> {
  return requestWorkspaceTaskApi<ProvisionResponse>(ctx, method, path, body, (data) =>
    Boolean(data.space?.id) &&
    (method !== 'POST' || Boolean(data.task?.id)) &&
    (method !== 'GET' || typeof data.ready === 'boolean') &&
    (!ctx.str('taskId') || data.task?.id === ctx.str('taskId')) &&
    (!ctx.str('workspaceId') || data.space.id === ctx.str('workspaceId')),
  );
}

export async function postWorkspaceApi<T>(
  ctx: RuntimeContext,
  path: string,
  body: unknown,
  timeoutMs?: number,
): Promise<T> {
  try {
    return unwrapWorkspaceResponse<T>(await postAgentApi(ctx, path, body, timeoutMs));
  } catch (error) {
    if (!(error instanceof TeAgentApiError)) throw error;
    let message: string;
    switch (error.code) {
      case 'WORKSPACE_PAGE_KEY_IN_USE':
        message =
          'The key belongs to different content. Check the original request before choosing a new key.';
        break;
      case 'WORKSPACE_PAGE_ALREADY_CREATED':
        message =
          'This task already created the page. Read the reported page and use page update at the verified version.';
        break;
      case 'WORKSPACE_PAGE_INVALID_RESULT': {
        const column = error.message.match(/dataset\.columns\[\d+\]/)?.[0];
        message =
          'Result columns do not match the declared dataset. Check ' +
          (column ?? 'the column names') +
          ' and use unique aliases.';
        break;
      }
      case 'WORKSPACE_WEB_EVIDENCE_MISMATCH':
        message =
          error.details &&
          typeof error.details === 'object' &&
          'issue' in error.details &&
          error.details.issue === 'precision'
            ? 'Numeric conversion loses precision. Keep the exact record value in a string column.'
            : 'No matched record. Use a continuous source quote with values and supply originals for converted fields.';
        break;
      default:
        throw error;
    }
    throw new TeAgentApiError(
      message,
      error.status,
      error.code,
      error.body,
      error.errorType,
      undefined,
      error.details,
    );
  }
}

export async function patchWorkspaceApi<T>(
  ctx: RuntimeContext,
  path: string,
  body: unknown,
): Promise<T> {
  return unwrapWorkspaceResponse<T>(await patchAgentApi(ctx, path, body));
}

export async function putWorkspaceApi<T>(
  ctx: RuntimeContext,
  path: string,
  body: unknown,
): Promise<T> {
  return unwrapWorkspaceResponse<T>(await putAgentApi(ctx, path, body));
}

export async function deleteWorkspaceApi<T>(ctx: RuntimeContext, path: string): Promise<T> {
  return unwrapWorkspaceResponse<T>(await deleteAgentApi(ctx, path));
}

export async function uploadWorkspaceApi<T>(
  ctx: RuntimeContext,
  path: string,
  formData: FormData,
): Promise<T> {
  return unwrapWorkspaceResponse<T>(await uploadAgentApi(ctx, path, formData));
}

// Provisioning and copy are user-scoped. A server-side preflight has a 60s budget.
export async function requestWorkspaceTaskApi<T>(
  ctx: RuntimeContext, method: 'GET' | 'POST', path: string, body?: unknown,
  validate?: (data: T) => boolean,
): Promise<T> {
  const host = ctx.host();
  const send = () => fetchSigned({
    method, path, body: body === undefined ? undefined : JSON.stringify(body),
    authMode: 'cli-token', hostOverride: host, timeoutMs: 90_000, rejectRedirects: true,
  });
  let response = await send();
  if (response.status === 401) {
    await response.body?.cancel();
    clearCliTokenCache(host);
    response = await send();
  }
  try {
    const envelope = await parseResponse<{ ok?: boolean; data?: T }>(response, 'Workspace API request failed');
    if (envelope?.ok === false) return unwrapWorkspaceResponse<T>(envelope);
    if (envelope?.ok !== true || envelope.data == null || (validate && !validate(envelope.data))) {
      throw new TeAgentApiError('Expected a Workspace CLI v1 task response.', response.status, 'WORKSPACE_INVALID_RESPONSE');
    }
    return envelope.data;
  } catch (error) {
    workspaceTaskError(error);
  }
}
