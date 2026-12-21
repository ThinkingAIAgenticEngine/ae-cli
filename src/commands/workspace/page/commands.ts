import { randomUUID } from 'node:crypto';
import { parseInteractiveView } from '../../../generated/a2ui-validator.js';
import { invalidViewError } from '../view/validation-error.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Command, Flag, RuntimeContext } from '../../../framework/types.js';
import { patchWorkspaceApi, postWorkspaceApi } from '../client.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import { workspaceResourcePath } from '../target.js';
import { object } from './evidence-input.js';
import { dataReceipt, extractParameterBindings, preparePageDefinition } from './progressive.js';
import {
  pageBrowserUrl,
  pagePath,
  pageTargetCall as targetCall,
  pageTargetDryRun as targetDryRun,
  pageTargetFlags as workspaceTargetFlags,
  pageVersion,
  readPageJson,
  requirePageUi,
  resolvePageTarget,
} from './shared.js';

const pageIdFlag: Flag = {
  name: 'page-id',
  type: 'string',
  required: true,
  minLength: 1,
  desc: 'Native WorkspacePage ID returned by page create or list',
};

const versionFlag: Flag = {
  name: 'version',
  type: 'number',
  required: true,
  min: 1,
  desc: 'Latest positive integer version returned by page get; conflicts require rereading',
};

const titleFlag: Flag = {
  name: 'title',
  type: 'string',
  required: true,
  minLength: 1,
  maxLength: 120,
  desc: 'Page title, up to 120 characters',
};

const uiFlags: Flag[] = [
  {
    name: 'ui',
    sensitive: true,
    type: 'string',
    desc: 'A2UI v3 JSON object, ae-ui-stream definition, or @page.json file (preferred in managed runs)',
  },
  {
    name: 'stdin',
    type: 'boolean',
    desc: 'Standalone local CLI only: read A2UI JSON from piped stdin (use --from-stream or --ui @page.json in managed runs)',
  },
];

function readUi(ctx: RuntimeContext): Record<string, unknown> {
  return requirePageUi(readPageJson(ctx, 'ui'));
}

/** Exactly one definition source: the current turn stream, inline/file JSON, or standalone stdin. */
function usesStream(ctx: RuntimeContext): boolean {
  const fromStream = ctx.bool('fromStream');
  const hasUi = Boolean(ctx.str('ui'));
  const stdin = ctx.bool('stdin');
  if (fromStream && (hasUi || stdin)) {
    throw new CliValidationError('Use --from-stream or --ui @page.json, not more than one source.');
  }
  if (hasUi && stdin) throw new CliValidationError('Use either --ui @page.json or --stdin, not both.');
  if (!fromStream && !hasUi && !stdin) {
    throw new CliValidationError('Supply --from-stream or --ui @page.json.');
  }
  return fromStream;
}

function createOptions(ctx: RuntimeContext) {
  if (ctx.has?.('shareConsent') && !ctx.bool('shareConsent')) {
    throw new CliValidationError('A new page is visible in this space. For a private preview, do not create a page.');
  }
  const hasTitle = Boolean(ctx.has?.('title') ?? Boolean(ctx.str('title')));
  return { hasTitle, visibility: 'space', shareConsent: true };
}

function checkTitle(title: unknown): asserts title is string {
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
    throw new CliValidationError('Provide a title of 1 to 120 characters in the JSON or with --title.');
  }
}

function hasDeclarativeQueries(ui: Record<string, unknown>): boolean {
  return Array.isArray(ui.datasets) && ui.datasets.some((d) => object(d) && d.query !== undefined);
}

/** Validate and normalize an A2UI v3 input while preserving datasets[].query verbatim for the server. */
function validateDeclarativeUi(input: Record<string, unknown>) {
  const { ui, parameterBindings } = extractParameterBindings(input);
  const prepared = preparePageDefinition(input);
  if (!prepared) {
    const parsed = parseInteractiveView(ui);
    if (!parsed.ok) throw invalidViewError('Invalid page definition.', parsed);
  }
  return {
    ui,
    parameterBindings: prepared?.parameterBindings ?? parameterBindings,
    hasQuery: Boolean(prepared),
  };
}

function streamCreateBody(ctx: RuntimeContext) {
  const { visibility, hasTitle, shareConsent } = createOptions(ctx);
  if (hasTitle) checkTitle(ctx.str('title'));
  return {
    fromStream: true,
    ...(hasTitle ? { title: ctx.str('title').trim() } : {}),
    visibility,
    shareConsent,
  };
}

function createBody(ctx: RuntimeContext, input = readUi(ctx)) {
  const { visibility, hasTitle, shareConsent } = createOptions(ctx);
  const title = hasTitle ? ctx.str('title') : input.title;
  checkTitle(title);
  const { ui, parameterBindings, hasQuery } = validateDeclarativeUi(input);
  return {
    body: {
      title: title.trim(),
      ui,
      ...(parameterBindings !== undefined ? { parameterBindings } : {}),
      visibility,
      shareConsent,
    },
    hasQuery,
  };
}

function updateBody(ctx: RuntimeContext) {
  const hasTitle = Boolean(ctx.has?.('title') ?? Boolean(ctx.str('title')));
  const hasUi = Boolean(ctx.str('ui')) || ctx.bool('stdin');
  if (!hasTitle && !hasUi) {
    throw new CliValidationError('Provide --title or --ui @page.json to update a page.');
  }
  const validated = hasUi ? validateDeclarativeUi(readUi(ctx)) : undefined;
  return {
    body: {
      version: pageVersion(ctx),
      ...(hasTitle ? { title: ctx.str('title') } : {}),
      ...(validated ? { ui: validated.ui } : {}),
      ...(validated?.parameterBindings !== undefined ? { parameterBindings: validated.parameterBindings } : {}),
      ...(ctx.has?.('shareConsent') ? { shareConsent: ctx.bool('shareConsent') } : {}),
    },
    hasQuery: Boolean(validated?.hasQuery),
  };
}

