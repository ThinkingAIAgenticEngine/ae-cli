import { checkTarget, targetKeyFlag } from './session.js';
import { postWorkspaceApi } from '../client.js';
import { workspaceResourcePath } from '../target.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import {
  pageTargetFlags,
  pageIdFlag,
  versionFlag,
  pagePath,
  pageVersion,
  resolvePageTarget,
  pageTargetDryRun,
  readPageJson,
} from './shared.js';
function body(ctx: RuntimeContext) {
  return {
    version: pageVersion(ctx),
    blockId: ctx.str('blockId'),
    ...(ctx.str('metricId') ? { metricId: ctx.str('metricId') } : {}),
    card: readPageJson(ctx, 'card', 32768),
  };
}
export const patchWorkspacePageCard: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'patch-card',
  description: 'Replace one card or metric using current page permissions and CAS',
  flags: [
    ...pageTargetFlags,
    pageIdFlag,
    versionFlag,
    targetKeyFlag,
    { name: 'block-id', type: 'string', required: true, desc: 'Existing block ID' },
    { name: 'metric-id', type: 'string', desc: 'Existing metric ID within a Metrics block' },
    {
      name: 'card',
      type: 'string',
      required: true,
      desc: 'JSON card definition file, optionally prefixed with @, at most 32 KB',
    },
  ],
  risk: 'write',
  validate: (ctx) => {
    body(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', `${pagePath(ctx)}/patch-card`, body(ctx)),
  execute: async (ctx) => {
    const input = body(ctx);
    const { agentSpaceId } = await resolvePageTarget(ctx);
    const target = await checkTarget(ctx, agentSpaceId, {
      pageId: ctx.str('pageId'),
      version: input.version,
      blockId: input.blockId,
      metricId: input.metricId,
    });
    const result = await postWorkspaceApi<{ pageId: string; version: number }>(
      ctx,
      workspaceResourcePath(agentSpaceId, pagePath(ctx) + '/patch-card'),
      { ...input, ...(target && { expectedReader: target.expectedReader }) },
    );
    return { ...result, ...target?.advance(result) };
  },
};
