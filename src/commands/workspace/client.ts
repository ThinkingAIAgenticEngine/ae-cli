import type { RuntimeContext } from '../../framework/types.js';
import { clearCliTokenCache } from '../../core/cli-token.js';
import { PermissionError, isApiErrorType } from '../../core/errors.js';
import { createTeAgentApiError, fetchSigned, parseResponse, TeAgentApiError } from '../../core/te-agent-client.js';
import {
  deleteAgentApi,
  getAgentApi,
  patchAgentApi,
  postAgentApi,
  putAgentApi,
  uploadAgentApi,
} from '../te-agent/api-client.js';

const DEFAULT_TE_CLAUDE_BASE_PATH = '/agent';
export const WORKSPACE_CLI_BASE_PATH = '/api/cli/workspace/v1';

function normalizeBasePath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '/') return '';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}`;
}

export function resolveWorkspaceApiBaseUrl(host: string): string {
  const base = host.replace(/\/+$/, '');
  const basePath = normalizeBasePath(
    process.env.TE_CLAUDE_BASE_PATH ?? process.env.AE_API_PREFIX ?? DEFAULT_TE_CLAUDE_BASE_PATH,
  );
  return basePath && !base.endsWith(basePath) ? `${base}${basePath}` : base;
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

export async function postWorkspaceApi<T>(
  ctx: RuntimeContext,
  path: string,
  body: unknown,
): Promise<T> {
  return unwrapWorkspaceResponse<T>(await postAgentApi(ctx, path, body));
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

const taskMessages: Record<string, string> = {
  WORKSPACE_COPY_PLAN_CHANGED: 'The copy plan changed. Preview the same scope and review it again.',
  WORKSPACE_COPY_NOT_RETRYABLE: 'No failed items are eligible for retry. Preview pending items again after resolving their dependencies.',
  WORKSPACE_COPY_TARGET_FORBIDDEN: 'The target requires Owner or Admin access.',
  WORKSPACE_COPY_TARGET_NOT_READY: 'The shared target and its dedicated sandbox must be ready.',
  WORKSPACE_COPY_PAUSED: 'Copy writes are paused. Existing tasks can still be queried.',
  WORKSPACE_PROVISION_ADMIN_REQUIRED: 'A company administrator must manage shared workspace provisioning.',
  SHARED_SANDBOX_BUDGET_EXCEEDED: 'Check the shared sandbox quota and its resource allocations.',
};

function englishTaskMessage(message: string, code?: string): string {
  if (!/[^\x00-\x7f]/.test(message)) return message;
  return (code && taskMessages[code]) || 'The Workspace service could not complete this request.';
}

// Provisioning and copy are user-scoped. A server-side preflight has a 60s budget.
export async function requestWorkspaceTaskApi<T>(
  ctx: RuntimeContext, method: 'GET' | 'POST', path: string, body?: unknown,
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
    if (envelope?.ok !== true || envelope.data == null) {
      throw new TeAgentApiError('Expected a Workspace CLI v1 task response.', response.status, 'WORKSPACE_INVALID_RESPONSE');
    }
    return envelope.data;
  } catch (error) {
    if (error instanceof PermissionError || error instanceof TeAgentApiError) {
      const message = englishTaskMessage(error.message, error.code);
      const hint = error.hint && englishTaskMessage(error.hint, error.code);
      if (error instanceof PermissionError) throw new PermissionError(message, error.code, hint, error.details);
      throw new TeAgentApiError(message, error.status, error.code, error.body, error.errorType, hint, error.details);
    }
    throw error;
  }
}
