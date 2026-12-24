import { CliValidationError } from '../../core/errors.js';
import type { Command, Flag, RuntimeContext } from '../../framework/types.js';
import { optional, queryPath, requireSafeId, safeIdPattern, safeIdRegex, targetCall, targetDryRun } from './shared.js';
import { readPageJson } from './page/shared.js';
import { workspaceTargetFlags } from './target.js';
import { newExportPath, writeNewExport } from './export-file.js';

const idPattern = '^[A-Za-z0-9_-]{1,191}$';

const requiredTableFlags: Flag[] = [
  { name: 'scene-id', type: 'string', required: true, pattern: safeIdPattern, desc: 'Logical scene identifier' },
  { name: 'table-name', type: 'string', required: true, pattern: safeIdPattern, desc: 'Logical table name' },
];
const exportTableFlags: Flag[] = [
  { name: 'scene-id', type: 'string', pattern: safeIdPattern, desc: 'Logical scene identifier; required with --table true' },
  { name: 'table-name', type: 'string', pattern: safeIdPattern, desc: 'Logical table name; required with --table true' },
];
const optionalPage: Flag = { name: 'page-id', type: 'string', pattern: idPattern, desc: 'Exact saved review page ID' };

function hasExplicitFlag(ctx: RuntimeContext, name: string): boolean {
  return Boolean(ctx.has?.(name) || optional(ctx, name));
}

function resolveTable(ctx: RuntimeContext) {
  const rawScene = optional(ctx, 'sceneId');
  if (!rawScene) throw new CliValidationError('--scene-id is required.');
  const rawTable = optional(ctx, 'tableName');
  if (!rawTable) throw new CliValidationError('--table-name is required.');
  return {
    sceneId: requireSafeId(rawScene, 'scene-id'),
    tableName: requireSafeId(rawTable, 'table-name'),
  };
}

function listPath(ctx: RuntimeContext) {
  const table = resolveTable(ctx);
  const status = hasExplicitFlag(ctx, 'status') ? requireSafeId(ctx.str('status'), 'status') : undefined;
  return queryPath('/records', {
    ...table,
    status,
    cursor: optional(ctx, 'cursor'),
    limit: ctx.has?.('limit') ? ctx.num('limit') : undefined,
  });
}

export const listProposalRecords: Command = {
  service: 'workspace', resource: 'record', command: 'list', risk: 'read', sensitiveOutput: true,
  description: 'List the space table records for all owners with record IDs, versions and status. Space members can query the table.',
  flags: [
    ...workspaceTargetFlags,
    ...requiredTableFlags,
    { name: 'status', type: 'string', pattern: safeIdPattern, desc: 'Filter by record status identifier' },
    { name: 'limit', type: 'number', min: 1, max: 200, desc: 'Page size from 1 to 200' },
    { name: 'cursor', type: 'string', desc: 'Cursor returned by the previous list' },
  ],
  validate: ctx => { listPath(ctx); },
  dryRun: ctx => targetDryRun(ctx, 'GET', listPath(ctx)),
  execute: ctx => targetCall(ctx, 'GET', listPath(ctx)),
};

const rowFlag: Flag = { name: 'row-json', type: 'string', required: true, sensitive: true, desc: 'Record business fields as an inline JSON object or @file.json' };
function optionalBizKey(ctx: RuntimeContext) {
  const bizKey = ctx.str('bizKey');
  return bizKey ? { bizKey } : {};
}
function readRowJson(ctx: RuntimeContext): Record<string, unknown> {
  const raw = ctx.str('rowJson');
  const rowJson = raw ? readPageJson(ctx, 'rowJson', 256 * 1024) : ctx.json('rowJson');
  if (!rowJson || typeof rowJson !== 'object' || Array.isArray(rowJson) || !Object.keys(rowJson).length)
    throw new CliValidationError('--row-json must be a non-empty object.');
  return rowJson as Record<string, unknown>;
}
function proposalWrite(ctx: RuntimeContext, update: boolean) {
  const table = resolveTable(ctx);
  const rowJson = readRowJson(ctx);
  if (!update) return { ...table, ...optionalBizKey(ctx), rowJson };
  const expectedVersion = ctx.num('recordVersion');
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion > 2147483646)
    throw new CliValidationError('--record-version must be the exact current positive record version.');
  return { ...table, expectedVersion, rowJson };
}

export const createProposalRecord: Command = {
  service: 'workspace', resource: 'record', command: 'create', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Create a logical table record in its initial status',
  flags: [
    ...workspaceTargetFlags,
    ...requiredTableFlags,
    rowFlag,
    { name: 'biz-key', type: 'string', pattern: '^\\S(?:.{0,189}\\S)?$', maxLength: 191, sensitive: true, desc: 'Upstream business key unique within the workspace and table' },
  ],
  validate: ctx => { proposalWrite(ctx, false); },
  dryRun: ctx => targetDryRun(ctx, 'POST', '/records', { ...resolveTable(ctx), ...(ctx.str('bizKey') && { bizKey: '[redacted]' }), rowJson: '[redacted]' }),
  execute: ctx => targetCall(ctx, 'POST', '/records', proposalWrite(ctx, false)),
};

