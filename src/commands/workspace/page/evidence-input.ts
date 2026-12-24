import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { readExternalCliToken } from '../../../core/external-cli-token.js';
import { CliValidationError } from '../../../core/errors.js';

export type Obj = Record<string, unknown>;
export function object(value: unknown): value is Obj {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 120;
}
export function key(value: unknown): value is string {
  return (
    label(value) && /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) && !['constructor', 'prototype'].includes(value)
  );
}
export function only(item: Obj, keys: string[]) {
  return Object.keys(item).every((k) => keys.includes(k));
}
export function validAppTable(mapping: Obj) {
  const { sceneId, recordMode, statusFilter, limit, columnMap } = mapping;
  return (
    only(mapping, [
      'kind', 'key', 'datasetId', 'recordMode', 'sceneId', 'tableName', 'statusFilter',
      'limit', 'columnMap',
    ]) &&
    key(mapping.key) && key(mapping.datasetId) && key(mapping.tableName) &&
    typeof sceneId === 'string' && /^[A-Za-z0-9_-]{1,191}$/.test(sceneId) &&
    (recordMode === undefined || recordMode === 'read' || recordMode === 'edit') &&
    (limit === undefined || (typeof limit === 'number' && Number.isInteger(limit) && limit >= 1 && limit <= 1000)) &&
    (statusFilter === undefined || (Array.isArray(statusFilter) && statusFilter.length <= 20 && statusFilter.every(label))) &&
    (columnMap === undefined || (object(columnMap) && Object.entries(columnMap).every(([k, v]) => key(k) && label(v))))
  );
}
function hasInputs(mapping: Obj, options: { requireFingerprint: boolean; requireScriptDigest: boolean }) {
  const { requireFingerprint, requireScriptDigest } = options;
  const project =
    typeof mapping.projectId === 'number' && Number.isSafeInteger(mapping.projectId) && mapping.projectId > 0;
  switch (mapping.kind) {
    case 'app-table':
      return validAppTable(mapping);
    case 'asset':
      return typeof mapping.assetPath === 'string' && !!mapping.assetPath.trim();
    case 'warehouse-sql':
      return (
        only(mapping, [
          'kind',
          'key',
          'datasetId',
          'projectId',
          'sql',
          'zoneOffset',
          'watermarkColumn',
          'params',
        ]) &&
        (mapping.zoneOffset === undefined ||
          mapping.zoneOffset === 99 ||
          (typeof mapping.zoneOffset === 'number' &&
            Number.isInteger(mapping.zoneOffset) &&
            mapping.zoneOffset >= -12 &&
            mapping.zoneOffset <= 14)) &&
        project &&
        typeof mapping.sql === 'string' &&
        !!mapping.sql.trim() &&
        mapping.sql.length <= 20000
      );
    case 'ae-report':
      return (
        project &&
        object(mapping.mapping) &&
        mapping.mapping.datasetId === mapping.datasetId &&
        typeof mapping.mapping.reportId === 'number' &&
        Number.isSafeInteger(mapping.mapping.reportId) &&
        mapping.mapping.reportId > 0 &&
        (mapping.fingerprint === undefined
          ? !requireFingerprint
          : typeof mapping.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(mapping.fingerprint))
      );
    case 'shell':
      return (
        typeof mapping.scriptPath === 'string' &&
        !!mapping.scriptPath.trim() &&
        (mapping.scriptDigest === undefined
          ? !requireScriptDigest
          : typeof mapping.scriptDigest === 'string' && /^sha256:[0-9a-f]{64}$/.test(mapping.scriptDigest))
      );
    default:
      return false;
  }
}

export function evidenceId(value: unknown): value is string {
  return typeof value === 'string' && /^ev1_[a-f0-9]{24}_[a-f0-9]{16}_[\w-]{43}$/.test(value);
}

const projectId = z.number().int().positive();
const pathId = z.string().min(1).max(500).refine((name) =>
  name.trim() === name && !/[\\:\p{Cc}]/u.test(name) &&
  name.split('/').every((part) => part && part !== '.' && part !== '..'));
