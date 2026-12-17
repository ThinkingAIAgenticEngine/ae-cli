/**
 * capability-api.ts — REST transport for capability-gateway commands.
 *
 * CLI calls the service-specific capability endpoint. Most services use the shared
 * `/api/cli/<domain>/v1/...` gateway; AI Monitor is deployed under the `/ai-monitor` base path
 * and intentionally uses `/ai-monitor/api/cli/v1/...` directly. Auth uses the `cli-token`
 * header (same as MCP transport).
 */
import { sourceLoggedFetch } from './source-logged-fetch.js';

import { clearCliTokenCache, getCliToken } from './cli-token.js';
import { safeJsonParse, stringifyJsonRequest } from './json-utils.js';
import { CliValidationError, PermissionError } from './errors.js';
import { SecureStoreAuthError } from './secure-store.js';
import { internalCallSourceHeaders } from './internal-call-source.js';
import {
  cliAgentContextHeaders,
  readCliAgentContext,
  withCliAgentContextBody,
} from './cli-agent-context.js';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { resolveTeClaudeBaseUrl } from './te-claude-base-url.js';
import { externalCliTokenRequestOptions, readExternalCliToken, signedTaskHeaders } from './external-cli-token.js';

export type CapabilityApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type CapabilityApiRequestOptions = {
  /** Cancel an in-flight request when its caller stops waiting. */
  signal?: AbortSignal;
  /** Keep strict REST business bodies unchanged while retaining context headers. */
  includeClientContextInBody?: boolean;
  /** Versioned CLI REST contract; existing capability callers remain on v1. */
  apiVersion?: 'v1' | 'v2';
  /** Actual service base URL when it differs from the host used to obtain the CLI token. */
  apiBaseUrl?: string;
  /** @deprecated Retained for source compatibility. Unauthorized requests are never retried. */
  retryOnUnauthorized?: boolean;
  /** @deprecated Invalid CLI tokens are never retried; false preserves 403 permission classification. */
  retryOnInvalidTokenForbidden?: boolean;
};

export interface CapabilityGatewaySuccess<T = any> {
  ok: true;
  data: T;
  meta?: Record<string, unknown>;
}

export class CapabilityGatewayError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly httpStatus?: number,
    readonly hint?: string,
    readonly meta?: Record<string, unknown>,
    readonly type: 'api' | 'validation' = 'api',
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CapabilityGatewayError';
  }
}

