import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { allowedDatasourceKinds, bindingPreview, normalizeBinding, isSafeDatasourceKey, validateParameterBindings } from '../shared.js';
import { validAppTable } from './evidence-input.js';
import { targetKeyFlag } from './session.js';
import { postPageSourceChange } from './receipt.js';
import {
  pageIdFlag,
  pagePath,
  pageTargetDryRun,
  pageTargetFlags,
  pageVersion,
  readPageJson,
  versionFlag,
} from './shared.js';

const flags = [...pageTargetFlags, pageIdFlag, versionFlag, targetKeyFlag];
const keyFlag = { name: 'key', type: 'string' as const, desc: 'Exact datasource key on the saved page' };
function sourceKey(ctx: RuntimeContext) {
  const key = ctx.str('key');
  if (!isSafeDatasourceKey(key))
    throw new CliValidationError('--key must be a valid page datasource key.');
  return key;
}

function readParameterBindings(ctx: RuntimeContext) {
  const hasFlag = ctx.has ? ctx.has('parameterBindings') : ctx.str('parameterBindings') !== '';
  if (!hasFlag) return undefined;
  const raw = ctx.str('parameterBindings');
  if (!raw.trim()) {
    throw new CliValidationError('--parameter-bindings must be a JSON array or @file.json path.');
  }
  let parsed: unknown;
  if (raw.startsWith('@')) {
    if (!raw.slice(1).trim()) {
      throw new CliValidationError('--parameter-bindings @path must specify a readable JSON file.');
    }
    parsed = readPageJson(ctx, 'parameterBindings', 32768);
  } else {
    if (Buffer.byteLength(raw, 'utf8') > 32768) {
      throw new CliValidationError('--parameter-bindings JSON exceeds 32768 bytes.');
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new CliValidationError('--parameter-bindings must be a valid JSON array or @file.json path.');
    }
  }
  return validateParameterBindings(parsed, '--parameter-bindings');
}

function binding(ctx: RuntimeContext) {
  const mapping = readPageJson(ctx, 'mapping', 32768);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping) || !('kind' in mapping) ||
      !allowedDatasourceKinds.has(String(mapping.kind)))
    throw new CliValidationError('--mapping must contain an ae-report, asset, shell, app-table, or warehouse-sql datasource object.');
  const normalized = normalizeBinding(mapping as Record<string, unknown>);
  if (normalized.kind === 'app-table' && !validAppTable(normalized)) {
    throw new CliValidationError('Invalid app-table mapping. Check the scene, table, dataset and field names.');
  }
  const parameterBindings = readParameterBindings(ctx);
  return {
    version: pageVersion(ctx),
    mapping: normalized,
    ...(parameterBindings !== undefined ? { parameterBindings } : {}),
    ...(ctx.has?.('shareResults') ? { shareResults: ctx.bool('shareResults') } : {}),
  };
}

export const bindPageSource: Command = {
  service: 'workspace', resource: 'page', command: 'datasource-bind', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Add or replace one keyed page datasource, including published script bindings. For app-table omit ownerScope unless explicitly filtering to the current account. Editing needs separate permission.',
  flags: [...flags, { name: 'mapping', type: 'string', required: true, sensitive: true, desc: 'Datasource JSON object or @file.json, at most 32 KiB' },
    { name: 'parameter-bindings', type: 'string', desc: 'Optional parameterBindings JSON array (@file.json or inline JSON, up to 30 items)' },
    { name: 'share-results', type: 'boolean', desc: 'Explicit permission to share results with space members' }],
  preflight: (ctx) => { binding(ctx); },
  validate: (ctx) => { binding(ctx); },
  dryRun: (ctx) => {
    const body = binding(ctx);
    const mapping = body.mapping as Record<string, unknown>;
    return pageTargetDryRun(ctx, 'POST', pagePath(ctx) + '/datasources/bind', {
      ...body,
      mapping: '[redacted]',
      mappingTarget: bindingPreview(mapping),
      shareWith: body.shareResults ? 'space-members' : null,
    });
  },
  execute: (ctx) => postPageSourceChange(ctx, 'datasources/bind', binding(ctx), 'bound'),
};

const removal = (ctx: RuntimeContext) => ({ version: pageVersion(ctx), key: sourceKey(ctx) });
export const unbindPageSource: Command = {
  service: 'workspace', resource: 'page', command: 'datasource-unbind', risk: 'high-risk-write',
  description: 'Remove the exact datasource binding and its runtime state',
  flags: [...flags, { ...keyFlag, required: true }],
  validate: (ctx) => { removal(ctx); },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', pagePath(ctx) + '/datasources/unbind', removal(ctx)),
  execute: (ctx) => postPageSourceChange(ctx, 'datasources/unbind', removal(ctx), 'unbound'),
};

const run = (ctx: RuntimeContext) => ({ version: pageVersion(ctx), ...(ctx.has?.('key') ? { key: sourceKey(ctx) } : {}) });
export const runPageSources: Command = {
  service: 'workspace', resource: 'page', command: 'datasource-run', risk: 'write', sensitiveOutput: true,
  description: 'Refresh one source by key or all refreshable sources. Check failedSourceCount in the receipt.',
  flags: [...flags, keyFlag],
  validate: (ctx) => { run(ctx); },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', pagePath(ctx) + '/datasources/run', run(ctx)),
  execute: (ctx) => postPageSourceChange(ctx, 'datasources/run', run(ctx), 'refreshed'),
};