const tableSegment = String.raw`(?:[\p{L}\p{N}_ #$@:-]+|"(?:[\p{L}\p{N}_ .#$@:-]|"")+")`;
const tableName = new RegExp('^' + tableSegment + '(?:\\.' + tableSegment + '){0,2}$', 'u');
function canonicalTableId(id: string) {
  if (id !== id.trim() || !tableName.test(id)) return false;
  for (const [segment] of id.matchAll(new RegExp(tableSegment, 'gu'))) {
    if (!segment.trim() || (segment.startsWith('"') && !/[."]/.test(segment.slice(1, -1)))) return false;
  }
  return true;
}

const sourceList = z.array(z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('warehouse-sql'), projectId,
    id: z.string().max(1024).refine(canonicalTableId) }),
  z.strictObject({ kind: z.literal('ae-report'), projectId,
    id: z.string().regex(/^[1-9]\d*$/).refine((id) => Number.isSafeInteger(Number(id))) }),
  z.strictObject({ kind: z.literal('app-table'),
    id: z.string().regex(/^[A-Za-z0-9_-]{1,191}\/[A-Za-z][A-Za-z0-9_-]{0,119}$/).refine((id) => key(id.split('/')[1])) }),
  z.strictObject({ kind: z.literal('asset'), id: pathId.endsWith('.json') }),
])).min(1).max(20);

// These are identifiers only. The service verifies access to each actual object.
function querySourceId(mapping: Obj): Obj | undefined {
  const { kind, projectId } = mapping;
  if (kind === 'app-table') return { kind, id: mapping.sceneId + '/' + mapping.tableName };
  if (kind === 'ae-report' && object(mapping.mapping)) return { kind, projectId, id: String(mapping.mapping.reportId) };
  if (kind === 'asset') return { kind, id: mapping.assetPath };
  if (kind === 'warehouse-sql') return { kind, projectId };
}

function parseSourceIds(value: unknown, current: Obj | undefined) {
  const parsed = sourceList.safeParse(value);
  const error = new CliValidationError('sourceIds must list 1–20 distinct source objects including the current source.');
  if (!current || !parsed.success) throw error;
  const ids = new Set(parsed.data.map(evidenceDigest));
  // The platform checks the actual warehouse table against the selected object.
  const included = current.kind === 'warehouse-sql'
    ? parsed.data.some(item => item.kind === 'warehouse-sql' && item.projectId === current.projectId)
    : ids.has(evidenceDigest(current));
  if (ids.size !== parsed.data.length || !included) throw error;
  return parsed.data;
}

const followUp = z.strictObject({
  queryId: z.string().refine(evidenceId),
  fields: z.array(z.string().regex(/^[\p{L}_][\p{L}\p{N}_]{0,127}$/u)).min(1).max(20)
    .refine((names) => new Set(names.map((name) => name.toLowerCase())).size === names.length),
  includeBase: z.literal(true).optional(),
});

export type EvidenceInputOptions = {
  /** Standalone read-evidence requires existingPage for shell mappings; declarative page writes omit it. */
  requireShellExistingPage?: boolean;
};

