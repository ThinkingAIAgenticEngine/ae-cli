import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import { requirePositiveSafeInt, requireSpaceCode } from './dev-run-options.js';

const toolName = 'flow_stop_dev_run';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    flowCode: requirePositiveSafeInt(ctx, 'flowCode'),
    executeId: requirePositiveSafeInt(ctx, 'executeId'),
  };
}

export const stopDevRun: Command = {
  service: 'dataops_flow',
  command: '+stop_dev_run',
  description: 'Stop one active DEV workflow run by executeId (requires dwWorkflowEdit and --yes confirmation). Strictly scoped to env=DEV and the given flowCode; does not affect PROD instances.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'flowCode', type: 'number', required: true, desc: 'Task flow code' },
    { name: 'executeId', type: 'number', required: true, desc: 'DEV run executeId to stop' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