/** Build a capability endpoint with optional query params. */
export function buildCapabilityGatewayUrl(
  host: string,
  domain: string,
  pathAfterV1: string,
  queryParams: Record<string, any> = {},
  apiVersion: 'v1' | 'v2' = 'v1',
): string {
  const base = host.replace(/\/+$/, '');
  const cleanDomain = domain.replace(/^\/+|\/+$/g, '');
  const cleanPath = pathAfterV1.replace(/^\/+|\/+$/g, '');
  const gatewayPrefix = cleanDomain === 'ai-monitor'
    ? '/ai-monitor/api/cli/v1'
    : cleanDomain === '' ? `/api/cli/${apiVersion}` : `/api/cli/${cleanDomain}/${apiVersion}`;
  const url = new URL(`${base}${gatewayPrefix}/${cleanPath}`);
  for (const [key, value] of Object.entries(queryParams)) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/**
 * @deprecated Prefer `buildCapabilityGatewayUrl`. Kept for older call sites/tests that passed a
 * single action segment; maps to `v1/<action>`.
 */
export function buildApiUrl(
  host: string,
  domain: string,
  action: string,
  queryParams: Record<string, any> = {},
): string {
  return buildCapabilityGatewayUrl(host, domain, action.replace(/^\/+|\/+$/g, ''), queryParams);
}

async function permissionError(resp: Response): Promise<PermissionError> {
  const parsed = parseCapabilityResponse(await resp.text().catch(() => ''));
  const body = isRecord(parsed) ? parsed : undefined;
  const error = isRecord(body?.error) ? body.error : undefined;
  const message = error?.message || (typeof body?.error === 'string' ? body.error : undefined) || body?.message;
  const code = nonEmptyString(error?.code) ?? nonEmptyString(body?.code);
  return new PermissionError(
    typeof message === 'string' && message ? message : 'Permission denied for this resource (HTTP 403)',
    code,
    nonEmptyString(error?.hint) ?? nonEmptyString(body?.hint),
    undefined,
    isRecord(body?.meta) ? body.meta : undefined,
  );
}

function isInvalidCliTokenMessage(message: string): boolean {
  return /\byour token is invalid\b/i.test(message)
    || /\bcli[-_\s]?token\b.*\binvalid\b/i.test(message)
    || /\binvalid\b.*\bcli[-_\s]?token\b/i.test(message);
}

function parseCapabilityResponse(text: string): any {
  if (!text) return undefined;
  try {
    return safeJsonParse(text);
  } catch {
    return text;
  }
}

function isCommunityGatewayRequest(domain: string, pathAfterV1: string): boolean {
  return domain.replace(/^\/+|\/+$/g, '') === 'community'
    || /^capabilities\/community\./.test(pathAfterV1.replace(/^\/+/, ''));
}

function parseCapabilityEnvelope(body: any, acceptCommunityLegacyEnvelope = false): CapabilityGatewaySuccess {
  if (body == null) {
    throw new CapabilityGatewayError('Empty capability gateway response');
  }
  if (typeof body.ok === 'boolean') {
    if (body.ok) {
      return {
        ok: true,
        data: body.data,
        ...(isRecord(body.meta) ? { meta: body.meta } : {}),
      };
    }
    const err = body.error ?? {};
    const code = nonEmptyString(err.code);
    const message = nonEmptyString(err.message) ?? code ?? 'Capability gateway request failed';
    const hint = nonEmptyString(err.hint);
    throw new CapabilityGatewayError(
      message,
      code,
      err.http_status ?? err.httpStatus,
      hint,
      isRecord(body.meta) ? body.meta : undefined,
      err.type === 'validation' ? 'validation' : 'api',
      isRecord(err.details) ? err.details : undefined,
    );
  }
  const legacyReturnCode = acceptCommunityLegacyEnvelope ? body.return_code ?? body.returnCode : undefined;
  if (legacyReturnCode !== undefined && Number(legacyReturnCode) !== 0) {
    const code = String(legacyReturnCode);
    const rawMessage = nonEmptyString(body.return_message)
      ?? nonEmptyString(body.returnMessage)
      ?? nonEmptyString(body.message);
    const message = safeLegacyErrorMessage(rawMessage, code);
    throw new CapabilityGatewayError(
      message,
      code,
      undefined,
      'The community service returned a legacy error envelope. Verify that the capability gateway route is deployed on the current host.',
      { legacy_return_code: legacyReturnCode },
    );
  }
  if (legacyReturnCode !== undefined && Number(legacyReturnCode) === 0 && 'data' in body) {
    return { ok: true, data: body.data };
  }
  return { ok: true, data: body };
}

function safeLegacyErrorMessage(message: string | undefined, code: string): string {
  if (!message || /\n\s*at\s|stacktrace|\.java:\d+/i.test(message)) {
    return `Capability service request failed (legacy return code ${code})`;
  }
  return message.slice(0, 500);
}

function unwrapCapabilityEnvelope(body: any, acceptCommunityLegacyEnvelope = false): any {
  return parseCapabilityEnvelope(body, acceptCommunityLegacyEnvelope).data;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function buildCapabilityHttpError(resp: Response, body: any): CapabilityGatewayError {
  const fallback = `Capability gateway HTTP error: ${resp.status} ${resp.statusText}`.trim();

  if (body && typeof body === 'object') {
    const err = body.error ?? body.data?.error ?? body;
    const code = nonEmptyString(err.code) ?? nonEmptyString(err.errorCode) ?? nonEmptyString(body.code);
    const message = nonEmptyString(err.message) ?? nonEmptyString(body.message);
    const hint = nonEmptyString(err.hint) ?? nonEmptyString(body.hint);
    const details = [code, message, hint ? `Hint: ${hint}` : undefined].filter(Boolean);

    if (details.length > 0) {
      return new CapabilityGatewayError(
        message ?? fallback,
        code,
        resp.status,
        hint,
        isRecord(body.meta) ? body.meta : undefined,
        err.type === 'validation' ? 'validation' : 'api',
        isRecord(err.details) ? err.details : undefined,
      );
    }
  }

  if (typeof body === 'string' && body.trim()) {
    return new CapabilityGatewayError(`${fallback}: ${body.slice(0, 500)}`, undefined, resp.status);
  }

  return new CapabilityGatewayError(fallback, undefined, resp.status);
}

async function throwCapabilityHttpError(resp: Response): Promise<never> {
  const body = parseCapabilityResponse(await resp.text());
  const error = buildCapabilityHttpError(resp, body);
  if (resp.status === 401) {
    throw new SecureStoreAuthError(
      `${error.message}. The stored CLI token is invalid or expired; run: ae-cli auth login`,
    );
  }
  throw error;
}

// Bind mutations to the same run as workspace page writes. A signed task must
// never fall back to a standalone login or share its grant with another service.
function thingsWriteHeaders(host: string, url: string, domain: string, method: CapabilityApiMethod) {
  if (domain !== 'things' || method === 'GET') return {};
  const external = readExternalCliToken(host);
  const task = external?.taskContext;
  if (!task) {
    if (process.env.TE_AGENT_CONVERSATION_ID?.trim()) {
      throw new CliValidationError('This chat needs a signed run context for Things writes.', {
        code: 'THING_RUN_CONTEXT_REQUIRED',
      });
    }
    return {};
  }
  const endpoint = new URL(url);
  const expected = new URL(resolveTeClaudeBaseUrl(external.url) + '/api/cli/things/v1/');
  if (endpoint.origin !== new URL(external.url).origin || !endpoint.pathname.startsWith(expected.pathname)) {
    throw new CliValidationError('Unexpected Things write endpoint for the current run.');
  }
  return signedTaskHeaders(task);
}

// Limit task proof to authenticated snapshot reads. Live reads and target resolution use only the CLI token.
function thingSnapshotHeaders(url: string, method: CapabilityApiMethod, token: string): Record<string, string> {
  if (method !== 'GET' || !url.includes('/api/cli/things/v1/')) return {};
  const endpoint = new URL(url);
  const binding = endpoint.pathname.endsWith('/api/cli/things/v1/current-run') && !endpoint.search;
  const snapshot = /\/api\/cli\/things\/v1\/agent-spaces\/[\w-]+\/things\/[\w-]+\/context$/.test(endpoint.pathname)
    && endpoint.searchParams.has('runId');
  if (!binding && !snapshot) return {};
  const external = readExternalCliToken();
  const task = external?.taskContext;
  if (!task || external.token !== token || new URL(external.url).origin !== endpoint.origin) return {};
  return signedTaskHeaders(task);
}

async function requestOnce(
  url: string,
  method: CapabilityApiMethod,
  token: string,
  taskHeaders: Record<string, string>,
  body: any,
  accept = 'application/json',
  includeClientContextInBody = true,
  signal?: AbortSignal,
): Promise<Response> {
  const agentContext = readCliAgentContext();
  const headers: Record<string, string> = {
    'cli-token': token,
    'Accept': accept,
    ...taskHeaders,
    ...internalCallSourceHeaders(),
    ...cliAgentContextHeaders(agentContext),
    ...thingSnapshotHeaders(url, method, token),
  };
  const init: RequestInit = { method, headers };
  if (body !== undefined && method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    init.body = stringifyJsonRequest(includeClientContextInBody ? withCliAgentContextBody(body, agentContext) : body);
  }
  return sourceLoggedFetch(url, {
    ...init,
    ...externalCliTokenRequestOptions(url),
    ...(signal ? { redirect: 'error' as const } : {}),
    signal,
  });
}

async function requestMultipartOnce(url: string, token: string, form: FormData): Promise<Response> {
  return sourceLoggedFetch(url, {
    method: 'POST',
    ...externalCliTokenRequestOptions(url),
    headers: {
      'cli-token': token,
      'Accept': 'application/json',
      ...internalCallSourceHeaders(),
      ...cliAgentContextHeaders(),
    },
    body: form,
  });
}

async function requestDownloadOnce(url: string, token: string): Promise<Response> {
  return sourceLoggedFetch(url, {
    method: 'GET',
    ...externalCliTokenRequestOptions(url),
    headers: {
      'cli-token': token,
      'Accept': '*/*',
      ...internalCallSourceHeaders(),
      ...cliAgentContextHeaders(),
    },
  });
}

async function callGateway(
  host: string,
  domain: string,
  pathAfterV1: string,
  method: CapabilityApiMethod,
  body?: any,
  queryParams: Record<string, any> = {},
  options: CapabilityApiRequestOptions = {},
): Promise<any> {
  return (await callGatewayWithEnvelope(host, domain, pathAfterV1, method, body, queryParams, options)).data;
}

async function callGatewayWithEnvelope(
  host: string,
  domain: string,
  pathAfterV1: string,
  method: CapabilityApiMethod,
  body?: any,
  queryParams: Record<string, any> = {},
  options: CapabilityApiRequestOptions = {},
): Promise<CapabilityGatewaySuccess> {
  const url = buildCapabilityGatewayUrl(options.apiBaseUrl ?? host, domain, pathAfterV1, queryParams, options.apiVersion);
  const taskHeaders = thingsWriteHeaders(host, url, domain, method);
  const token = await getCliToken(host, options.signal);

  options.signal?.throwIfAborted();
  let resp = await requestOnce(url, method, token, taskHeaders, body, 'application/json', options.includeClientContextInBody, options.signal);
  // Explicit opt-in only: reread host-scoped credentials once without minting or deleting them.
  if (resp.status === 401 && options.retryOnUnauthorized === true) {
    await resp.body?.cancel();
    clearCliTokenCache(host);
    resp = await requestOnce(url, method, await getCliToken(host, options.signal), taskHeaders, body, 'application/json', options.includeClientContextInBody, options.signal);
  }
  if (resp.status === 403) {
    const error = await permissionError(resp);
    if (options.retryOnInvalidTokenForbidden !== false && isInvalidCliTokenMessage(error.message)) {
      throw new SecureStoreAuthError(
        `${error.message} Run: ae-cli auth login`,
      );
    }
    throw error;
  }
  if (!resp.ok) {
    await throwCapabilityHttpError(resp);
  }

  return parseCapabilityEnvelope(
    parseCapabilityResponse(await resp.text()), isCommunityGatewayRequest(domain, pathAfterV1),
  );
}

export async function fetchCapabilityGateway(
  host: string,
  domain: string,
  pathAfterV1: string,
  method: CapabilityApiMethod = 'GET',
  body?: any,
  accept = 'application/json',
  options: CapabilityApiRequestOptions = {},
): Promise<Response> {
  const url = buildCapabilityGatewayUrl(options.apiBaseUrl ?? host, domain, pathAfterV1, {}, options.apiVersion);
  const taskHeaders = thingsWriteHeaders(host, url, domain, method);
  const token = await getCliToken(host, options.signal);

  const resp = await requestOnce(url, method, token, taskHeaders, body, accept, options.includeClientContextInBody, options.signal);

  if (resp.status === 403) {
    const error = await permissionError(resp);
    if (isInvalidCliTokenMessage(error.message)) {
      throw new SecureStoreAuthError(`${error.message} Run: ae-cli auth login`);
    }
    throw error;
  }
  if (!resp.ok) {
    await throwCapabilityHttpError(resp);
  }

  return resp;
}

export async function requestCapabilityGateway(
  host: string,
  domain: string,
  pathAfterV1: string,
  method: CapabilityApiMethod = 'GET',
  body?: any,
  options: CapabilityApiRequestOptions = {},
): Promise<any> {
  const resp = await fetchCapabilityGateway(host, domain, pathAfterV1, method, body, 'application/json', options);
  return unwrapCapabilityEnvelope(
    parseCapabilityResponse(await resp.text()), isCommunityGatewayRequest(domain, pathAfterV1),
  );
}

export async function requestCapabilityGatewayWithEnvelope(
  host: string,
  domain: string,
  pathAfterV1: string,
  method: CapabilityApiMethod = 'GET',
  body?: any,
  options: CapabilityApiRequestOptions = {},
): Promise<CapabilityGatewaySuccess> {
  const resp = await fetchCapabilityGateway(host, domain, pathAfterV1, method, body, 'application/json', options);
  return parseCapabilityEnvelope(
    parseCapabilityResponse(await resp.text()), isCommunityGatewayRequest(domain, pathAfterV1),
  );
}

export async function listCapabilities(host: string, domain: string, projectId?: number): Promise<any> {
  return callGateway(host, domain, 'capabilities', 'GET', undefined, { project_id: projectId });
}

export async function listCapabilitiesWithEnvelope(host: string, domain: string, projectId?: number): Promise<CapabilityGatewaySuccess> {
  return callGatewayWithEnvelope(host, domain, 'capabilities', 'GET', undefined, { project_id: projectId });
}

export async function inspectCapabilityWithEnvelope(
  host: string,
  domain: string,
  capabilityId: string,
  projectId?: number,
): Promise<CapabilityGatewaySuccess> {
  return callGatewayWithEnvelope(host, domain, `capabilities/${capabilityId}`, 'GET', undefined, { project_id: projectId });
}

export async function inspectCapability(
  host: string,
  domain: string,
  capabilityId: string,
  projectId?: number,
): Promise<any> {
  return callGateway(
    host,
    domain,
    `capabilities/${capabilityId}`,
    'GET',
    undefined,
    { project_id: projectId },
  );
}

export async function executeCapability(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
  options: CapabilityApiRequestOptions = {},
): Promise<any> {
  return callGateway(host, domain, `capabilities/${capabilityId}/execute`, 'POST', { input }, {}, options);
}

export async function executeCapabilityWithEnvelope(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
  options: CapabilityApiRequestOptions = {},
): Promise<CapabilityGatewaySuccess> {
  return callGatewayWithEnvelope(host, domain, `capabilities/${capabilityId}/execute`, 'POST', { input }, {}, options);
}

export async function dryRunCapability(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
): Promise<any> {
  return callGateway(host, domain, `capabilities/${capabilityId}/dry-run`, 'POST', { input });
}

export async function dryRunCapabilityWithEnvelope(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
): Promise<CapabilityGatewaySuccess> {
  return callGatewayWithEnvelope(host, domain, `capabilities/${capabilityId}/dry-run`, 'POST', { input });
}

export async function validateCapabilityWithEnvelope(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
): Promise<CapabilityGatewaySuccess> {
  return callGatewayWithEnvelope(host, domain, `capabilities/${capabilityId}/validate`, 'POST', { input });
}

/**
 * Parameter-focused pre-check: validates/normalizes input shape without executing business logic.
 * Prefer this when iterating on complex payloads (nested objects, QP, share payloads).
 * Unlike dry-run, the successful response is centered on `valid` + `normalized_input`
 * (no risk / output_mode / supports_cancel preview). Server still authenticates the caller.
 */
export async function validateCapability(
  host: string,
  domain: string,
  capabilityId: string,
  input: Record<string, unknown> = {},
): Promise<any> {
  return callGateway(host, domain, `capabilities/${capabilityId}/validate`, 'POST', { input });
}

export async function uploadInputFile(
  host: string,
  domain: string,
  projectId: number,
  purpose: string,
  filePath: string,
): Promise<any> {
  const fileBytes = await readFile(filePath);
  const filename = basename(filePath);
  return uploadInputFileBytes(host, domain, projectId, purpose, fileBytes, filename,
    inputFileContentType(filename));
}

function inputFileContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

export async function uploadInputFileBytes(
  host: string,
  domain: string,
  projectId: number,
  purpose: string,
  bytes: Uint8Array | ArrayBuffer,
  filename: string,
  contentType = 'application/octet-stream',
): Promise<any> {
  const url = buildCapabilityGatewayUrl(host, domain, 'input-files');
  const fileBuffer = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const form = new FormData();
  form.append('project_id', String(projectId));
  form.append('purpose', purpose);
  form.append('file', new Blob([fileBuffer], { type: contentType }), filename);

  const token = await getCliToken(host);
  const resp = await requestMultipartOnce(url, token, form);

  if (resp.status === 403) {
    const error = await permissionError(resp);
    if (isInvalidCliTokenMessage(error.message)) {
      throw new SecureStoreAuthError(`${error.message} Run: ae-cli auth login`);
    }
    throw error;
  }
  if (!resp.ok) {
    await throwCapabilityHttpError(resp);
  }

  return unwrapCapabilityEnvelope(
    parseCapabilityResponse(await resp.text()), isCommunityGatewayRequest(domain, 'input-files'),
  );
}

export interface CapabilityArtifactDownload {
  bytes: Buffer;
  contentType?: string;
  contentDisposition?: string;
}

export async function downloadCapabilityArtifact(
  host: string,
  domain: string,
  runId: string,
  artifactId: string,
): Promise<CapabilityArtifactDownload> {
  const url = buildCapabilityGatewayUrl(
    host,
    domain,
    `runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}/download`,
  );
  const token = await getCliToken(host);
  const resp = await requestDownloadOnce(url, token);

  if (resp.status === 403) {
    const error = await permissionError(resp);
    if (isInvalidCliTokenMessage(error.message)) {
      throw new SecureStoreAuthError(`${error.message} Run: ae-cli auth login`);
    }
    throw error;
  }
  if (!resp.ok) {
    await throwCapabilityHttpError(resp);
  }

  return {
    bytes: Buffer.from(await resp.arrayBuffer()),
    contentType: resp.headers.get('content-type') ?? undefined,
    contentDisposition: resp.headers.get('content-disposition') ?? undefined,
  };
}

/**
 * Generic capability-gateway call. GET sends `params` as query string; POST sends JSON body.
 * @deprecated Prefer listCapabilities / inspectCapability / executeCapability / dryRunCapability / validateCapability.
 */
export async function callCapabilityApi(
  host: string,
  domain: string,
  action: string,
  method: CapabilityApiMethod = 'POST',
  params: Record<string, any> = {},
  options: CapabilityApiRequestOptions = {},
): Promise<any> {
  const isGet = method === 'GET';
  if (isGet) {
    return callGateway(host, domain, action.replace(/^\/+|\/+$/g, ''), 'GET', undefined, {}, options);
  }
  return callGateway(host, domain, action.replace(/^\/+|\/+$/g, ''), method, params, {}, options);
}
