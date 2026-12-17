import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import YAML from 'yaml';
import { CliValidationError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import type { Command, RuntimeContext } from '../../framework/types.js';
import { parseInteractiveView } from '../../generated/a2ui-validator.js';
import { getWorkspaceApi, patchWorkspaceApi, postWorkspaceApi, putWorkspaceApi } from './client.js';
import {
  readValidatedScriptFile,
  requireScriptRuntime,
  validateActionCallback,
  validateScriptInterpreter,
  validateStandardScriptPath,
} from './script.js';
import { validateTableVisibility } from './meta.js';
import { pageReceipt } from './page/receipt.js';
import { requirePageUi } from './page/shared.js';
import { invalidViewError } from './view/index.js';
import {
  allowedDatasourceKinds,
  bindingPreview,
  normalizeBinding,
  isSafeDatasourceKey,
  queryPath,
  readBoundedRegularText,
  readJsonObject,
  safeIdRegex,
  targetDryRun,
  validateParameterBindings,
  WORKSPACE_SERVICE,
  type ParameterBinding,
} from './shared.js';
import {
  explicitWorkspaceId,
  resolveWorkspaceTarget,
  workspaceResourcePath,
  workspaceTargetFlags,
  type WorkspaceTarget,
} from './target.js';

const MAX_MANIFEST_BYTES = 512 * 1024;
const APPLY_CONCURRENCY = 4;
const MAX_PAGE_LIST_PAGES = 50;

const secretLiteralPatterns = [
  /\bcli_[A-Za-z0-9_-]{12,}\b/,
  /\bsk-[A-Za-z0-9]{16,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/i,
  /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/,
];

type PreparedMeta = {
  sceneId: string;
  tableName: string;
  payload: Record<string, unknown>;
};

type PreparedScript = {
  scriptPath: string;
  content: string;
  size: number;
  scriptDigest: string;
  overwrite: boolean;
};

type PreparedPage = {
  pageKey: string;
  title: string;
  ui: Record<string, unknown>;
  datasources: Array<Record<string, unknown>>;
  parameterBindings?: ParameterBinding[];
  shareResults: boolean;
};

type PreparedSchedule = {
  enabled: boolean;
  cronExpression: string;
};

type PreparedManifest = {
  workspaceId?: string;
  meta: PreparedMeta[];
  scripts: PreparedScript[];
  pages: PreparedPage[];
  portalSchedule?: PreparedSchedule;
};

const cache = new WeakMap<RuntimeContext, PreparedManifest>();

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(items[index], index);
      }
    }),
  );
  return results;
}

function assertNoPlaintextSecrets(value: unknown, pathLabel = 'manifest', literalsOnly = false): void {
  if (typeof value === 'string') {
    for (const pattern of secretLiteralPatterns) {
      if (pattern.test(value)) {
        throw new CliValidationError(`Plaintext secret material is forbidden in ${pathLabel}. Reference secret key names via secretKeys instead.`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoPlaintextSecrets(item, `${pathLabel}[${index}]`, literalsOnly));
    return;
  }
  if (!value || typeof value !== 'object') return;

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const nextPath = `${pathLabel}.${key}`;
    if (literalsOnly) {
      assertNoPlaintextSecrets(entry, nextPath, true);
      continue;
    }
    if (pathLabel === 'manifest' && key === 'pages' && Array.isArray(entry)) {
      entry.forEach((pageEntry, idx) => {
        if (pageEntry && typeof pageEntry === 'object' && !Array.isArray(pageEntry)) {
          const { ui: inlineUi, ...rest } = pageEntry as Record<string, unknown>;
          assertNoPlaintextSecrets(rest, `manifest.pages[${idx}]`);
          if (inlineUi !== undefined) {
            assertNoPlaintextSecrets(inlineUi, `manifest.pages[${idx}].ui`, true);
          }
        } else {
          assertNoPlaintextSecrets(pageEntry, `manifest.pages[${idx}]`);
        }
      });
      continue;
    }
    if (key === 'secretValues') {
      throw new CliValidationError(`Plaintext secret container "${key}" is forbidden in ${nextPath}. Use workspace secret set and secretKeys references.`);
    }
    if (key === 'secrets') {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        throw new CliValidationError(`Plaintext secret map "${key}" is forbidden in ${nextPath}. Use secretKeys references.`);
      }
      if (Array.isArray(entry)) {
        for (let i = 0; i < entry.length; i += 1) {
          const item = entry[i];
          if (item && typeof item === 'object' && !Array.isArray(item) && ('value' in item || 'secret' in item)) {
            throw new CliValidationError(`Plaintext secret value is forbidden in ${nextPath}[${i}].`);
          }
        }
      }
    }
    assertNoPlaintextSecrets(entry, nextPath);
  }
}

