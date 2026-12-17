import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readPageAgentIdentity } from '../../../core/cli-agent-context.js';
import { getConfigDir } from '../../../core/config.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { postWorkspaceApi, resolveWorkspaceApiBaseUrl } from '../client.js';
import { workspaceResourcePath } from '../target.js';

export type PageTarget = { pageId: string; version: number; blockId?: string; metricId?: string; elementPath?: string };
export type PageSelection = PageTarget | PageTarget[];
type Login = {
  userId: string;
  companyId: string | null;
  spaceId: string;
  conversationId?: string;
  selection?: PageSelection;
  capabilities?: Record<string, unknown>;
};
type Scope = Pick<Login, 'userId' | 'companyId' | 'spaceId'> & { host: string; session: string };
const invalidTarget = () =>
  new CliValidationError(
    'The pinned page target is missing, expired or different. Confirm the intended page and read its current version again.',
  );
const namePattern = /^(?:target-[a-f0-9-]{36}|advance-[a-f0-9-]{36}-[0-9]{1,16})$/;
const lifetime = 60 * 60 * 1000;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function scopedPageKey({ host, userId, companyId, spaceId, session }: Scope) {
  if (![host, userId, spaceId, session].every((v) => typeof v === 'string' && v.trim()))
    throw invalidTarget();
  return digest([host, companyId ?? null, userId, spaceId, session]);
}

export function selectedPage(selection: PageSelection): Pick<PageTarget, 'pageId' | 'version'> {
  if (!Array.isArray(selection)) return selection;
  const page = selection[0];
  if (!page || !selection.every((item) => item.pageId === page.pageId && item.version === page.version))
    throw invalidTarget();
  return page;
}

function sameCard(a: PageTarget, b: PageTarget) {
  return a.blockId === b.blockId && a.metricId === b.metricId;
}

