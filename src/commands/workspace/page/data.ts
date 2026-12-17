import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildWorkspaceCliUrl, getWorkspaceApi, WORKSPACE_CLI_BASE_PATH } from '../client.js';
import { workspaceTargetFlags, workspaceTargetParams } from '../target.js';
import { pageIdFlag } from './shared.js';

function dataPath(ctx: RuntimeContext) {
  return WORKSPACE_CLI_BASE_PATH + '/page-data/' + encodeURIComponent(ctx.str('pageId')) + '?' + workspaceTargetParams(ctx);
}
export const readWorkspacePageData: Command = {
  service: 'workspace', resource: 'page', command: 'data', risk: 'read', sensitiveOutput: true,
  description: 'Read current page datasets and source freshness for the caller without starting a refresh',
  flags: [...workspaceTargetFlags, pageIdFlag],
  dryRun: ctx => ({ method: 'GET', url: buildWorkspaceCliUrl(ctx, dataPath(ctx)) }),
  execute: ctx => getWorkspaceApi(ctx, dataPath(ctx)),
};