function validateMetaPayload(schema: Record<string, unknown>, knownScriptPaths: ReadonlySet<string>): PreparedMeta {
  validateTableVisibility(schema);
  if (typeof schema.sceneId !== 'string' || !safeIdRegex.test(schema.sceneId)) {
    throw new CliValidationError('Manifest meta.sceneId must match ^[A-Za-z0-9_-]{1,64}$.');
  }
  if (typeof schema.tableName !== 'string' || !safeIdRegex.test(schema.tableName) || schema.tableName.startsWith('_')) {
    throw new CliValidationError('Manifest meta.tableName must match ^[A-Za-z0-9_-]{1,64}$ and cannot start with _.');
  }
  if (typeof schema.title !== 'string' || !schema.title.trim() || schema.title.trim().length > 120) {
    throw new CliValidationError('Manifest meta.title must be 1 to 120 characters.');
  }
  if (!Array.isArray(schema.fields)) {
    throw new CliValidationError('Manifest meta requires a fields array.');
  }
  if (schema.actions === undefined) {
    schema.actions = [];
  }
  if (!Array.isArray(schema.actions)) {
    throw new CliValidationError('Manifest meta.actions must be an array.');
  }
  schema.actions.forEach((action, idx) => {
    if (!action || typeof action !== 'object' || Array.isArray(action)) return;
    const callback = (action as { callback?: unknown }).callback;
    if (callback !== undefined) {
      validateActionCallback(callback, `Manifest meta.actions[${idx}].callback`, {
        allowPendingDigestFor: knownScriptPaths,
      });
    }
  });
  return { sceneId: schema.sceneId, tableName: schema.tableName, payload: schema };
}

function consentFlag(value: unknown, field: string): boolean {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new CliValidationError(`${field} must be a boolean.`);
  }
  return value === true;
}

