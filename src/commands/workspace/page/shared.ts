import fs from 'node:fs';
import { isatty } from 'node:tty';
import { extractLatestUiStreamFence, finalizeStreamedDefinition, getInteractiveViewMaxBytes } from '../../../generated/a2ui-validator.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { postWorkspaceApi, resolveWorkspaceApiBaseUrl } from '../client.js';
import { targetCall, targetDryRun } from '../shared.js';
import { resolveWorkspaceTarget, workspaceResourcePath, workspaceTargetFlags } from '../target.js';

export const pageTargetFlags: Flag[] = [...workspaceTargetFlags];

export const pageIdFlag: Flag = {
  name: 'page-id',
  type: 'string',
  required: true,
  minLength: 1,
  desc: 'Native WorkspacePage ID',
};
export const versionFlag: Flag = {
  name: 'version',
  type: 'number',
  required: true,
  min: 1,
  desc: 'Latest positive integer page version; conflicts require rereading',
};
export function requirePageUi(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !('schemaVersion' in value) || value.schemaVersion !== 3 ||
      !('ui' in value) || !Array.isArray(value.ui))
    throw new CliValidationError('Expected an A2UI v3 document with schemaVersion 3 and a ui array.');
  return value as Record<string, unknown>;
}

export function pagePath(ctx: RuntimeContext) {
  return `/pages/${encodeURIComponent(ctx.str('pageId'))}`;
}
export function pageVersion(ctx: RuntimeContext) {
  const version = ctx.num('version');
  if (!Number.isSafeInteger(version) || version < 1)
    throw new CliValidationError('--version must be a positive safe integer.');
  return version;
}
export function resolvePageTarget(ctx: RuntimeContext) {
  return resolveWorkspaceTarget(ctx);
}
export function pageTargetDryRun(ctx: RuntimeContext, method: string, suffix: string, body?: unknown) {
  return targetDryRun(ctx, method, suffix, body);
}
export function pageTargetCall<T>(
  ctx: RuntimeContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  suffix: string,
  body?: unknown,
) {
  return targetCall<T>(ctx, method, suffix, body);
}
const cache = new WeakMap<RuntimeContext, Map<string, unknown>>();

function isStreamOperation(value: unknown): boolean {
  return value !== null && typeof value === 'object' && Object.hasOwn(value, 'op');
}

/** Assemble a streamed definition offline with the same reducer the portal uses. */
function assembleUiStream(text: string): Record<string, unknown> {
  const finalized = finalizeStreamedDefinition(text) as
    | { ok: true; definition: Record<string, unknown> }
    | {
        ok: false;
        reason: string;
        invalidLines?: { line: number; reason: string }[];
        orphanChildren?: { id: string; parentId: string }[];
      };
  if (!finalized.ok) {
    const details: string[] = [];
    if (finalized.invalidLines?.length) {
      details.push(
        `invalid lines: ${finalized.invalidLines.map((item) => `line ${item.line} (${item.reason})`).join('; ')}`,
      );
    }
    if (finalized.orphanChildren?.length) {
      details.push(
        `orphan children: ${finalized.orphanChildren.map((item) => `${item.id} -> missing parent ${item.parentId}`).join('; ')}`,
      );
    }
    const suffix = details.length ? ` (${details.join('; ')})` : '';
    throw new CliValidationError(`The ae-ui-stream definition is invalid: ${finalized.reason}${suffix}.`);
  }
  return finalized.definition;
}

/** --ui accepts one A2UI JSON object, an ae-ui-stream fence, or JSONL stream operations. */
function parseUiText(text: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const [firstLine] = text.trimStart().split('\n', 1);
    if (firstLine && !firstLine.startsWith('```')) {
      let firstParsed: unknown;
      try {
        firstParsed = JSON.parse(firstLine);
      } catch {
        // Fall through to fenced stream extraction.
      }
      if (isStreamOperation(firstParsed)) return assembleUiStream(text);
    }
    const fence = extractLatestUiStreamFence(text, true);
    if (fence) return assembleUiStream(fence.body);
    throw error;
  }
  return isStreamOperation(parsed) ? assembleUiStream(text) : parsed;
}

