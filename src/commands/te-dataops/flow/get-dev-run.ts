import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  DEV_RUN_MAX_ROWS_MAX,
  DEV_RUN_TAIL_LINES_MAX,
  optionalBoundedInt,
  optionalPositiveSafeInt,
  requirePositiveSafeInt,
  requireSpaceCode,
} from './dev-run-options.js';

const toolName = 'flow_get_dev_run';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const args: Record<string, unknown> = {
    spaceCode: requireSpaceCode(ctx),
    flowCode: requirePositiveSafeInt(ctx, 'flowCode'),
    executeId: requirePositiveSafeInt(ctx, 'executeId'),
    taskCode: optionalPositiveSafeInt(ctx, 'taskCode'),
    tailLines: optionalBoundedInt(ctx, 'tailLines', 1, DEV_RUN_TAIL_LINES_MAX),
    maxRows: optionalBoundedInt(ctx, 'maxRows', 1, DEV_RUN_MAX_ROWS_MAX),
  };
  const includeLog = ctx.optionalBool?.('includeLog');
  if (includeLog !== undefined) {
    args.includeLog = includeLog;
  }
  const rawAnsi = ctx.optionalBool?.('rawAnsi');
  if (rawAnsi !== undefined) {
    args.rawAnsi = rawAnsi;
  }
  return args;
}

export const getDevRun: Command = {
  service: 'dataops_flow',
  command: '+get_dev_run',
  description: 'Inspect a DEV workflow run by executeId (requires dwWorkflowEdit). Returns status, isTerminal, tasks, and optional bounded taskDetail with ANSI-stripped tail log, SQL queryResult preview, and runtimeParams.outputParams.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'flowCode', type: 'number', required: true, desc: 'Task flow code' },
    { name: 'executeId', type: 'number', required: true, desc: 'DEV run executeId from +run_dev_flow or +list_dev_runs' },
    { name: 'taskCode', type: 'number', required: false, desc: 'Optional taskCode to inspect one task node log, SQL preview, and OUT parameters' },
    { name: 'includeLog', type: 'boolean', required: false, desc: 'Include bounded taskDetail (auto-expands single-node run or first failed task on whole-flow run)' },
    { name: 'tailLines', type: 'number', required: false, desc: 'Max main log tail lines (1-1000; default 200)' },
    { name: 'maxRows', type: 'number', required: false, desc: 'Max SQL preview rows (1-200; default 50)' },
    { name: 'rawAnsi', type: 'boolean', required: false, desc: 'Keep raw ANSI escape codes in log output (default false)' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