function parseManifest(ctx: RuntimeContext): PreparedManifest {
  const cached = cache.get(ctx);
  if (cached) return cached;

  const rawManifestFlag = ctx.str('manifest').trim();
  if (!rawManifestFlag) {
    throw new CliValidationError('--manifest must point to a JSON or YAML manifest file.');
  }
  const manifestPath = resolve(rawManifestFlag.startsWith('@') ? rawManifestFlag.slice(1) : rawManifestFlag);
  const manifestDir = dirname(manifestPath);
  const rawText = readBoundedRegularText(manifestPath, MAX_MANIFEST_BYTES, '--manifest');

  let parsedRaw: unknown;
  try {
    parsedRaw = YAML.parse(rawText);
  } catch {
    throw new CliValidationError('--manifest must be valid JSON or YAML.');
  }
  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    throw new CliValidationError('--manifest must contain a top-level object.');
  }
  assertNoPlaintextSecrets(parsedRaw);

  const manifest = parsedRaw as Record<string, unknown>;
  const manifestWorkspaceId = typeof manifest.workspaceId === 'string' && manifest.workspaceId.trim()
    ? manifest.workspaceId.trim()
    : undefined;
  const cliWorkspaceId = explicitWorkspaceId(ctx);
  if (cliWorkspaceId && manifestWorkspaceId && cliWorkspaceId !== manifestWorkspaceId) {
    throw new CliValidationError('--workspace-id/--space and manifest.workspaceId must match.');
  }
  const workspaceId = cliWorkspaceId ?? manifestWorkspaceId;

  const rawScripts = manifest.scripts === undefined ? [] : manifest.scripts;
  if (!Array.isArray(rawScripts)) throw new CliValidationError('manifest.scripts must be an array.');
  const scriptPaths = new Set<string>();
  const scripts: PreparedScript[] = rawScripts.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new CliValidationError(`manifest.scripts[${idx}] must be an object.`);
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.file !== 'string' || !record.file.trim()) {
      throw new CliValidationError(`manifest.scripts[${idx}].file must be a relative .py, .js, .mjs, .cjs, or .sh path.`);
    }
    const destinationPath = typeof record.destinationPath === 'string' ? record.destinationPath : undefined;
    const validated = readValidatedScriptFile(resolve(manifestDir, record.file), destinationPath);
    if (scriptPaths.has(validated.scriptPath)) {
      throw new CliValidationError(`Duplicate manifest script destinationPath: ${validated.scriptPath}`);
    }
    scriptPaths.add(validated.scriptPath);
    const overwrite = consentFlag(record.overwrite, `manifest.scripts[${idx}].overwrite`);
    return { ...validated, overwrite };
  });

  const rawMeta = manifest.meta === undefined ? [] : manifest.meta;
  if (!Array.isArray(rawMeta)) throw new CliValidationError('manifest.meta must be an array.');
  const metaKeys = new Set<string>();
  const meta: PreparedMeta[] = rawMeta.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new CliValidationError(`manifest.meta[${idx}] must be an object.`);
    }
    const record = entry as Record<string, unknown>;
    const loaded = typeof record.schemaFile === 'string'
      ? readJsonObject(resolve(manifestDir, record.schemaFile), `manifest.meta[${idx}].schemaFile`)
      : record;
    assertNoPlaintextSecrets(loaded, `manifest.meta[${idx}]`);
    const prepared = validateMetaPayload(loaded, scriptPaths);
    const composite = `${prepared.sceneId}:${prepared.tableName}`;
    if (metaKeys.has(composite)) {
      throw new CliValidationError(`Duplicate manifest meta target: ${composite}`);
    }
    metaKeys.add(composite);
    return prepared;
  });

  const rawPages = manifest.pages === undefined ? [] : manifest.pages;
  if (!Array.isArray(rawPages)) throw new CliValidationError('manifest.pages must be an array.');
  const pageKeys = new Set<string>();
  const pages: PreparedPage[] = rawPages.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new CliValidationError(`manifest.pages[${idx}] must be an object.`);
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.pageKey !== 'string' || !record.pageKey.trim() || record.pageKey.trim().length > 120) {
      throw new CliValidationError(`manifest.pages[${idx}].pageKey must be 1 to 120 characters.`);
    }
    const pageKey = record.pageKey.trim();
    if (pageKeys.has(pageKey)) {
      throw new CliValidationError(`Duplicate manifest pageKey: ${pageKey}`);
    }
    pageKeys.add(pageKey);

    let ui: Record<string, unknown>;
    const fileRel = typeof record.uiFile === 'string' ? record.uiFile : undefined;
    if (fileRel) {
      ui = readJsonObject(resolve(manifestDir, fileRel), `manifest.pages[${idx}].uiFile`);
    } else if (record.ui && typeof record.ui === 'object' && !Array.isArray(record.ui)) {
      ui = record.ui as Record<string, unknown>;
    } else {
      throw new CliValidationError(`manifest.pages[${idx}] requires uiFile or inline ui.`);
    }
    assertNoPlaintextSecrets(ui, `manifest.pages[${idx}].ui`, true);
    const parsedUi = parseInteractiveView(ui);
    if (!parsedUi.ok) {
      throw invalidViewError(`manifest.pages[${idx}] A2UI validation failed: ${parsedUi.reason}.`, parsedUi);
    }
    if (parsedUi.view.schemaVersion !== 3) {
      throw new CliValidationError(`manifest.pages[${idx}] A2UI validation failed: schemaVersion must be 3.`);
    }

    const title = typeof record.title === 'string' && record.title.trim()
      ? record.title.trim()
      : typeof ui.title === 'string' ? ui.title.trim() : '';
    if (!title || title.length > 120) {
      throw new CliValidationError(`manifest.pages[${idx}] requires a title of 1 to 120 characters.`);
    }

    const rawSources = record.datasources ?? record.mappings ?? [];
    if (!Array.isArray(rawSources)) {
      throw new CliValidationError(`manifest.pages[${idx}].datasources must be an array.`);
    }
    const datasetIds = new Set(
      Array.isArray(ui.datasets)
        ? ui.datasets.map((d) => (d && typeof d === 'object' ? String((d as { id?: unknown }).id ?? '') : ''))
        : [],
    );
    const seenKeys = new Set<string>();
    const seenDatasets = new Set<string>();
    const datasources = rawSources.map((src, srcIdx) => {
      if (!src || typeof src !== 'object' || Array.isArray(src)) {
        throw new CliValidationError(`manifest.pages[${idx}].datasources[${srcIdx}] must be an object.`);
      }
      const mapping = normalizeBinding({ ...(src as Record<string, unknown>) });
      if (typeof mapping.kind !== 'string' || !allowedDatasourceKinds.has(mapping.kind)) {
        throw new CliValidationError(`manifest.pages[${idx}].datasources[${srcIdx}].kind is unsupported.`);
      }
      if (mapping.kind === 'shell' && 'env' in mapping && mapping.env !== undefined) {
        throw new CliValidationError(
          `Plaintext secret container "env" is forbidden in manifest.pages[${idx}].datasources[${srcIdx}].env. Use workspace secret set and secretKeys references.`,
        );
      }
      if (!isSafeDatasourceKey(mapping.key)) {
        throw new CliValidationError(`manifest.pages[${idx}].datasources[${srcIdx}].key is invalid.`);
      }
      if (typeof mapping.datasetId !== 'string' || !datasetIds.has(mapping.datasetId)) {
        throw new CliValidationError(`manifest.pages[${idx}].datasources[${srcIdx}].datasetId must exist in page datasets.`);
      }
      if (mapping.kind === 'shell') {
        const scriptPath = validateStandardScriptPath(
          mapping.scriptPath,
          `manifest.pages[${idx}].datasources[${srcIdx}].scriptPath`,
        );
        validateScriptInterpreter(
          mapping.interpreter,
          scriptPath,
          `manifest.pages[${idx}].datasources[${srcIdx}].interpreter`,
        );
        if (mapping.mode !== 'live' && mapping.mode !== 'snapshot') {
          throw new CliValidationError(
            `manifest.pages[${idx}].datasources[${srcIdx}].mode must be "live" or "snapshot".`,
          );
        }
      }
      if (seenKeys.has(mapping.key)) {
        throw new CliValidationError(`Duplicate datasource key "${mapping.key}" on page "${pageKey}".`);
      }
      if (seenDatasets.has(mapping.datasetId)) {
        throw new CliValidationError(`Duplicate datasource datasetId "${mapping.datasetId}" on page "${pageKey}".`);
      }
      seenKeys.add(mapping.key);
      seenDatasets.add(mapping.datasetId);
      return mapping;
    });

    let parameterBindings: ParameterBinding[] | undefined;
    if (record.parameterBindings !== undefined) {
      parameterBindings = validateParameterBindings(
        record.parameterBindings,
        `manifest.pages[${idx}].parameterBindings`,
      );
      const controlIds = new Set(
        Array.isArray(ui.controls)
          ? ui.controls.map((c) => (c && typeof c === 'object' ? String((c as { id?: unknown }).id ?? '') : ''))
          : [],
      );
      for (let bIdx = 0; bIdx < parameterBindings.length; bIdx += 1) {
        const paramBinding = parameterBindings[bIdx];
        if (!controlIds.has(paramBinding.controlId)) {
          throw new CliValidationError(
            `manifest.pages[${idx}].parameterBindings[${bIdx}].controlId "${paramBinding.controlId}" must exist in page controls.`,
          );
        }
        if (!seenKeys.has(paramBinding.targetKey)) {
          throw new CliValidationError(
            `manifest.pages[${idx}].parameterBindings[${bIdx}].targetKey "${paramBinding.targetKey}" must exist in page datasources.`,
          );
        }
      }
    }

    const shareResults = consentFlag(record.shareResults, `manifest.pages[${idx}].shareResults`);
    return {
      pageKey,
      title,
      ui,
      datasources,
      ...(parameterBindings !== undefined ? { parameterBindings } : {}),
      shareResults,
    };
  });

  let portalSchedule: PreparedSchedule | undefined;
  if (manifest.portal !== undefined) {
    if (!manifest.portal || typeof manifest.portal !== 'object' || Array.isArray(manifest.portal)) {
      throw new CliValidationError('manifest.portal must be an object.');
    }
    const portalObj = manifest.portal as Record<string, unknown>;
    if (portalObj.schedule !== undefined) {
      if (!portalObj.schedule || typeof portalObj.schedule !== 'object' || Array.isArray(portalObj.schedule)) {
        throw new CliValidationError('manifest.portal.schedule must be an object.');
      }
      const sched = portalObj.schedule as Record<string, unknown>;
      if (typeof sched.enabled !== 'boolean') {
        throw new CliValidationError('manifest.portal.schedule.enabled must be a boolean.');
      }
      const cron = typeof sched.cron === 'string' ? sched.cron.trim() : typeof sched.cronExpression === 'string' ? sched.cronExpression.trim() : '';
      if (!cron || cron.length > 100) {
        throw new CliValidationError('manifest.portal.schedule.cron must be 1 to 100 characters.');
      }
      portalSchedule = { enabled: sched.enabled, cronExpression: cron };
    }
  }

  const prepared: PreparedManifest = { workspaceId, meta, scripts, pages, portalSchedule };
  cache.set(ctx, prepared);
  return prepared;
}

