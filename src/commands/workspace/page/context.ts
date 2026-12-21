import { isDeepStrictEqual } from 'node:util';
import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import { getWorkspaceApi } from '../client.js';
import { workspaceResourcePath } from '../target.js';
import {
  fetchPageSessionContext,
  pageBrowserUrl,
  pageTargetDryRun,
  pageTargetFlags,
  readPageJson,
  resolvePageTarget,
} from './shared.js';

function selection(ctx: RuntimeContext) {
  if (!ctx.str('selection')) return;
  if (ctx.str('pageId')) throw new CliValidationError('Choose --selection or --page-id, not both.');
  const value = readPageJson(ctx, 'selection', 4096);
  const items = Array.isArray(value) ? value : [value];
  if (!items.length) throw new CliValidationError('The browser selection must contain at least one item.');
  const origin = new URL(ctx.host()).origin;
  if (!items.every((item) => item && typeof item === 'object' && item.origin === origin))
    throw new CliValidationError('The browser selection must come from the active AE host.');
  return value;
}

function targetPageId(target: unknown): string | undefined {
  const item = Array.isArray(target) ? target[0] : target;
  if (item && typeof item === 'object' && 'pageId' in item && typeof item.pageId === 'string') {
    return item.pageId;
  }
  return undefined;
}

export const pageContextCommand: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'context',
  risk: 'read',
  sensitiveOutput: true,
  description: 'Verify workspace capabilities or resolve an explicitly selected page target.',
  flags: [
    ...pageTargetFlags,
    {
      name: 'selection',
      type: 'string',
      sensitive: true,
      desc: 'Browser selection JSON object or @file (up to 4 KiB): one target or a nonempty array from the same page and version.',
    },
    {
      name: 'page-id',
      type: 'string',
      desc: 'Exact user-selected page ID, if no browser selection is provided.',
    },
  ],
  validate: (ctx) => { selection(ctx); },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', '/pages/session-context', { selection: selection(ctx) }),
  execute: async (ctx) => {
    const input = { selection: selection(ctx) };
    const { agentSpaceId } = await resolvePageTarget(ctx);
    const login = await fetchPageSessionContext(ctx, agentSpaceId, input);
    let target = login.selection;
    if (input.selection && !isDeepStrictEqual(input.selection, target)) {
      throw new CliValidationError('The platform did not verify the complete browser selection.');
    }
    if (ctx.str('pageId')) {
      const id = ctx.str('pageId');
      const page = await getWorkspaceApi<{ id: string; version: number }>(
        ctx,
        workspaceResourcePath(agentSpaceId, '/pages/' + encodeURIComponent(id)),
      );
      if (page.id !== id || !Number.isSafeInteger(page.version) || page.version < 1) {
        throw new CliValidationError('Page not verified.');
      }
      target = { pageId: id, version: page.version };
    }
    const pageId = targetPageId(target);
    const url = pageId ? pageBrowserUrl(ctx.host(), agentSpaceId, pageId) : undefined;
    return {
      workspaceId: agentSpaceId,
      capabilities: login.capabilities,
      target: target ?? null,
      url,
    };
  },
};
