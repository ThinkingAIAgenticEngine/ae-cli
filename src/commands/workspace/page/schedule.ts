import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import {
  pageIdFlag,
  pagePath,
  pageTargetCall,
  pageTargetDryRun,
  pageTargetFlags,
  pageVersion,
  versionFlag,
} from './shared.js';

export const getWorkspacePageSchedule: Command = {
  service: 'workspace',
  resource: 'page',
  command: 'schedule-get',
  risk: 'read',
  sensitiveOutput: true,
  description: 'Read the independent page refresh schedule, page version, snapshot, recent runs, platform time zone and next run time',
  flags: [...pageTargetFlags, pageIdFlag],
  dryRun: (ctx) => pageTargetDryRun(ctx, 'GET', `${pagePath(ctx)}/schedule`),
  execute: (ctx) => pageTargetCall(ctx, 'GET', `${pagePath(ctx)}/schedule`),
};

function scheduleBody(ctx: RuntimeContext) {
  if (!ctx.has?.('enabled')) throw new CliValidationError('--enabled true or false must be explicit.');
  const cronExpression = ctx.str('cron').trim();
  if (!cronExpression || cronExpression.length > 100) {
    throw new CliValidationError('--cron must contain 1 to 100 characters; the server validates its schedule.');
  }
  const hasSnapshot = Boolean(ctx.has?.('snapshot') || ctx.str('snapshot').trim());
  const snapshot = ctx.str('snapshot').trim();
  if (hasSnapshot && !/^[a-f0-9]{64}$/.test(snapshot)) {
    throw new CliValidationError('--snapshot must be the 64-character hex digest returned by page schedule-get.');
  }
  return {
    version: pageVersion(ctx),
    ...(hasSnapshot ? { snapshot } : {}),
    enabled: ctx.bool('enabled'),
    cronExpression,
  };
}

export const setWorkspacePageSchedule: Command = {
  service: 'workspace',
  resource: 'page',
  command: 'schedule-set',
  risk: 'high-risk-write',
  description: 'Set or pause the independent page refresh schedule; changes cancel only its running jobs',
  flags: [
    ...pageTargetFlags,
    pageIdFlag,
    {
      ...versionFlag,
      desc: 'Current page version from page schedule-get (or scheduleVersion when --snapshot is omitted)',
    },
    {
      name: 'snapshot',
      type: 'string',
      pattern: '^[a-f0-9]{64}$',
      desc: 'Schedule snapshot digest returned by page schedule-get; reread after a conflict',
    },
    {
      name: 'enabled',
      type: 'boolean',
      required: true,
      desc: 'Explicit true to enable or false to pause the refresh schedule',
    },
    {
      name: 'cron',
      type: 'string',
      required: true,
      maxLength: 100,
      desc: 'Cron expression evaluated in the platform time zone returned by schedule-get',
    },
  ],
  validate: (ctx) => {
    scheduleBody(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'PUT', `${pagePath(ctx)}/schedule`, scheduleBody(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'PUT', `${pagePath(ctx)}/schedule`, scheduleBody(ctx)),
};