function applyContext(ctx: RuntimeContext, prepared: PreparedManifest): RuntimeContext {
  const existing = explicitWorkspaceId(ctx);
  if (existing || !prepared.workspaceId) return ctx;
  return {
    ...ctx,
    str: (key) => (key === 'workspaceId' ? prepared.workspaceId! : ctx.str(key)),
  };
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry !== undefined) {
      out[key] = stripUndefinedDeep(entry);
    }
  }
  return out as T;
}

const DEFAULT_SUPERVISOR_ROLES = ['OWNER', 'ADMIN'];

function normalizePermissionRule(
  rule: unknown,
  withScope: boolean,
): Record<string, unknown> {
  const rec = rule && typeof rule === 'object' && !Array.isArray(rule)
    ? (rule as Record<string, unknown>)
    : {};
  const roles = Array.isArray(rec.roles) ? rec.roles : DEFAULT_SUPERVISOR_ROLES;
  if (!withScope) return { roles };
  const scope = typeof rec.scope === 'string' ? rec.scope : 'all';
  return { roles, scope };
}

function normalizeMetaPermissions(permissions: unknown): Record<string, unknown> {
  const rec = permissions && typeof permissions === 'object' && !Array.isArray(permissions)
    ? (permissions as Record<string, unknown>)
    : {};
  return {
    create: normalizePermissionRule(rec.create, false),
    update: normalizePermissionRule(rec.update, true),
    delete: normalizePermissionRule(rec.delete, true),
  };
}

function normalizeMetaCallback(callback: unknown): unknown {
  if (!callback || typeof callback !== 'object' || Array.isArray(callback)) return undefined;
  const cb = stripUndefinedDeep(callback as Record<string, unknown>);
  if (cb.kind === 'webhook') {
    return {
      ...cb,
      urlSecretKey: typeof cb.urlSecretKey === 'string' && cb.urlSecretKey.trim()
        ? cb.urlSecretKey.trim()
        : 'A2UI_CALLBACK_URL',
    };
  }
  return {
    ...cb,
    kind: 'shell',
  };
}

function normalizeMetaForComparison(meta: Record<string, unknown>): Record<string, unknown> {
  const fields = Array.isArray(meta.fields)
    ? meta.fields.map((rawField) => {
        if (!rawField || typeof rawField !== 'object' || Array.isArray(rawField)) return rawField;
        const field = stripUndefinedDeep(rawField as Record<string, unknown>);
        if (typeof field.label === 'string') field.label = field.label.trim();
        return field;
      })
    : [];
  const actions = Array.isArray(meta.actions)
    ? meta.actions.map((rawAction) => {
        if (!rawAction || typeof rawAction !== 'object' || Array.isArray(rawAction)) return rawAction;
        const action = stripUndefinedDeep(rawAction as Record<string, unknown>);
        if (typeof action.label === 'string') action.label = action.label.trim();
        action.requireComment = Boolean(action.requireComment ?? false);
        if (action.callback !== undefined) {
          action.callback = normalizeMetaCallback(action.callback);
        }
        return action;
      })
    : [];
  return {
    title: typeof meta.title === 'string' ? meta.title.trim() : meta.title,
    initialStatus: typeof meta.initialStatus === 'string' && meta.initialStatus.trim()
      ? meta.initialStatus.trim()
      : 'draft',
    permissions: normalizeMetaPermissions(meta.permissions),
    fields,
    actions,
  };
}

function metaMatches(existing: Record<string, unknown>, desired: Record<string, unknown>): boolean {
  return isDeepStrictEqual(
    normalizeMetaForComparison(existing),
    normalizeMetaForComparison(desired),
  );
}