const recordPath = (ctx: RuntimeContext) => '/records/' + encodeURIComponent(ctx.str('recordId'));
export const updateProposalRecord: Command = {
  service: 'workspace', resource: 'record', command: 'update', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Update logical table business fields at the specified record version',
  flags: [
    ...workspaceTargetFlags,
    ...requiredTableFlags,
    rowFlag,
    { name: 'record-id', type: 'string', required: true, pattern: idPattern, desc: 'Authorized record ID' },
    { name: 'record-version', type: 'number', required: true, min: 1, max: 2147483646, desc: 'Current record version' },
  ],
  validate: ctx => { proposalWrite(ctx, true); },
  dryRun: ctx => targetDryRun(ctx, 'PATCH', recordPath(ctx), { ...resolveTable(ctx), expectedVersion: ctx.num('recordVersion'), rowJson: '[redacted]' }),
  execute: ctx => targetCall(ctx, 'PATCH', recordPath(ctx), proposalWrite(ctx, true)),
};

function actionBody(ctx: RuntimeContext) {
  const table = resolveTable(ctx);
  const actionId = requireSafeId(ctx.str('action'), 'action');
  const expectedVersion = ctx.num('recordVersion');
  const comment = optional(ctx, 'comment');
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion > 2147483646)
    throw new CliValidationError('--record-version must be the exact current positive record version.');
  return {
    ...table,
    expectedVersion,
    actionId,
    ...(comment && { comment }),
    ...(ctx.has?.('pageId') && optional(ctx, 'pageId') && { pageId: ctx.str('pageId') }),
  };
}
const actionPath = (ctx: RuntimeContext) => '/records/' + encodeURIComponent(ctx.str('recordId')) + '/act';
export const actOnProposal: Command = {
  service: 'workspace', resource: 'record', command: 'act', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Execute a business action on one reviewed record at its exact record version',
  flags: [
    ...workspaceTargetFlags,
    ...requiredTableFlags,
    optionalPage,
    { name: 'record-id', type: 'string', required: true, pattern: idPattern, desc: 'Authorized record ID' },
    { name: 'record-version', type: 'number', required: true, desc: 'Reviewed record version returned by record list' },
    { name: 'action', type: 'string', required: true, pattern: safeIdPattern, desc: 'Action identifier defined on the logical table' },
    { name: 'comment', type: 'string', maxLength: 1000, sensitive: true, desc: 'Review comment; required when the action requires a comment' },
  ],
  validate: ctx => { actionBody(ctx); },
  dryRun: ctx => {
    const body = actionBody(ctx);
    return targetDryRun(ctx, 'POST', actionPath(ctx), { ...body, ...(body.comment && { comment: '[redacted]' }) });
  },
  execute: ctx => targetCall(ctx, 'POST', actionPath(ctx), actionBody(ctx)),
};

function exportRequest(ctx: RuntimeContext) {
  const pageId = optional(ctx, 'pageId');
  const hasTable = ctx.bool('table');
  if (Boolean(pageId) === hasTable)
    throw new CliValidationError('Select exactly one export scope: --page-id or --table true.');
  const explicitScene = hasExplicitFlag(ctx, 'sceneId');
  const explicitTable = hasExplicitFlag(ctx, 'tableName');
  if (!pageId || hasTable) {
    const resolvedTable = resolveTable(ctx);
    return {
      path: queryPath('/records/export-confirmed', resolvedTable),
      expectedSceneId: resolvedTable.sceneId,
    };
  }
  if (explicitScene !== explicitTable) {
    throw new CliValidationError('Provide --scene-id and --table-name together when filtering a page export.');
  }
  const resolvedTable = explicitScene ? resolveTable(ctx) : undefined;
  return {
    path: queryPath('/records/export-confirmed', {
      pageId,
      ...(resolvedTable ?? {}),
    }),
    expectedSceneId: resolvedTable?.sceneId,
  };
}

type ConfirmedPackage = { schemaVersion: string; agentSpaceId: string; sceneId: string; items: unknown[]; itemCount: number; contentDigest: string };
export const exportConfirmedRecords: Command = {
  service: 'workspace', resource: 'record', command: 'export-confirmed', risk: 'read', sensitiveOutput: true,
  description: 'Save an authorized confirmed record package for a page or logical table',
  flags: [
    ...workspaceTargetFlags,
    ...exportTableFlags,
    optionalPage,
    { name: 'table', type: 'boolean', desc: 'Explicitly export table-wide confirmed results' },
    { name: 'output', type: 'string', required: true, minLength: 1, desc: 'New local JSON file; existing files are never overwritten' },
  ],
  validate: ctx => { exportRequest(ctx); newExportPath(ctx.str('output')); },
  dryRun: ctx => targetDryRun(ctx, 'GET', exportRequest(ctx).path, { output: newExportPath(ctx.str('output')) }),
  execute: async ctx => {
    const output = newExportPath(ctx.str('output'));
    const { path, expectedSceneId } = exportRequest(ctx);
    const pack = await targetCall<ConfirmedPackage>(ctx, 'GET', path);
    if (
      pack?.schemaVersion !== 'te.confirmed-package.v1' ||
      typeof pack.sceneId !== 'string' ||
      !safeIdRegex.test(pack.sceneId) ||
      (expectedSceneId !== undefined && pack.sceneId !== expectedSceneId) ||
      !Array.isArray(pack.items) ||
      pack.items.length !== pack.itemCount ||
      !pack.contentDigest
    ) {
      throw new CliValidationError('Invalid confirmed record package returned by server.');
    }
    writeNewExport(output, Buffer.from(JSON.stringify(pack)));
    return { saved: true, path: output, itemCount: pack.itemCount, contentDigest: pack.contentDigest };
  },
};
