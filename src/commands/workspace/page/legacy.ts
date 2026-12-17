import { parseInteractiveView } from '../../../generated/a2ui-validator.js';
import { invalidViewError } from '../view/validation-error.js';
import { object } from './evidence-input.js';
import {
  dataReceipt,
  preparePageDefinition,
  prepareFirstWrite,
  fillCreatedPage,
  reconcilePageData,
} from './progressive.js';
import { checkTarget, targetKeyFlag, pageBrowserUrl } from './session.js';
import { workspaceResourcePath } from '../target.js';
import { patchWorkspaceApi, postWorkspaceApi } from '../client.js';
import { randomUUID } from 'node:crypto';
import { CliValidationError } from '../../../core/errors.js';
import type { Command, Flag, RuntimeContext } from '../../../framework/types.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import {
  pagePath,
  pageVersion,
  resolvePageTarget,
  pageTargetFlags as workspaceTargetFlags,
  pageTargetCall as targetCall,
  pageTargetDryRun as targetDryRun,
  readPageJson,
  requirePageUi,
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

const generatedKeys = new WeakMap<RuntimeContext, string>();
const uiFlags: Flag[] = [
  {
    name: 'ui',
    sensitive: true,
    type: 'string',
    desc: 'A2UI v3 JSON object or @file. For table-only tasks use a quoted inline object. Exclusive with --stdin',
  },
  { name: 'stdin', type: 'boolean', desc: 'Read raw A2UI JSON from piped stdin once' },
];

function readUi(ctx: RuntimeContext): Record<string, unknown> {
  return requirePageUi(readPageJson(ctx, 'ui'));
}