function normalizeUiBlockForComparison(
  rawBlock: unknown,
  boundDatasetIds: ReadonlySet<string>,
  boundMetricBlockIds: ReadonlySet<string>,
): unknown {
  if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) return rawBlock;
  const block = { ...(rawBlock as Record<string, unknown>) };
  delete block.snapshotVersion;
  const datasetBound = typeof block.datasetId === 'string' && boundDatasetIds.has(block.datasetId);
  const metricRefBound = Array.isArray(block.metricRefs) && block.metricRefs.some(
    (ref) => ref && typeof ref === 'object' && typeof (ref as { blockId?: unknown }).blockId === 'string'
      && boundMetricBlockIds.has((ref as { blockId: string }).blockId),
  );
  if (datasetBound || metricRefBound || block.pendingData !== true) {
    delete block.pendingData;
  }
  if (Array.isArray(block.children)) {
    block.children = block.children.map((child) =>
      normalizeUiBlockForComparison(child, boundDatasetIds, boundMetricBlockIds),
    );
  }
  return block;
}

function collectBoundMetricBlockIds(
  blocks: unknown[],
  boundDatasetIds: ReadonlySet<string>,
  out = new Set<string>(),
): Set<string> {
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const block = raw as Record<string, unknown>;
    if (
      block._type === 'Metrics' &&
      typeof block.id === 'string' &&
      typeof block.datasetId === 'string' &&
      boundDatasetIds.has(block.datasetId)
    ) {
      out.add(block.id);
    }
    if (Array.isArray(block.children)) {
      collectBoundMetricBlockIds(block.children, boundDatasetIds, out);
    }
  }
  return out;
}

function normalizeUiForComparison(
  rawUi: unknown,
  pageTitle: string,
  boundDatasetIds: ReadonlySet<string>,
): unknown {
  if (!rawUi || typeof rawUi !== 'object' || Array.isArray(rawUi)) return rawUi;
  const cloned = stripUndefinedDeep(rawUi as Record<string, unknown>);
  cloned.title = pageTitle;
  cloned.controls = Array.isArray(cloned.controls) ? cloned.controls : [];
  cloned.actions = Array.isArray(cloned.actions) ? cloned.actions : [];
  if (Array.isArray(cloned.sources)) {
    cloned.sources = cloned.sources.map((rawSource) => {
      if (!rawSource || typeof rawSource !== 'object' || Array.isArray(rawSource)) return rawSource;
      const source = { ...(rawSource as Record<string, unknown>) };
      delete source.snapshotVersion;
      return source;
    });
  }
  if (Array.isArray(cloned.datasets)) {
    cloned.datasets = cloned.datasets.map((rawDataset) => {
      if (!rawDataset || typeof rawDataset !== 'object' || Array.isArray(rawDataset)) return rawDataset;
      const dataset = { ...(rawDataset as Record<string, unknown>) };
      if (typeof dataset.id === 'string' && boundDatasetIds.has(dataset.id)) {
        dataset.rows = [];
      }
      return dataset;
    });
  }
  if (Array.isArray(cloned.ui)) {
    const boundMetricBlockIds = collectBoundMetricBlockIds(cloned.ui, boundDatasetIds);
    cloned.ui = cloned.ui.map((block) =>
      normalizeUiBlockForComparison(block, boundDatasetIds, boundMetricBlockIds),
    );
  }
  return cloned;
}

function normalizeDatasourceMappingForComparison(rawMapping: Record<string, unknown>): Record<string, unknown> {
  const mapping = stripUndefinedDeep({ ...rawMapping });
  delete mapping.fingerprint;
  delete mapping.reportModel;
  if (mapping.kind === 'warehouse-sql' && typeof mapping.sql === 'string') {
    mapping.sql = mapping.sql.trim();
  }
  if (mapping.kind === 'app-table' && mapping.recordMode === undefined) {
    mapping.recordMode = 'read';
  }
  return mapping;
}

function existingMappingsMap(detail: Record<string, unknown>): Map<string, Record<string, unknown>> {
  const result = new Map<string, Record<string, unknown>>();
  const datasources = detail.datasources as { mappings?: unknown } | undefined;
  const list = Array.isArray(datasources?.mappings) ? datasources.mappings : [];
  for (const item of list) {
    if (item && typeof item === 'object' && typeof (item as { key?: unknown }).key === 'string') {
      result.set((item as { key: string }).key, item as Record<string, unknown>);
    }
  }
  return result;
}

function existingParameterBindings(detail: Record<string, unknown> | undefined): ParameterBinding[] {
  if (!detail) return [];
  const datasources = detail.datasources as { parameterBindings?: unknown } | undefined;
  const raw = datasources?.parameterBindings;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is ParameterBinding =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item)),
    )
    .map((item) => ({
      controlId: String(item.controlId ?? '').trim(),
      targetKey: String(item.targetKey ?? '').trim(),
      paramName: String(item.paramName ?? '').trim(),
    }));
}

type PageListResponse = {
  items?: Record<string, unknown>[];
  pages?: Record<string, unknown>[];
  nextCursor?: string | null;
  hasMore?: boolean;
  nextOffset?: number;
};

async function listAllSpacePages(
  callSpace: <T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', suffix: string, body?: unknown) => Promise<T>,
): Promise<Record<string, unknown>[]> {
  const collected: Record<string, unknown>[] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let suffix = '/pages';

  for (let pageNum = 0; pageNum < MAX_PAGE_LIST_PAGES; pageNum += 1) {
    const resp = await callSpace<PageListResponse>('GET', suffix);
    const batch = resp?.items ?? resp?.pages ?? [];
    for (const item of batch) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id : undefined;
      if (id) {
        if (seenIds.has(id)) continue;
        seenIds.add(id);
      }
      collected.push(item);
    }
    if (typeof resp?.nextCursor === 'string' && resp.nextCursor.trim()) {
      const cursor = resp.nextCursor.trim();
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
      suffix = queryPath('/pages', { cursor });
      continue;
    }
    if (resp?.hasMore === true && typeof resp.nextOffset === 'number' && Number.isSafeInteger(resp.nextOffset) && resp.nextOffset > 0) {
      const nextSuffix = queryPath('/pages', { offset: resp.nextOffset });
      if (nextSuffix === suffix) break;
      suffix = nextSuffix;
      continue;
    }
    break;
  }
  return collected;
}

