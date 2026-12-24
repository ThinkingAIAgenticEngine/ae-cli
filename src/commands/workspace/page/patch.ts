import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { postWorkspaceApi } from '../client.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import { workspaceResourcePath } from '../target.js';
import { object, only, validateEvidenceInput, type Obj } from './evidence-input.js';
import {
  pageBrowserUrl,
  pageIdFlag,
  pagePath,
  pageTargetDryRun,
  pageTargetFlags,
  pageVersion,
  readPageJson,
  resolvePageTarget,
  validateParameterBindings,
  versionFlag,
} from './shared.js';

const MAX_PATCH_BYTES = 256 * 1024;
const ALLOWED_PATCH_KEYS = [
  'version',
  'title',
  'shareConsent',
  'controls',
  'datasets',
  'sources',
  'nodes',
  'parameterBindings',
];

function validateRemoveIds(value: unknown, label: string): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new CliValidationError(`${label}.removeIds must be an array of non-empty string IDs.`);
  }
}

function validateUpsertArray(value: unknown, label: string): Obj[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(object)) {
    throw new CliValidationError(`${label}.upsert must be an array of objects.`);
  }
  return value;
}

function validatePatchSection(value: unknown, label: string, allowArray = false): void {
  if (value === undefined) return;
  if (allowArray && Array.isArray(value)) {
    if (!value.every(object)) {
      throw new CliValidationError(`${label} array items must be objects.`);
    }
    return;
  }
  if (!object(value) || !only(value, ['upsert', 'removeIds'])) {
    throw new CliValidationError(
      allowArray
        ? `${label} must be an array or an object with upsert and/or removeIds.`
        : `${label} must be an object with upsert and/or removeIds.`,
    );
  }
  validateUpsertArray(value.upsert, label);
  validateRemoveIds(value.removeIds, label);
}

function validateDatasetsPatch(value: unknown): void {
  if (value === undefined) return;
  validatePatchSection(value, 'patch.datasets');
  const upserts = (value as Obj).upsert;
  if (!Array.isArray(upserts)) return;
  for (let i = 0; i < upserts.length; i += 1) {
    const entry = upserts[i];
    if (entry.query === undefined) continue;
    const { query, ...dataset } = entry;
    if (!object(query)) {
      throw new CliValidationError(`patch.datasets.upsert[${i}].query must be an object.`);
    }
    validateEvidenceInput({ ...query, dataset }, { requireShellExistingPage: false });
  }
}

function validateNodesPatch(value: unknown): void {
  if (value === undefined) return;
  if (!object(value) || !only(value, ['upsert', 'replace', 'removeIds'])) {
    throw new CliValidationError('patch.nodes must be an object with upsert, replace, and/or removeIds.');
  }
  if (value.upsert !== undefined) {
    if (!Array.isArray(value.upsert)) {
      throw new CliValidationError('patch.nodes.upsert must be an array of { parentId?, index?, node } objects.');
    }
    for (let i = 0; i < value.upsert.length; i += 1) {
      const item = value.upsert[i];
      if (!object(item) || !only(item, ['parentId', 'index', 'node']) || !object(item.node)) {
        throw new CliValidationError(`patch.nodes.upsert[${i}] must contain a node object and optional parentId/index.`);
      }
      if (item.parentId !== undefined && (typeof item.parentId !== 'string' || !item.parentId.trim())) {
        throw new CliValidationError(`patch.nodes.upsert[${i}].parentId must be a non-empty string.`);
      }
      if (item.index !== undefined && (typeof item.index !== 'number' || !Number.isInteger(item.index) || item.index < 0)) {
        throw new CliValidationError(`patch.nodes.upsert[${i}].index must be a non-negative integer.`);
      }
    }
  }
  if (value.replace !== undefined) {
    if (!Array.isArray(value.replace)) {
      throw new CliValidationError('patch.nodes.replace must be an array of { blockId, node } objects.');
    }
    for (let i = 0; i < value.replace.length; i += 1) {
      const item = value.replace[i];
      if (
        !object(item) ||
        !only(item, ['blockId', 'node']) ||
        typeof item.blockId !== 'string' ||
        !item.blockId.trim() ||
        !object(item.node)
      ) {
        throw new CliValidationError(`patch.nodes.replace[${i}] must contain a non-empty blockId and node object.`);
      }
    }
  }
  validateRemoveIds(value.removeIds, 'patch.nodes');
}

