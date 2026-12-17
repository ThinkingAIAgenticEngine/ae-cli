import fs from 'node:fs';
import { CliValidationError } from '../../core/errors.js';
import type { RuntimeContext } from '../../framework/types.js';
import {
  buildWorkspaceCliUrl,
  deleteWorkspaceApi,
  getWorkspaceApi,
  patchWorkspaceApi,
  postWorkspaceApi,
  putWorkspaceApi,
} from './client.js';
import {
  previewWorkspaceResourcePath,
  resolveWorkspaceTarget,
  workspaceResourcePath,
  workspaceTargetPath,
} from './target.js';

export const WORKSPACE_SERVICE = 'workspace';
export const safeIdPattern = '^[A-Za-z0-9_-]{1,64}$';
export const safeIdRegex = /^[A-Za-z0-9_-]{1,64}$/;
export const datasourceKeyRegex = /^[a-zA-Z][a-zA-Z0-9_-]{0,119}$/;
export const allowedDatasourceKinds = new Set(['ae-report', 'asset', 'shell', 'app-table', 'warehouse-sql']);

export function normalizeBinding(mapping: Record<string, unknown>): Record<string, unknown> {
  if (mapping.kind !== 'app-table') return mapping;
  if (mapping.recordMode !== undefined && mapping.recordMode !== 'read' && mapping.recordMode !== 'edit') {
    throw new CliValidationError('app-table recordMode must be read or edit.');
  }
  return { ...mapping, recordMode: mapping.recordMode ?? 'read' };
}

export function bindingPreview(mapping: Record<string, unknown>) {
  const { key, kind, datasetId, sceneId, tableName, recordMode } = mapping;
  return { key, kind, datasetId, ...(kind === 'app-table' && { sceneId, tableName, recordMode }) };
}

const MAX_PARAMETER_BINDINGS = 30;
const forbiddenNames = new Set(['__proto__', 'constructor', 'prototype']);
const safeBindingIdRegex = /^[A-Za-z0-9_-]{1,120}$/;

export type ParameterBinding = {
  controlId: string;
  targetKey: string;
  paramName: string;
};

export function isSafeDatasourceKey(value: unknown): value is string {
  return typeof value === 'string' && datasourceKeyRegex.test(value) && !forbiddenNames.has(value);
}

export function requireSafeId(value: string, flag: string): string {
  const trimmed = value.trim();
  if (!safeIdRegex.test(trimmed)) {
    throw new CliValidationError(`--${flag} must match ${safeIdPattern}.`);
  }
  return trimmed;
}

export function readBoundedRegularText(
  filePath: string,
  limit: number,
  label: string,
  messages?: { empty?: string; tooLarge?: string; unreadable?: string },
): string {
  let fd: number | undefined;
  let bytes: Buffer;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    if (!fs.fstatSync(fd).isFile()) throw new Error('not a regular file');
    const chunks: Buffer[] = [];
    let total = 0;
    while (total <= limit) {
      const chunk = Buffer.alloc(Math.min(65536, limit + 1 - total));
      const read = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (!read) break;
      chunks.push(chunk.subarray(0, read));
      total += read;
    }
    if (total === 0) throw new CliValidationError(messages?.empty ?? `${label} must not be empty.`);
    if (total > limit) throw new CliValidationError(messages?.tooLarge ?? `${label} exceeds ${limit} bytes.`);
    bytes = Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof CliValidationError) throw error;
    throw new CliValidationError(messages?.unreadable ?? `${label} must be a readable regular UTF-8 file.`);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new CliValidationError(`${label} must be valid UTF-8 text.`);
  }
}

export function readJsonObject(filePath: string, label: string, limit = 256 * 1024): Record<string, unknown> {
  const text = readBoundedRegularText(filePath, limit, label);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CliValidationError(`${label} must be valid JSON.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CliValidationError(`${label} must contain a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

export function validateParameterBindings(raw: unknown, label = '--parameter-bindings'): ParameterBinding[] {
  if (!Array.isArray(raw)) {
    throw new CliValidationError(`${label} must be a JSON array of { controlId, targetKey, paramName } objects.`);
  }
  if (raw.length > MAX_PARAMETER_BINDINGS) {
    throw new CliValidationError(`${label} supports at most ${MAX_PARAMETER_BINDINGS} bindings.`);
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new CliValidationError(`${label}[${idx}] must be an object.`);
    }
    const record = item as Record<string, unknown>;
    const controlId = typeof record.controlId === 'string' ? record.controlId.trim() : '';
    const targetKey = typeof record.targetKey === 'string' ? record.targetKey.trim() : '';
    const paramName = typeof record.paramName === 'string' ? record.paramName.trim() : '';
    if (!safeBindingIdRegex.test(controlId) || forbiddenNames.has(controlId)) {
      throw new CliValidationError(`${label}[${idx}].controlId must be a safe identifier (1..120 chars of [A-Za-z0-9_-]).`);
    }
    if (!isSafeDatasourceKey(targetKey)) {
      throw new CliValidationError(`${label}[${idx}].targetKey must be a valid page datasource key.`);
    }
    if (!safeBindingIdRegex.test(paramName) || forbiddenNames.has(paramName)) {
      throw new CliValidationError(`${label}[${idx}].paramName must be a safe parameter name (1..120 chars of [A-Za-z0-9_-]).`);
    }
    return { controlId, targetKey, paramName };
  });
}

export function optional(ctx: RuntimeContext, name: string): string | undefined {
  const value = ctx.str(name).trim();
  return value || undefined;
}

export function queryPath(
  base: string,
  values: Record<string, string | number | boolean | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function assertOneOf(
  flag: string,
  value: string | undefined,
  allowed: readonly string[],
): void {
  if (value && !allowed.includes(value)) {
    throw new CliValidationError(`--${flag} must be one of: ${allowed.join(', ')}`);
  }
}

export function targetDryRun(
  ctx: RuntimeContext,
  method: string,
  suffix: string,
  body?: unknown,
) {
  return {
    method,
    url: buildWorkspaceCliUrl(ctx, previewWorkspaceResourcePath(ctx, suffix)),
    params: { target_url: buildWorkspaceCliUrl(ctx, workspaceTargetPath(ctx)) },
    ...(body === undefined ? {} : { body }),
  };
}

export async function targetCall<T>(
  ctx: RuntimeContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  suffix: string,
  body?: unknown,
): Promise<T> {
  const target = await resolveWorkspaceTarget(ctx);
  const path = workspaceResourcePath(target.agentSpaceId, suffix);
  if (method === 'GET') return getWorkspaceApi<T>(ctx, path);
  if (method === 'POST') return postWorkspaceApi<T>(ctx, path, body ?? {});
  if (method === 'PATCH') return patchWorkspaceApi<T>(ctx, path, body ?? {});
  if (method === 'PUT') return putWorkspaceApi<T>(ctx, path, body ?? {});
  return deleteWorkspaceApi<T>(ctx, path);
}