/** Exactly one definition source: the current turn stream, an inline/file JSON, or stdin. */
function usesStream(ctx: RuntimeContext): boolean {
  const fromStream = ctx.bool('fromStream');
  const hasUi = Boolean(ctx.str('ui'));
  const stdin = ctx.bool('stdin');
  if (fromStream && (hasUi || stdin))
    throw new CliValidationError('Use --from-stream, --ui, or --stdin, not more than one.');
  if (hasUi && stdin) throw new CliValidationError('Use either --stdin or --ui, not both.');
  if (!fromStream && !hasUi && !stdin) throw new CliValidationError('Supply --from-stream, --ui, or --stdin.');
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

/** Preview a streamed creation without contacting the server for the draft. */
function streamDryRunBody(ctx: RuntimeContext) {
  const { visibility, hasTitle, shareConsent } = createOptions(ctx);
  if (hasTitle) checkTitle(ctx.str('title'));
  return {
    fromStream: true,
    ...(ctx.str('pageKey') ? { pageKey: ctx.str('pageKey') } : {}),
    ...(hasTitle ? { title: ctx.str('title').trim() } : {}),
    visibility,
    shareConsent,
  };
}

async function readStreamDraft(ctx: RuntimeContext) {
  const draft = await targetCall<{ ui?: unknown }>(ctx, 'GET', '/pages/stream-draft');
  const input = draft?.ui;
  if (!object(input))
    throw new CliValidationError('The current turn did not return a streamed A2UI definition. Retry with --ui.');
  return input;
}

function createBody(ctx: RuntimeContext, input = readUi(ctx)) {
  const creation = preparePageDefinition(input);
  const ui: Record<string, unknown> = creation?.skeleton ?? input;
  const { visibility, hasTitle, shareConsent } = createOptions(ctx);
  const title = hasTitle ? ctx.str('title') : ui.title;
  checkTitle(title);
  if (!creation) {
    const parsed = parseInteractiveView(input);
    if (!parsed.ok) throw invalidViewError('Invalid page definition.', parsed);
  }
  let pageKey = ctx.str('pageKey');
  if (!pageKey) {
    pageKey = generatedKeys.get(ctx) || randomUUID();
    generatedKeys.set(ctx, pageKey);
  }
  const body = {
    pageKey,
    title: title.trim(),
    ui,
    visibility,
    shareConsent,
  };
  return { body, creation };
}

function updateBody(ctx: RuntimeContext) {
  const hasTitle = Boolean(ctx.has?.('title') ?? Boolean(ctx.str('title')));
  const hasUi = Boolean(ctx.str('ui')) || ctx.bool('stdin');
  if (!hasTitle && !hasUi) {
    throw new CliValidationError('Provide --title, --ui, or --stdin to update a page.');
  }
  return {
    version: pageVersion(ctx),
    ...(hasTitle ? { title: ctx.str('title') } : {}),
    ...(hasUi ? { ui: reconcilePageData(readUi(ctx)) } : {}),
    ...(ctx.has?.('shareConsent') ? { shareConsent: ctx.bool('shareConsent') } : {}),
  };
}

// Resolve the workspace and send the write directly. The server enforces structural,
// permission, and evidence checks at commit time.
async function checkedWrite(
  ctx: RuntimeContext,
  method: 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown>,
  creation?: ReturnType<typeof preparePageDefinition>,
) {
  const { agentSpaceId } = await resolvePageTarget(ctx);
  const target =
    method === 'PATCH'
      ? await checkTarget(ctx, agentSpaceId, { pageId: ctx.str('pageId'), version: pageVersion(ctx) }, body.ui ? 'update-ui' : undefined)
      : undefined;
  const reader = target?.expectedReader;
  const write = method === 'POST' ? postWorkspaceApi : patchWorkspaceApi;
  const destination = workspaceResourcePath(agentSpaceId, path);
  const first = creation ? await prepareFirstWrite(ctx, destination, creation) : undefined;
  const result = await write<Record<string, unknown>>(ctx, destination, {
    ...body,
    ...(first && { ui: first.ui }),
    ...(reader && { expectedReader: reader }),
    ...(target?.retryBlockId && { retryBlockId: target.retryBlockId }),
  });
  if (first) return fillCreatedPage(ctx, agentSpaceId, destination, result, first, body.shareConsent);
  const id = method === 'PATCH' ? ctx.str('pageId') : result?.pageId;
  if (typeof id !== 'string' || !id) return result;
  return {
    ...result,
    ...(!result.replayed && object(body.ui)
      ? dataReceipt(body.ui)
      : {}),
    ...target?.advance(result),
    browserUrl: pageBrowserUrl(ctx.host(), agentSpaceId, id, result.url),
  };
}

function checkBody(ctx: RuntimeContext) {
  const edit = Boolean(ctx.str('pageId'));
  if (edit !== Boolean(ctx.has?.('version') ?? ctx.num('version')))
    throw new CliValidationError('Supply --page-id and --version together for updates.');
  return {
    ui: edit ? reconcilePageData(readUi(ctx)) : readUi(ctx),
    ...(ctx.str('title') ? { title: ctx.str('title') } : {}),
    ...(edit ? { pageId: ctx.str('pageId'), version: pageVersion(ctx) } : {}),
  };
}
export const checkWorkspacePageEvidence: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'check-evidence',
  risk: 'read',
  description:
    'Verify page A2UI structure, target version, and workspace permissions without writing a page.',
  flags: [
    ...workspaceTargetFlags,
    ...uiFlags,
    { ...pageIdFlag, required: false },
    { ...versionFlag, required: false },
    { ...titleFlag, required: false },
  ],
  validate: (ctx) => {
    checkBody(ctx);
  },
  dryRun: (ctx) => targetDryRun(ctx, 'POST', '/pages/check-evidence', checkBody(ctx)),
  execute: (ctx) => targetCall(ctx, 'POST', '/pages/check-evidence', checkBody(ctx)),
};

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
  description: 'Create an A2UI page in the current space assets. Fill pending datasets progressively.',
  helpText:
    'In a portal chat, stream one ae-ui-stream block and commit it in the same turn with --from-stream, without resending JSON. Otherwise submit --ui @page.json (or an ae-ui-stream JSONL file) as soon as fields and layout are known. Use ready rows or one query per dataset. Reuse a dataset across cards. Inspect failed entries and retry only those on the same page. See ae-page-builder/examples/progressive.json. Space members can view the saved page. Use a read-only preview for private requests. Reuse the same page key and identical payload to replay a creation request.',
  flags: [
    ...workspaceTargetFlags,
    {
      name: 'page-key',
      type: 'string',
      minLength: 1,
      maxLength: 120,
      desc: 'Stable idempotency key scoped to the current actor and AgentSpace, up to 120 characters',
    },
    {
      name: 'title',
      type: 'string',
      desc: 'Registered page title, 1 to 120 trimmed characters; defaults to the JSON title without changing the JSON',
    },
    ...uiFlags,
    {
      name: 'from-stream',
      type: 'boolean',
      desc: 'Assemble the A2UI v3 definition from the current turn ae-ui-stream block without resending JSON',
    },
    {
      name: 'share-consent',
      type: 'boolean',
      desc: 'Set false to block creation when sharing in this space is declined',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    if (usesStream(ctx)) streamDryRunBody(ctx);
    else createBody(ctx);
  },
  dryRun: (ctx) =>
    targetDryRun(ctx, 'POST', '/pages', usesStream(ctx) ? streamDryRunBody(ctx) : createBody(ctx).body),
  execute: (ctx) => {
    const write = (input: Record<string, unknown>) => {
      const { body, creation } = createBody(ctx, input);
      return checkedWrite(ctx, 'POST', '/pages', body, creation);
    };
    return usesStream(ctx) ? readStreamDraft(ctx).then(write) : write(readUi(ctx));
  },
};

export const updateWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'update',
  description: 'Update page content or title at the latest version without changing who can view it',
  flags: [
    ...workspaceTargetFlags,
    pageIdFlag,
    versionFlag,
    targetKeyFlag,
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
  dryRun: (ctx) => targetDryRun(ctx, 'PATCH', pagePath(ctx), updateBody(ctx)),
  execute: (ctx) => checkedWrite(ctx, 'PATCH', pagePath(ctx), updateBody(ctx)),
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
