import { CliValidationError } from '../../core/errors.js';
import type { Command, Flag, RuntimeContext } from '../../framework/types.js';
import { readPageJson } from './page/shared.js';
import { validateActionCallback } from './script.js';
import { optional, queryPath, requireSafeId, safeIdPattern, safeIdRegex, targetCall, targetDryRun } from './shared.js';
import { workspaceTargetFlags } from './target.js';

const sceneIdFlag: Flag = {
  name: 'scene-id',
  type: 'string',
  pattern: safeIdPattern,
  desc: 'Logical scene identifier',
};
const tableNameFlag: Flag = {
  name: 'table-name',
  type: 'string',
  pattern: safeIdPattern,
  desc: 'Logical table name',
};

function listMetaPath(ctx: RuntimeContext): string {
  const raw = ctx.has?.('sceneId') ? ctx.str('sceneId') : optional(ctx, 'sceneId');
  const sceneId = raw === undefined || !raw.trim() ? undefined : requireSafeId(raw, 'scene-id');
  return queryPath('/meta', { sceneId });
}

function getMetaPath(ctx: RuntimeContext): string {
  const sceneId = requireSafeId(ctx.str('sceneId'), 'scene-id');
  const tableName = requireSafeId(ctx.str('tableName'), 'table-name');
  return queryPath('/meta', { sceneId, tableName });
}

// Reject unsupported restrictions before sending a definition. Silently
// dropping them could publish data more broadly than the caller intended.
export function validateTableVisibility(schema: Record<string, unknown>) {
  const has = (value: unknown, key: string) =>
    value !== null && typeof value === 'object' && Object.hasOwn(value, key);
  if (
    has(schema.permissions, 'read') ||
    has(schema, 'read') ||
    has(schema, 'readableRoles') ||
    (Array.isArray(schema.fields) && schema.fields.some((field) => has(field, 'readableRoles')))
  ) {
    throw new CliValidationError(
      'Space members can read all business table rows and fields. Remove read restrictions only if this audience is intended. Write and action rules still apply.',
    );
  }
}

function readMetaSchema(ctx: RuntimeContext): Record<string, unknown> {
  const raw = readPageJson(ctx, 'schema', 256 * 1024);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CliValidationError('--schema must contain a JSON object.');
  }
  const schema = raw as Record<string, unknown>;
  validateTableVisibility(schema);
  if (typeof schema.sceneId !== 'string' || !safeIdRegex.test(schema.sceneId)) {
    throw new CliValidationError('Schema sceneId must match ^[A-Za-z0-9_-]{1,64}$.');
  }
  if (typeof schema.tableName !== 'string' || !safeIdRegex.test(schema.tableName)) {
    throw new CliValidationError('Schema tableName must match ^[A-Za-z0-9_-]{1,64}$.');
  }
  if (schema.tableName.startsWith('_')) {
    throw new CliValidationError('Schema tableName cannot start with an underscore.');
  }
  if (typeof schema.title !== 'string' || !schema.title.trim() || schema.title.trim().length > 120) {
    throw new CliValidationError('Schema title must be a non-empty string of at most 120 characters.');
  }
  if (!Array.isArray(schema.fields) || schema.fields.length > 200) {
    throw new CliValidationError('Schema fields must be an array of at most 200 items.');
  }
  if (schema.actions === undefined) {
    schema.actions = [];
  }
  if (!Array.isArray(schema.actions) || schema.actions.length > 64) {
    throw new CliValidationError('Schema actions must be an array of at most 64 items.');
  }
  const fieldKeys = new Set<string>();
  for (const item of schema.fields) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof (item as { key?: unknown }).key !== 'string' || !safeIdRegex.test((item as { key: string }).key)) {
      throw new CliValidationError('Every schema field must have a valid key matching ^[A-Za-z0-9_-]{1,64}$.');
    }
    const key = (item as { key: string }).key;
    if (fieldKeys.has(key)) throw new CliValidationError(`Duplicate schema field key: ${key}`);
    fieldKeys.add(key);
  }
  const actionIds = new Set<string>();
  for (const item of schema.actions) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof (item as { actionId?: unknown }).actionId !== 'string' || !safeIdRegex.test((item as { actionId: string }).actionId)) {
      throw new CliValidationError('Every schema action must have a valid actionId matching ^[A-Za-z0-9_-]{1,64}$.');
    }
    const actionId = (item as { actionId: string }).actionId;
    if (actionIds.has(actionId)) throw new CliValidationError(`Duplicate schema actionId: ${actionId}`);
    actionIds.add(actionId);
    validateActionCallback((item as { callback?: unknown }).callback, `Schema action "${actionId}" callback`);
  }
  if (schema.initialStatus !== undefined && (typeof schema.initialStatus !== 'string' || !safeIdRegex.test(schema.initialStatus))) {
    throw new CliValidationError('Schema initialStatus must match ^[A-Za-z0-9_-]{1,64}$.');
  }
  if (schema.expectedRevision !== undefined && (!Number.isInteger(schema.expectedRevision) || (schema.expectedRevision as number) < 1 || (schema.expectedRevision as number) > 2147483646)) {
    throw new CliValidationError('Schema expectedRevision must be a positive integer.');
  }
  return schema;
}

export const listMetaSchemas: Command = {
  service: 'workspace', resource: 'meta', command: 'list',
  risk: 'read', sensitiveOutput: true,
  description: 'List logical table schemas in an AgentSpace, optionally filtered by scene',
  flags: [...workspaceTargetFlags, { ...sceneIdFlag, desc: 'Optional logical scene identifier filter' }],
  validate: ctx => { listMetaPath(ctx); },
  dryRun: ctx => targetDryRun(ctx, 'GET', listMetaPath(ctx)),
  execute: ctx => targetCall(ctx, 'GET', listMetaPath(ctx)),
};

export const getMetaSchema: Command = {
  service: 'workspace', resource: 'meta', command: 'get',
  risk: 'read', sensitiveOutput: true,
  description: 'Read one AgentSpace logical table schema by scene ID and table name. For project warehouse tables use analysis sql-table.',
  flags: [
    ...workspaceTargetFlags,
    { ...sceneIdFlag, required: true },
    { ...tableNameFlag, required: true },
  ],
  validate: ctx => { getMetaPath(ctx); },
  dryRun: ctx => targetDryRun(ctx, 'GET', getMetaPath(ctx)),
  execute: ctx => targetCall(ctx, 'GET', getMetaPath(ctx)),
};

export const upsertMetaSchema: Command = {
  service: 'workspace', resource: 'meta', command: 'upsert',
  risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Create or update a logical table visible to all space members. Configure write permissions and allowed actions separately.',
  flags: [
    ...workspaceTargetFlags,
    { name: 'schema', type: 'string', required: true, desc: 'Meta schema JSON file, optionally prefixed with @, at most 256 KB' },
  ],
  validate: ctx => { readMetaSchema(ctx); },
  dryRun: ctx => targetDryRun(ctx, 'PUT', '/meta', readMetaSchema(ctx)),
  execute: ctx => targetCall(ctx, 'PUT', '/meta', readMetaSchema(ctx)),
};
