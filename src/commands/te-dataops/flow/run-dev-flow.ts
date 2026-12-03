import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  DEV_RUN_MAX_ROWS_DEFAULT,
  DEV_RUN_MAX_ROWS_MAX,
  DEV_RUN_TAIL_LINES_DEFAULT,
  DEV_RUN_TAIL_LINES_MAX,
  DEV_RUN_WAIT_TIMEOUT_DEFAULT,
  DEV_RUN_WAIT_TIMEOUT_MAX,
  DEV_RUN_WAIT_TIMEOUT_MIN,
  optionalBaseDate,
  optionalBoundedInt,
  optionalFailureStrategy,
  optionalPositiveSafeInt,
  optionalStringParamsMap,
  requirePositiveSafeInt,
  requireSpaceCode,
  validateBaseDateConflict,
  waitForDevRun,
} from './dev-run-options.js';

const toolName = 'flow_run_dev_flow';
const detailToolName = 'flow_get_dev_run';

interface RunDevFlowConfig {
  requestArgs: Record<string, unknown>;
  wait: boolean;
  timeoutSeconds: number;
  tailLines: number;
  maxRows: number;
  rawAnsi: boolean;
}

function parseConfig(ctx: RuntimeContext): RunDevFlowConfig {
  const spaceCode = requireSpaceCode(ctx);
  const flowCode = requirePositiveSafeInt(ctx, 'flowCode');
  const taskCode = optionalPositiveSafeInt(ctx, 'taskCode');
  const baseDate = optionalBaseDate(ctx);
  const params = optionalStringParamsMap(ctx);
  validateBaseDateConflict(baseDate, params);
  const failureStrategy = optionalFailureStrategy(ctx);

  const wait = ctx.bool('wait');
  const timeout = optionalBoundedInt(ctx, 'timeout', DEV_RUN_WAIT_TIMEOUT_MIN, DEV_RUN_WAIT_TIMEOUT_MAX);
  const tailLines = optionalBoundedInt(ctx, 'tailLines', 1, DEV_RUN_TAIL_LINES_MAX);
  const maxRows = optionalBoundedInt(ctx, 'maxRows', 1, DEV_RUN_MAX_ROWS_MAX);
  const rawAnsi = ctx.bool('rawAnsi');

  if (!wait && timeout !== undefined) {
    throw new CliValidationError('--timeout can only be used together with --wait', {
      location: { field: 'timeout' },
    });
  }

  return {
    requestArgs: {
      spaceCode,
      flowCode,
      taskCode,
      baseDate,
      params,
      failureStrategy,
    },
    wait,
    timeoutSeconds: timeout ?? DEV_RUN_WAIT_TIMEOUT_DEFAULT,
    tailLines: tailLines ?? DEV_RUN_TAIL_LINES_DEFAULT,
    maxRows: maxRows ?? DEV_RUN_MAX_ROWS_DEFAULT,
    rawAnsi,
  };
}

export const runDevFlow: Command = {
  service: 'dataops_flow',
  command: '+run_dev_flow',
  description: 'Trigger one DEV workflow run without releasing to PROD (requires dwWorkflowEdit). Pass --taskCode to run only that single node (TASK_ONLY, supports mocking custom IN params via --params); omit --taskCode to run the entire DEV workflow (system params only). Async by default; pass --wait for bounded polling that returns status, ANSI-stripped tail log, SQL preview, and OUT parameters on completion (or timedOut=true with status=RUNNING without killing the run).',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'flowCode', type: 'number', required: true, desc: 'Task flow code' },
    { name: 'taskCode', type: 'number', required: false, desc: 'Optional taskCode for single-node DEV run (TASK_ONLY); omit to run the whole DEV workflow' },
    { name: 'baseDate', type: 'string', required: false, desc: 'Optional data date in yyyy-MM-dd format; maps to runtime parameter bd' },
    { name: 'params', type: 'json', required: false, desc: 'Optional JSON object of string runtime params (system params, plus custom IN params in single-node mode)' },
    { name: 'failureStrategy', type: 'string', required: false, desc: 'Optional whole-flow failure strategy: CONTINUE (default) or END' },
    { name: 'wait', type: 'boolean', required: false, desc: 'Wait with bounded polling until terminal status or --timeout; does not kill the run on timeout' },
    { name: 'timeout', type: 'number', required: false, desc: 'Wait timeout in seconds when --wait is set (10-600; default 120)' },
    { name: 'tailLines', type: 'number', required: false, desc: 'Max main log tail lines returned when --wait completes (1-1000; default 200)' },
    { name: 'maxRows', type: 'number', required: false, desc: 'Max SQL preview rows returned when --wait completes (1-200; default 50)' },
    { name: 'rawAnsi', type: 'boolean', required: false, desc: 'Keep raw ANSI escape codes in --wait log output (default false)' },
  ],
  risk: 'write',
  validate: (ctx) => {
    parseConfig(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, parseConfig(ctx).requestArgs),
  execute: async (ctx) => {
    const config = parseConfig(ctx);
    const submitResponse = await callDataopsApi(ctx, toolName, config.requestArgs) as Record<string, unknown>;
    if (!config.wait) {
      return submitResponse;
    }
    const submitResult = (submitResponse?.result ?? submitResponse) as Record<string, unknown>;
    const executeId = submitResult?.executeId;
    if (typeof executeId !== 'number' && typeof executeId !== 'string') {
      return submitResponse;
    }

    const detailArgs: Record<string, unknown> = {
      spaceCode: config.requestArgs.spaceCode,
      flowCode: config.requestArgs.flowCode,
      executeId,
      includeLog: true,
      tailLines: config.tailLines,
      maxRows: config.maxRows,
      rawAnsi: config.rawAnsi,
    };
    if (config.requestArgs.taskCode !== undefined) {
      detailArgs.taskCode = config.requestArgs.taskCode;
    }

    return waitForDevRun({
      timeoutSeconds: config.timeoutSeconds,
      fetchRun: async () => await callDataopsApi(ctx, detailToolName, detailArgs) as Record<string, unknown>,
    });
  },
};