export const applyWorkspaceManifest: Command = {
  service: WORKSPACE_SERVICE,
  command: 'apply',
  risk: 'high-risk-write',
  sensitiveOutput: true,
  description: 'Idempotently converge AgentSpace meta schemas, scripts, pages, datasources, and portal schedule from a manifest',
  flags: [
    ...workspaceTargetFlags,
    { name: 'manifest', type: 'string', required: true, desc: 'Declarative workspace JSON or YAML manifest file, optionally prefixed with @, at most 512 KB' },
  ],
  preflight: (ctx) => {
    parseManifest(ctx);
  },
  validate: (ctx) => {
    parseManifest(ctx);
  },
  dryRun: (ctx) => {
    const prepared = parseManifest(ctx);
    const effectiveCtx = applyContext(ctx, prepared);
    return targetDryRun(effectiveCtx, 'POST', '/apply', {
      workspaceId: prepared.workspaceId ?? explicitWorkspaceId(ctx) ?? ':resolved-workspace-id',
      meta: prepared.meta.map((m) => ({ sceneId: m.sceneId, tableName: m.tableName })),
      scripts: prepared.scripts.map((s) => ({ scriptPath: s.scriptPath, overwrite: s.overwrite, size: s.size, scriptDigest: s.scriptDigest })),
      pages: prepared.pages.map((p) => ({
        pageKey: p.pageKey,
        title: p.title,
        createVisibility: 'space',
        shareResults: p.shareResults,
        shareWith: p.shareResults ? 'space-members' : null,
        datasources: p.datasources.map(bindingPreview),
        ...(p.parameterBindings !== undefined ? { parameterBindings: p.parameterBindings } : {}),
      })),
      ...(prepared.portalSchedule ? { portalSchedule: prepared.portalSchedule } : {}),
    });
  },
  execute: async (ctx) => {
    const prepared = parseManifest(ctx);
    const effectiveCtx = applyContext(ctx, prepared);
    let targetPromise: Promise<WorkspaceTarget> | undefined;
    const callSpace = async <T>(
      method: 'GET' | 'POST' | 'PATCH' | 'PUT',
      suffix: string,
      body?: unknown,
    ): Promise<T> => {
      targetPromise ??= resolveWorkspaceTarget(effectiveCtx);
      const target = await targetPromise;
      const path = workspaceResourcePath(target.agentSpaceId, suffix);
      if (method === 'GET') return getWorkspaceApi<T>(effectiveCtx, path);
      if (method === 'POST') return postWorkspaceApi<T>(effectiveCtx, path, body ?? {});
      if (method === 'PATCH') return patchWorkspaceApi<T>(effectiveCtx, path, body ?? {});
      return putWorkspaceApi<T>(effectiveCtx, path, body ?? {});
    };

    const existingByKey = new Map<string, Record<string, unknown>>();
    if (prepared.pages.length) {
      const existing = await listAllSpacePages(callSpace);
      for (const page of prepared.pages) {
        const sourceId = `cli-page:${createHash('sha256').update(JSON.stringify(page.pageKey)).digest('hex')}`;
        const matched = existing.find(item =>
          item.pageKey === page.pageKey || item.sourceMessageId === sourceId || item.sourceMessageId === page.pageKey,
        );
        if (matched) existingByKey.set(page.pageKey, matched);
        if (page.datasources.length && !page.shareResults && matched?.visibility !== 'private') {
          throw new CliValidationError(
            `Page "${page.pageKey}" has space-visible datasource results. Set shareResults: true only after the user approves sharing those results with space members.`,
          );
        }
      }
    }

    if (prepared.scripts.length || prepared.pages.some((page) => page.datasources.some((d) => d.kind === 'shell'))) {
      targetPromise ??= resolveWorkspaceTarget(effectiveCtx);
      await requireScriptRuntime(effectiveCtx, (await targetPromise).agentSpaceId);
    }

    // Each dependency refers to the immutable asset returned for its manifest path.
    const published = new Map<string, { scriptPath: string; scriptDigest: string }>();
    const scriptResults = await mapWithConcurrency(prepared.scripts, APPLY_CONCURRENCY, async (script) => {
      const res = await callSpace<{ assetId?: string; scriptPath?: string; scriptDigest?: string }>(
        'POST',
        '/scripts/publish',
        { scriptPath: script.scriptPath, content: script.content, overwrite: script.overwrite },
      );
      if (!res?.scriptPath || res.scriptDigest !== script.scriptDigest) {
        throw new CliValidationError('The published script receipt is missing its path or its digest differs from the local file. Read back the asset before retrying.');
      }
      const reference = { scriptPath: res.scriptPath, scriptDigest: res.scriptDigest };
      published.set(script.scriptPath, reference);
      return { ...reference, overwrite: script.overwrite, assetId: res.assetId };
    });

    function pinPublishedScript(binding: Record<string, unknown>) {
      const asset = typeof binding.scriptPath === 'string' ? published.get(binding.scriptPath) : undefined;
      return asset ? { ...binding, ...asset } : binding;
    }

    // Pin action callbacks before creating or comparing a table schema.
    let metaResults: Array<{ sceneId: string; tableName: string; action: 'created' | 'updated' | 'unchanged'; revision?: number }> = [];
    if (prepared.meta.length > 0) {
      const existingMetaResp = await callSpace<{ items?: Array<Record<string, unknown>> }>('GET', '/meta');
      const existingItems = Array.isArray(existingMetaResp?.items) ? existingMetaResp.items : [];
      metaResults = await mapWithConcurrency(prepared.meta, APPLY_CONCURRENCY, async (item) => {
        const payload = { ...item.payload };
        if (Array.isArray(payload.actions)) {
          payload.actions = payload.actions.map(action => action?.callback
            ? { ...action, callback: pinPublishedScript(action.callback) }
            : action);
        }
        const current = existingItems.find(
          (m) => m.sceneId === item.sceneId && m.tableName === item.tableName,
        );
        if (!current) {
          const { expectedRevision: _ignored, ...createPayload } = payload;
          const res = await callSpace<{ meta?: { revision?: number } }>('PUT', '/meta', createPayload);
          return { sceneId: item.sceneId, tableName: item.tableName, action: 'created' as const, revision: res.meta?.revision };
        }
        if (metaMatches(current, payload)) {
          return { sceneId: item.sceneId, tableName: item.tableName, action: 'unchanged' as const, revision: Number(current.revision) };
        }
        const res = await callSpace<{ meta?: { revision?: number } }>('PUT', '/meta', {
          ...payload,
          expectedRevision: current.revision,
        });
        return { sceneId: item.sceneId, tableName: item.tableName, action: 'updated' as const, revision: res.meta?.revision };
      });
    }

    // Converge independent pages concurrently and keep their manifest order.
    let pageResults: Array<{
      pageKey: string;
      pageId: string;
      action: 'created' | 'replayed' | 'updated' | 'unchanged';
      version: number;
      datasources: Array<{ key: string; action: 'bound' | 'unbound' | 'unchanged' }>;
    }> = [];

    if (prepared.pages.length > 0) {
      pageResults = await mapWithConcurrency(prepared.pages, APPLY_CONCURRENCY, async (page) => {
        const matched = existingByKey.get(page.pageKey);
        let pageId: string;
        let version: number;
        let pageAction: 'created' | 'replayed' | 'updated' | 'unchanged';
        let existingDetail: Record<string, unknown> | undefined;

        if (matched && typeof matched.id === 'string') {
          pageId = matched.id;
          existingDetail = await callSpace<Record<string, unknown>>('GET', `/pages/${encodeURIComponent(pageId)}`);
          version = Number(existingDetail.version);
          const currentMappingsForUi = existingMappingsMap(existingDetail);
          const boundDatasetIds = new Set<string>([
            ...page.datasources.map((d) => String(d.datasetId)),
            ...Array.from(currentMappingsForUi.values())
              .map((m) => (typeof m.datasetId === 'string' ? m.datasetId : ''))
              .filter(Boolean),
          ]);
          const existingUi = requirePageUi(existingDetail.ui);
          const existingTitle = typeof existingDetail.title === 'string' ? existingDetail.title.trim() : existingDetail.title;
          const uiUnchanged =
            existingTitle === page.title &&
            isDeepStrictEqual(
              normalizeUiForComparison(existingUi, page.title, boundDatasetIds),
              normalizeUiForComparison(page.ui, page.title, boundDatasetIds),
            );
          if (uiUnchanged) {
            pageAction = 'unchanged';
          } else {
            const isPrivate = existingDetail.visibility === 'private';
            const updated = await callSpace<{ pageId: string; version: number }>(
              'PATCH',
              `/pages/${encodeURIComponent(pageId)}`,
              {
                version,
                title: page.title,
                ui: page.ui,
                ...(isPrivate ? {} : { shareConsent: true }),
              },
            );
            version = updated.version;
            pageAction = 'updated';
          }
        } else {
          const created = await callSpace<{ pageId: string; version: number; replayed?: boolean }>(
            'POST',
            '/pages',
            { pageKey: page.pageKey, title: page.title, ui: page.ui, visibility: 'space', shareConsent: true },
          );
          pageId = created.pageId;
          version = created.version;
          pageAction = created.replayed ? 'replayed' : 'created';
        }

        const currentMappings = existingDetail ? existingMappingsMap(existingDetail) : new Map<string, Record<string, unknown>>();
        const desiredKeys = new Set(page.datasources.map((d) => String(d.key)));
        const datasourceResults: Array<{ key: string; action: 'bound' | 'unbound' | 'unchanged' }> = [];

        // Unbind stale datasource keys that were removed from the declarative manifest.
        for (const existingKey of currentMappings.keys()) {
          if (desiredKeys.has(existingKey)) continue;
          const unbound = await callSpace<{ version: number }>(
            'POST',
            `/pages/${encodeURIComponent(pageId)}/datasources/unbind`,
            { version, key: existingKey },
          );
          version = unbound.version;
          datasourceResults.push({ key: existingKey, action: 'unbound' });
        }

        // Unbinding a datasource key automatically drops parameterBindings targeting that key on the server.
        const remainingExistingBindings = existingParameterBindings(existingDetail).filter((pb) =>
          desiredKeys.has(pb.targetKey),
        );
        const desiredBindings = page.parameterBindings ?? [];
        const hasExplicitOrStaleBindings =
          page.parameterBindings !== undefined || remainingExistingBindings.length > 0;
        let parameterBindingsSynced = !hasExplicitOrStaleBindings ||
          isDeepStrictEqual(remainingExistingBindings, desiredBindings);

        const resolvedMappings = page.datasources.map((rawMapping) => {
          const mapping = rawMapping.kind === 'shell' ? pinPublishedScript(rawMapping) : rawMapping;
          const existingMapping = currentMappings.get(String(mapping.key));
          const mappingUnchanged = Boolean(
            existingMapping &&
            isDeepStrictEqual(
              normalizeDatasourceMappingForComparison(existingMapping),
              normalizeDatasourceMappingForComparison(mapping),
            ),
          );
          return { mapping, mappingUnchanged };
        });
        const anyMappingNeedsBind = resolvedMappings.some((item) => !item.mappingUnchanged);

        for (let i = 0; i < resolvedMappings.length; i += 1) {
          const { mapping, mappingUnchanged } = resolvedMappings[i];
          const needsBindForBindings = !parameterBindingsSynced && (!anyMappingNeedsBind && i === 0);
          if (mappingUnchanged && !needsBindForBindings) {
            datasourceResults.push({ key: String(mapping.key), action: 'unchanged' });
            continue;
          }
          const bindMapping = { ...mapping };
          if (bindMapping.kind === 'ae-report') {
            delete bindMapping.fingerprint;
            delete bindMapping.reportModel;
          }
          const bound = await callSpace<{ version: number }>(
            'POST',
            `/pages/${encodeURIComponent(pageId)}/datasources/bind`,
            {
              version,
              mapping: bindMapping,
              shareResults: page.shareResults,
              ...(hasExplicitOrStaleBindings ? { parameterBindings: desiredBindings } : {}),
            },
          );
          version = bound.version;
          parameterBindingsSynced = true;
          datasourceResults.push({ key: String(mapping.key), action: 'bound' });
        }

        // If datasources is empty yet stale parameterBindings still remain on the page record, sync parameterBindings cleanly.
        if (resolvedMappings.length === 0 && !parameterBindingsSynced) {
          const staleTargets = new Set(existingParameterBindings(existingDetail).map((pb) => pb.targetKey).filter(Boolean));
          for (const staleKey of staleTargets) {
            if (datasourceResults.some((item) => item.key === staleKey && item.action === 'unbound')) continue;
            const unbound = await callSpace<{ version: number }>(
              'POST',
              `/pages/${encodeURIComponent(pageId)}/datasources/unbind`,
              { version, key: staleKey },
            );
            version = unbound.version;
            datasourceResults.push({ key: staleKey, action: 'unbound' });
          }
          parameterBindingsSynced = true;
        }

        return { pageKey: page.pageKey, pageId, action: pageAction, version, datasources: datasourceResults };
      });
    }

    // Converge the portal schedule.
    let portalScheduleResult: { action: 'updated' | 'unchanged'; enabled: boolean; cronExpression: string } | undefined;
    if (prepared.portalSchedule) {
      const current = await callSpace<{ snapshot: string; enabled?: boolean; cronExpression?: string; schedule?: { enabled?: boolean; status?: string; cronExpression?: string } }>(
        'GET',
        '/portal/schedule',
      );
      const currentEnabled = current.enabled ?? current.schedule?.enabled ?? (current.schedule?.status === 'active');
      const currentCron = (current.cronExpression ?? current.schedule?.cronExpression)?.trim();
      if (currentEnabled === prepared.portalSchedule.enabled && currentCron === prepared.portalSchedule.cronExpression) {
        portalScheduleResult = {
          action: 'unchanged',
          enabled: prepared.portalSchedule.enabled,
          cronExpression: prepared.portalSchedule.cronExpression,
        };
      } else {
        await callSpace('PUT', '/portal/schedule', {
          snapshot: current.snapshot,
          enabled: prepared.portalSchedule.enabled,
          cronExpression: prepared.portalSchedule.cronExpression,
        });
        portalScheduleResult = {
          action: 'updated',
          enabled: prepared.portalSchedule.enabled,
          cronExpression: prepared.portalSchedule.cronExpression,
        };
      }
    }

    const changes = pageResults.map(({ pageId, version, action, datasources }) => {
      const hasBound = datasources.some((source) => source.action === 'bound');
      const hasUnbound = datasources.some((source) => source.action === 'unbound');
      const effectiveAction =
        action === 'unchanged' && (hasBound || hasUnbound)
          ? (hasBound ? ('bound' as const) : ('unbound' as const))
          : action;
      return { pageId, version, action: effectiveAction };
    });
    const mutationCount =
      metaResults.filter((m) => m.action !== 'unchanged').length +
      pageResults.filter((p) => p.action !== 'unchanged' || p.datasources.some((d) => d.action !== 'unchanged')).length +
      (portalScheduleResult && portalScheduleResult.action !== 'unchanged' ? 1 : 0);
    logger.info(`workspace apply completed with ${mutationCount} resource mutation(s)`);

    return {
      workspaceId: prepared.workspaceId ?? explicitWorkspaceId(ctx),
      meta: metaResults,
      scripts: scriptResults,
      pages: pageResults,
      ...(changes.length && targetPromise ? { pageReceipt: pageReceipt((await targetPromise).agentSpaceId, changes) } : {}),
      ...(portalScheduleResult ? { portalSchedule: portalScheduleResult } : {}),
    };
  },
};