// Every file is immutable. Separate writes cannot replace another turn's selected page.
export function pageStore(root: string, key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw invalidTarget();
  const dir = path.join(root, key);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0))
    throw invalidTarget();
  const entries = () =>
    fs
      .readdirSync(dir)
      .filter((n) => namePattern.test(n))
      .map((name) => {
        const file = path.join(dir, name);
        return { name, file, stat: fs.lstatSync(file, { throwIfNoEntry: false }) };
      })
      .filter((e) => e.stat?.isFile())
      .sort((a, b) => b.stat!.mtimeMs - a.stat!.mtimeMs);
  function load(name: string): unknown {
    if (!namePattern.test(name)) return;
    let fd: number | undefined;
    try {
      fd = fs.openSync(
        path.join(dir, name),
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
      );
      const info = fs.fstatSync(fd);
      if (!info.isFile() || info.size > 768 * 1024 || Date.now() - info.mtimeMs > lifetime) return;
      return JSON.parse(fs.readFileSync(fd, 'utf8'));
    } catch {
      return;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  function writeOnce(name: string, value: unknown) {
    if (!namePattern.test(name)) throw invalidTarget();
    const tmp = path.join(dir, '.' + randomUUID());
    const content = JSON.stringify(value);
    if (Buffer.byteLength(content) > 768 * 1024)
      throw new CliValidationError('Page session target exceeds the local session size limit.');
    fs.writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
    try {
      fs.linkSync(tmp, path.join(dir, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    } finally {
      fs.unlinkSync(tmp);
    }
    for (const e of entries()) {
      if (Date.now() - e.stat!.mtimeMs > lifetime) {
        try {
          fs.unlinkSync(e.file);
        } catch {
          /* Another command can expire the same entry. */
        }
      }
    }
  }
  function fixedKey(turn: string) {
    const h = digest(['turn', turn]);
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-');
  }
  function assertTarget(id: string, target: PageSelection) {
    const original = load('target-' + id) as PageSelection | undefined;
    if (!original) throw invalidTarget();
    const pinned = selectedPage(original);
    const { pageId, version } = selectedPage(target);
    if (
      pinned.pageId !== pageId ||
      (pinned.version !== version && load('advance-' + id + '-' + version) !== pageId)
    ) throw invalidTarget();

    if (Array.isArray(target)) {
      if (
        !Array.isArray(original) || original.length !== target.length ||
        !target.every((item, i) => sameCard(item, original[i]))
      ) throw invalidTarget();
    } else if (Array.isArray(original)) {
      if (!target.blockId || !original.some((item) => sameCard(item, target))) throw invalidTarget();
    } else if (
      (original.blockId && original.blockId !== target.blockId) ||
      (original.metricId && original.metricId !== target.metricId)
    ) throw invalidTarget();
  }
  return {
    pin(target: PageSelection, turn?: string) {
      selectedPage(target);
      const id = turn ? fixedKey(turn) : randomUUID();
      writeOnce('target-' + id, target);
      assertTarget(id, target);
      return id;
    },
    assertTarget,
    pinnedBlock(key?: string, turn?: string) {
      const id = key || (turn && fixedKey(turn));
      const selection = id ? load('target-' + id) as PageSelection | undefined : undefined;
      return Array.isArray(selection) ? undefined : selection?.blockId;
    },
    advance(id: string, sent: PageTarget, result: { pageId?: unknown; version?: unknown }) {
      if (result.pageId !== sent.pageId || result.version !== sent.version + 1) return;
      assertTarget(id, sent);
      writeOnce('advance-' + id + '-' + result.version, sent.pageId);
    },
  };
}

export function resolvePageLink(base: string, relative: string) {
  if (!/^\/(?!\/)/.test(relative) || relative.includes('\\')) throw invalidTarget();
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
    throw invalidTarget();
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
) {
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

export async function pageSession(
  ctx: RuntimeContext,
  spaceId: string,
  input: { selection?: unknown; identityOnly?: true } = {},
) {
  const login = await postWorkspaceApi<Login>(ctx, workspaceResourcePath(spaceId, '/pages/session-context'), input);
  if (!login?.userId || login.spaceId !== spaceId) throw invalidTarget();
  const local = readPageAgentIdentity();
  const session = login.conversationId
    ? 'run:' + login.conversationId
    : local.agent_session_id && 'client:' + JSON.stringify([local.agent_client, local.agent_session_id]);
  if (process.env.TE_AGENT_CONVERSATION_ID && login.conversationId !== process.env.TE_AGENT_CONVERSATION_ID)
    throw invalidTarget();
  const host = resolveWorkspaceApiBaseUrl(ctx.host());
  const store = session
    ? pageStore(path.join(getConfigDir(), 'page-sessions'), scopedPageKey({ ...login, host, session }))
    : undefined;
  return { login, store, host, turn: local.agent_turn_id };
}

export const targetKeyFlag: Flag = {
  name: 'target-key',
  type: 'string',
  desc: 'Immutable page and version selected by page context for this write.',
};
export function createdPageTurn(turn: string, pageId: string) {
  return JSON.stringify(['created', turn, pageId]);
}
export async function checkTarget(ctx: RuntimeContext, spaceId: string, target: PageTarget, mode?: 'created' | 'update-ui') {
  const supplied = ctx.str('targetKey');
  const turn = readPageAgentIdentity().agent_turn_id;
  if (!supplied && (!turn || process.env.TE_AGENT_CONVERSATION_ID?.trim())) return;
  const { store, login } = await pageSession(ctx, spaceId, { identityOnly: true });
  if (!store) throw invalidTarget();
  // An update from a card selection can only restore the selected dataset.
  // The server independently checks the original layout and signed rows.
  const retryBlockId = mode === 'update-ui' ? store.pinnedBlock(supplied, turn) : undefined;
  const sent = retryBlockId ? { ...target, blockId: retryBlockId } : target;
  const key = supplied || store.pin(sent, mode === 'created' && turn ? createdPageTurn(turn, sent.pageId) : turn);
  store.assertTarget(key, sent);
  return {
    retryBlockId,
    expectedReader: { userId: login.userId, companyId: login.companyId ?? null },
    advance: (result: { pageId?: unknown; version?: unknown }) => {
      try {
        store.advance(key, sent, result);
        return {};
      } catch {
        return { contextWarning: 'Page was written. Read the current version before your next edit.' };
      }
    },
  };
}