/** Bound both stdin and held file descriptors; validation and execution consume one snapshot. */
export function readPageJson(ctx: RuntimeContext, flag: string, limit = getInteractiveViewMaxBytes()): unknown {
  let values = cache.get(ctx);
  if (!values) {
    values = new Map();
    cache.set(ctx, values);
  }
  if (values.has(flag)) return values.get(flag);
  const stdin = flag === 'ui' && ctx.bool('stdin');
  const value = ctx.str(flag);
  if (stdin && value) throw new CliValidationError('Use either --stdin or --ui, not both.');
  // Initializing process.stdin can switch a pipe to nonblocking mode before readSync.
  if (stdin && isatty(0)) throw new CliValidationError('--stdin requires piped JSON input.');
  const trimmed = value.trimStart();
  const inlineStream = flag === 'ui' && trimmed.startsWith('```');
  const inlineJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  if (inlineJson || inlineStream) {
    if (Buffer.byteLength(value) > limit) throw new CliValidationError('--' + flag + ' exceeds the allowed size.');
    try {
      const input = flag === 'ui' ? parseUiText(value) : JSON.parse(value);
      values.set(flag, input);
      return input;
    } catch (error) {
      if (error instanceof CliValidationError) throw error;
      throw new CliValidationError(
        flag === 'ui'
          ? 'Supply a valid A2UI JSON object or ae-ui-stream definition.'
          : `Supply valid JSON for --${flag}.`,
      );
    }
  }
  let fd: number | undefined;
  let owned = false;
  try {
    if (stdin) {
      fd = 0;
    } else {
      if (!value) throw new Error('missing');
      // Nonblocking open lets fstat reject FIFOs before a writer connects.
      fd = fs.openSync(
        value.startsWith('@') ? value.slice(1) : value,
        fs.constants.O_RDONLY | fs.constants.O_NONBLOCK,
      );
      owned = true;
      if (!fs.fstatSync(fd).isFile()) throw new Error('not a regular file');
    }
    const chunks: Buffer[] = [];
    let total = 0;
    while (total <= limit) {
      const chunk = Buffer.alloc(Math.min(16384, limit + 1 - total));
      let read: number;
      try {
        read = fs.readSync(fd, chunk, 0, chunk.length, null);
      } catch (error) {
        // Node can open stdin in nonblocking mode. Wait for the next pipe chunk without spinning.
        if (!stdin || (error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
        continue;
      }
      if (!read) break;
      chunks.push(chunk.subarray(0, read));
      total += read;
    }
    if (total > limit) throw new CliValidationError(`--${flag} JSON exceeds ${limit} bytes.`);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    const parsed = flag === 'ui' ? parseUiText(text) : JSON.parse(text);
    values.set(flag, parsed);
    return parsed;
  } catch (error) {
    if (error instanceof CliValidationError) throw error;
    throw new CliValidationError(`--${flag} must be a readable regular UTF-8 JSON file or valid piped JSON.`);
  } finally {
    if (owned && fd !== undefined) fs.closeSync(fd);
  }
}

export { validateParameterBindings, type ParameterBinding } from '../shared.js';

const MAX_QUERY_BYTES = 256 * 1024;

export function readPageRequest(ctx: RuntimeContext, name: 'query') {
  const inline = ctx.has?.(name + 'Json');
  if (!inline) return readPageJson(ctx, name, MAX_QUERY_BYTES);
  if (ctx.str(name)) throw new CliValidationError('Use either --' + name + ' or --' + name + '-json.');
  const value = ctx.json(name + 'Json');
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Buffer.byteLength(JSON.stringify(value)) > MAX_QUERY_BYTES
  )
    throw new CliValidationError('--' + name + '-json requires a JSON object of at most 256 KiB.');
  return value;
}

const invalidLink = () =>
  new CliValidationError('Invalid page URL or session context for this workspace.');

export function resolvePageLink(base: string, relative: string): string {
  if (!/^\/(?!\/)/.test(relative) || relative.includes('\\')) throw invalidLink();
  const url = new URL(base);
  const prefix = url.pathname.replace(/\/+$/, '');
  const link = new URL(relative.startsWith(prefix + '/') ? relative : prefix + relative, url);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    link.origin !== url.origin ||
    !link.pathname.startsWith(prefix + '/')
  )
    throw invalidLink();
  return link.href;
}

/** Build the public page link independently of the host used for API authentication. */
export function pageBrowserUrl(
  host: string,
  spaceId: string,
  pageId: string,
  serverPath?: unknown,
  options: { inTask?: boolean; publicBase?: string } = {
    inTask: Boolean(process.env.TE_AGENT_CONVERSATION_ID),
    publicBase: process.env.AE_CLI_PUBLIC_WEB_URL || process.env.AE_CLI_WEB_HOST,
  },
): string {
  const params = new URLSearchParams({ agentSpaceId: spaceId, pageId });
  const link = '/workspace/resident?' + params;
  let publicUrl: URL | undefined;
  if (options.publicBase) {
    try {
      const candidate = new URL(options.publicBase);
      if (
        ['http:', 'https:'].includes(candidate.protocol) &&
        !candidate.username &&
        !candidate.password &&
        !candidate.search &&
        !candidate.hash
      )
        publicUrl = candidate;
    } catch {
      /* An invalid display URL must not turn a committed operation into a failure. */
    }
  }
  const base = resolveWorkspaceApiBaseUrl(host);
  let path = new URL(resolvePageLink(base, link)).pathname;
  if (typeof serverPath === 'string' && /^\/(?!\/)/.test(serverPath) && !serverPath.includes('\\')) {
    const parsed = new URL(serverPath, 'https://portal.invalid');
    if (
      /^\/(?:[A-Za-z0-9_-]+\/)*workspace\/resident$/.test(parsed.pathname) &&
      parsed.searchParams.getAll('agentSpaceId').length === 1 &&
      parsed.searchParams.getAll('pageId').length === 1 &&
      parsed.searchParams.get('agentSpaceId') === spaceId &&
      parsed.searchParams.get('pageId') === pageId
    ) {
      path = parsed.pathname;
      const chats = parsed.searchParams.getAll('reportChat');
      if (chats.length === 1 && /^[A-Za-z0-9_-]{1,191}$/.test(chats[0])) {
        params.set('reportChat', chats[0]);
      }
    }
  }
  const result = path + '?' + params;
  if (publicUrl) {
    try {
      return /^\/+$/u.test(publicUrl.pathname)
        ? resolvePageLink(publicUrl.origin, result)
        : resolvePageLink(publicUrl.href, '/workspace/resident?' + params);
    } catch {
      return result;
    }
  }
  return options.inTask || options.publicBase ? result : resolvePageLink(new URL(base).origin, result);
}

export type PageSessionContext = {
  userId: string;
  companyId: string | null;
  spaceId: string;
  conversationId?: string;
  selection?: unknown;
  capabilities?: Record<string, unknown>;
};

export async function fetchPageSessionContext(
  ctx: RuntimeContext,
  spaceId: string,
  input: { selection?: unknown } = {},
): Promise<PageSessionContext> {
  const login = await postWorkspaceApi<PageSessionContext>(
    ctx,
    workspaceResourcePath(spaceId, '/pages/session-context'),
    input,
  );
  if (!login?.userId || login.spaceId !== spaceId) throw invalidLink();
  return login;
}