// The one-off read and page creation use the same source contract. Do not probe
// another catalog on a shape error or retry an invalid receipt as a fresh read.
export function validateEvidenceInput(query: Obj, options: EvidenceInputOptions = {}) {
  const { requireShellExistingPage = true } = options;
  const { mapping, dataset, params, window, existingPage, fresh, reuse, basedOn, sourceIds } = query;
  if (
    !object(mapping) ||
    !key(mapping.key) ||
    !object(dataset) ||
    !key(dataset.id) ||
    !Array.isArray(dataset.columns) ||
    !dataset.columns.length ||
    mapping.datasetId !== dataset.id
  ) {
    throw new CliValidationError(
      'Supply dataset.id and columns, a mapping.key and the same mapping.datasetId.',
    );
  }
  if (!requireShellExistingPage && (reuse !== undefined || basedOn !== undefined)) {
    throw new CliValidationError(
      'Declarative dataset queries only support mapping, params, window, fresh, and sourceIds; reuse and basedOn are only supported by read-evidence.',
    );
  }
  if (params !== undefined && mapping.kind !== 'warehouse-sql') {
    throw new CliValidationError('params is only supported for warehouse-sql mappings.');
  }
  if (window !== undefined && mapping.kind !== 'ae-report') {
    throw new CliValidationError('window is only supported for ae-report mappings.');
  }
  if (existingPage !== undefined && mapping.kind !== 'shell') {
    throw new CliValidationError('existingPage is only valid for shell mappings.');
  }
  if (requireShellExistingPage && mapping.kind === 'shell' && !object(existingPage)) {
    throw new CliValidationError(
      'shell read-evidence requires existingPage ({ id, version }) for an already bound page.',
    );
  }
  if (
    !hasInputs(mapping, {
      requireFingerprint: requireShellExistingPage,
      requireScriptDigest: !requireShellExistingPage,
    })
  ) {
    const hintByKind: Record<string, string> = {
      'warehouse-sql': 'warehouse-sql mapping requires positive integer projectId and non-empty sql.',
      'ae-report': requireShellExistingPage
        ? 'ae-report mapping requires positive integer projectId, 64-hex fingerprint, and nested mapping (reportId, datasetId, scope, titles, columns, keyColumns).'
        : 'ae-report mapping requires positive integer projectId, nested mapping (reportId, datasetId, scope, titles, columns, keyColumns), and optional 64-hex fingerprint (server recomputes/verifies).',
      'app-table': 'app-table mapping requires sceneId and tableName (optional recordMode, statusFilter, limit, columnMap).',
      asset: 'asset mapping requires workspace-relative .json assetPath.',
      shell: requireShellExistingPage
        ? 'shell mapping requires valid scriptPath (optional sha256:<64-hex> scriptDigest).'
        : 'shell mapping requires valid scriptPath and scriptDigest (sha256:<64-hex>).',
    };
    throw new CliValidationError(
      'Invalid dataset source: ' +
        (hintByKind[String(mapping.kind)] ??
          `unsupported or incomplete mapping.kind "${String(mapping.kind ?? '')}". Use warehouse-sql, ae-report, app-table, asset, or shell.`),
    );
  }
  if (
    basedOn !== undefined && (
      mapping.kind !== 'warehouse-sql' || fresh !== undefined || reuse !== undefined ||
      params !== undefined || mapping.params !== undefined ||
      !followUp.safeParse(basedOn).success
    )
  ) {
    throw new CliValidationError(
      'basedOn needs the original signed queryId and 1–20 distinct warehouse fields. Omit params, fresh and reuse. ' +
      'Add includeBase:true only when the total may also be read.',
    );
  }
  if (sourceIds !== undefined) query.sourceIds = parseSourceIds(sourceIds, querySourceId(mapping));
  if (fresh !== undefined && typeof fresh !== 'boolean')
    throw new CliValidationError('fresh must be boolean.');
  if (reuse !== undefined) {
    if (fresh) throw new CliValidationError('For a fresh observation omit the previous reuse receipt.');
    if (
      !object(reuse) ||
      !object(reuse.source) ||
      reuse.source.kind !== 'query' ||
      !evidenceId(reuse.source.queryId) ||
      !object(reuse.dataset) ||
      reuse.dataset.id !== dataset.id ||
      !Array.isArray(reuse.source.datasetIds) ||
      reuse.source.datasetIds.length !== 1 ||
      reuse.source.datasetIds[0] !== dataset.id ||
      typeof reuse.reuseProof !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(reuse.reuseProof)
    ) {
      throw new CliValidationError(
        'reuse needs the original dataset, source and reuseProof for that same dataset.',
      );
    }
  }
  return mapping;
}

export function evidenceDigest(value: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_, item) =>
        object(item)
          ? Object.fromEntries(
              Object.keys(item)
                .sort()
                .map((k) => [k, item[k]]),
            )
          : item,
      ),
    )
    .digest('hex');
}

// The platform checks the query and scopes the idempotency key to its authenticated
// actor, space and execution. This key is never proof of access or a local row cache.
export function evidenceRequestId(payload: Obj) {
  const execution = readExternalCliToken()?.taskContext?.executionId;
  if (!execution || payload.fresh === true) return randomUUID();
  const { mapping, dataset, params, window, existingPage, fresh } = payload;
  // sourceIds describes this request. Reconnecting a single failed block
  // without its sibling sources must keep the original operation identity.
  return evidenceDigest([execution, mapping, dataset, params, window, existingPage, fresh, payload.basedOn]);
}
