import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  DEV_RUN_LIST_LIMIT_MAX,
  optionalBoundedInt,
  requirePositiveSafeInt,
  requireSpaceCode,
} from './dev-run-options.js';

const toolName = 'flow_list_dev_runs';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    flowCode: requirePositiveSafeInt(ctx, 'flowCode'),
    limit: optionalBoundedInt(ctx, 'limit', 1, DEV_RUN_LIST_LIMIT_MAX),
  };
}

export const listDevRuns: Command = {
  service: 'dataops_flow',
  command: '+list_dev_runs',
  description: 'List recent DEV runs for a workflow ordered newest first (requires dwWorkflowEdit). Useful for recovering an executeId after a disconnected session.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'flowCode', type: 'number', required: true, desc: 'Task flow code' },
    { name: 'limit', type: 'number', required: false, desc: 'Maximum runs to return (1-50; default 10)' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
