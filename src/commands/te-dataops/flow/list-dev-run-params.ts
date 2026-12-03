import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  optionalPositiveSafeInt,
  requirePositiveSafeInt,
  requireSpaceCode,
} from './dev-run-options.js';

const toolName = 'flow_list_dev_run_params';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    flowCode: requirePositiveSafeInt(ctx, 'flowCode'),
    taskCode: optionalPositiveSafeInt(ctx, 'taskCode'),
  };
}

export const listDevRunParams: Command = {
  service: 'dataops_flow',
  command: '+list_dev_run_params',
  description: 'Discover assignable parameters before a DEV workflow run (requires dwWorkflowEdit). Pass --taskCode for single-node TASK_ONLY mode (lists system params and custom IN parameters to mock); omit --taskCode for whole DEV flow mode (system params only).',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'flowCode', type: 'number', required: true, desc: 'Task flow code' },
    { name: 'taskCode', type: 'number', required: false, desc: 'Optional task code for single-node DEV run; omit for whole DEV flow' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