function buildPatchBody(ctx: RuntimeContext): Record<string, unknown> {
  const version = pageVersion(ctx);
  const raw = readPageJson(ctx, 'patch', MAX_PATCH_BYTES);
  if (!object(raw) || !only(raw, ALLOWED_PATCH_KEYS)) {
    throw new CliValidationError(
      `--patch must be a JSON object using only: ${ALLOWED_PATCH_KEYS.join(', ')}.`,
    );
  }
  validatePatchSection(raw.controls, 'patch.controls', true);
  validateDatasetsPatch(raw.datasets);
  validatePatchSection(raw.sources, 'patch.sources');
  validateNodesPatch(raw.nodes);

  const parameterBindings =
    raw.parameterBindings !== undefined
      ? validateParameterBindings(raw.parameterBindings, 'patch.parameterBindings')
      : undefined;

  const hasTitleFlag = Boolean(ctx.has?.('title') ?? Boolean(ctx.str('title')));
  const title = hasTitleFlag ? ctx.str('title') : raw.title;
  if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.trim().length > 120)) {
    throw new CliValidationError('title must be 1 to 120 trimmed characters.');
  }

  const hasShareFlag = Boolean(ctx.has?.('shareConsent'));
  const shareConsent = hasShareFlag ? ctx.bool('shareConsent') : raw.shareConsent;
  if (shareConsent !== undefined && typeof shareConsent !== 'boolean') {
    throw new CliValidationError('shareConsent must be a boolean.');
  }

  const body: Record<string, unknown> = {
    version,
    ...(title !== undefined ? { title: title.trim() } : {}),
    ...(shareConsent !== undefined ? { shareConsent } : {}),
    ...(raw.controls !== undefined ? { controls: raw.controls } : {}),
    ...(raw.datasets !== undefined ? { datasets: raw.datasets } : {}),
    ...(raw.sources !== undefined ? { sources: raw.sources } : {}),
    ...(raw.nodes !== undefined ? { nodes: raw.nodes } : {}),
    ...(parameterBindings !== undefined ? { parameterBindings } : {}),
  };

  const hasContentChange =
    title !== undefined ||
    raw.controls !== undefined ||
    raw.datasets !== undefined ||
    raw.sources !== undefined ||
    raw.nodes !== undefined ||
    parameterBindings !== undefined;
  if (!hasContentChange) {
    throw new CliValidationError(
      'Supply at least one content change in --patch or flags (title, controls, datasets, sources, nodes, or parameterBindings).',
    );
  }
  return body;
}

export const patchWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'patch',
  description: 'Apply a structured incremental patch to controls, datasets, sources, nodes, or bindings at CAS version',
  helpText:
    'Supply --page-id, --version, and --patch @patch.json (or inline JSON) without resending the full page. datasets.upsert entries may declare query.mapping just like page create; nodes supports upsert, replace, and removeIds.',
  flags: [
    ...pageTargetFlags,
    pageIdFlag,
    versionFlag,
    {
      name: 'patch',
      type: 'string',
      required: true,
      sensitive: true,
      desc: 'Structured patch JSON object or @patch.json file (controls, datasets, sources, nodes, parameterBindings)',
    },
    {
      name: 'title',
      type: 'string',
      desc: 'Optional updated page title, 1 to 120 trimmed characters',
    },
    {
      name: 'share-consent',
      type: 'boolean',
      desc: 'Optional explicit sharing consent flag',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    buildPatchBody(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', `${pagePath(ctx)}/patch`, buildPatchBody(ctx)),
  execute: async (ctx) => {
    const body = buildPatchBody(ctx);
    const { agentSpaceId } = await resolvePageTarget(ctx);
    const result = await postWorkspaceApi<Record<string, unknown>>(
      ctx,
      workspaceResourcePath(agentSpaceId, `${pagePath(ctx)}/patch`),
      body,
    );
    const id = typeof result?.pageId === 'string' && result.pageId ? result.pageId : ctx.str('pageId');
    return {
      ...result,
      browserUrl: pageBrowserUrl(ctx.host(), agentSpaceId, id, result.url),
    };
  },
};