async function sendPageWrite(
  ctx: RuntimeContext,
  method: 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown>,
  options: { hasQuery?: boolean } = {},
) {
  const { agentSpaceId } = await resolvePageTarget(ctx);
  const destination = workspaceResourcePath(agentSpaceId, path);
  const write = method === 'POST' ? postWorkspaceApi : patchWorkspaceApi;
  const result = await write<Record<string, unknown>>(ctx, destination, body);
  const id = method === 'PATCH' ? ctx.str('pageId') : result?.pageId;
  if (typeof id !== 'string' || !id) return result;
  const includeStaticReceipt =
    !result.replayed &&
    !options.hasQuery &&
    object(body.ui) &&
    !hasDeclarativeQueries(body.ui);
  return {
    ...result,
    ...(includeStaticReceipt ? dataReceipt(body.ui as Record<string, unknown>) : {}),
    browserUrl: pageBrowserUrl(ctx.host(), agentSpaceId, id, result.url),
  };
}

export const listWorkspacePages: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'list',
  description: 'List accessible standalone native pages in an AgentSpace',
  flags: [...workspaceTargetFlags],
  risk: 'read',
  dryRun: (ctx) => targetDryRun(ctx, 'GET', '/pages'),
  execute: (ctx) => targetCall(ctx, 'GET', '/pages'),
};

export const getWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'get',
  description: 'Get a native page with its A2UI v3 definition, version, and management access',
  flags: [...workspaceTargetFlags, pageIdFlag],
  risk: 'read',
  dryRun: (ctx) => targetDryRun(ctx, 'GET', pagePath(ctx)),
  execute: (ctx) => targetCall(ctx, 'GET', pagePath(ctx)),
};

export const createWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'create',
  description: 'Create an A2UI page in one atomic request with optional declarative dataset queries.',
  helpText:
    'In a portal chat, emit one ae-ui-stream block ending with {"op":"done"} and run --from-stream so the server reads the stream draft, executes declared dataset queries, binds sources, and saves v1 atomically. Otherwise submit --ui @page.json (or an ae-ui-stream JSONL file). datasets[].query supports all 5 datasource kinds including app-table with recordMode "edit". Space members can view the saved page. Use a read-only preview for private requests. If a response is lost, check page list first.',
  flags: [
    ...workspaceTargetFlags,
    {
      name: 'title',
      type: 'string',
      desc: 'Registered page title, 1 to 120 trimmed characters; defaults to the JSON/stream title',
    },
    ...uiFlags,
    {
      name: 'from-stream',
      type: 'boolean',
      desc: 'Ask the server to commit the current turn ae-ui-stream draft atomically without resending JSON',
    },
    {
      name: 'share-consent',
      type: 'boolean',
      desc: 'Set false to block creation when sharing in this space is declined',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    if (usesStream(ctx)) streamCreateBody(ctx);
    else createBody(ctx);
  },
  dryRun: (ctx) => {
    const body = usesStream(ctx) ? streamCreateBody(ctx) : createBody(ctx).body;
    return targetDryRun(ctx, 'POST', '/pages', { ...body, pageKey: randomUUID() });
  },
  execute: (ctx) => {
    if (usesStream(ctx)) {
      return sendPageWrite(ctx, 'POST', '/pages', { ...streamCreateBody(ctx), pageKey: randomUUID() }, { hasQuery: true });
    }
    const { body, hasQuery } = createBody(ctx);
    return sendPageWrite(ctx, 'POST', '/pages', { ...body, pageKey: randomUUID() }, { hasQuery });
  },
};

export const updateWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'update',
  description: 'Update page content or title at the latest version with optional declarative dataset queries',
  helpText:
    'Supply --page-id, --version, and --title or --ui @page.json. datasets[].query uses the same declarative format as page create, and bound pages accept compatible column changes directly without unbinding first. For incremental changes to controls, datasets, sources, or nodes, prefer page patch.',
  flags: [
    ...workspaceTargetFlags,
    pageIdFlag,
    versionFlag,
    { ...titleFlag, required: false },
    ...uiFlags,
    {
      name: 'share-consent',
      type: 'boolean',
      desc: 'Explicit sharing consent when sharing a page with the AgentSpace',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    updateBody(ctx);
  },
  dryRun: (ctx) => targetDryRun(ctx, 'PATCH', pagePath(ctx), updateBody(ctx).body),
  execute: (ctx) => {
    const { body, hasQuery } = updateBody(ctx);
    return sendPageWrite(ctx, 'PATCH', pagePath(ctx), body, { hasQuery });
  },
};

export const archiveWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'archive',
  description: 'Archive an authorized native page using its latest version',
  flags: [...workspaceTargetFlags, pageIdFlag, versionFlag],
  risk: 'high-risk-write',
  validate: (ctx) => {
    pageVersion(ctx);
  },
  dryRun: (ctx) => targetDryRun(ctx, 'PATCH', pagePath(ctx), { version: pageVersion(ctx), archived: true }),
  execute: (ctx) => targetCall(ctx, 'PATCH', pagePath(ctx), { version: pageVersion(ctx), archived: true }),
};
