import { CliValidationError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';
import {
  explicitString,
  requirePositiveSafeInt,
  requireSpaceCode,
} from './task-output-param-options.js';

export { requirePositiveSafeInt, requireSpaceCode };

export const DEV_RUN_LIST_LIMIT_DEFAULT = 10;
export const DEV_RUN_LIST_LIMIT_MAX = 50;
export const DEV_RUN_TAIL_LINES_DEFAULT = 200;
export const DEV_RUN_TAIL_LINES_MAX = 1000;
export const DEV_RUN_MAX_ROWS_DEFAULT = 50;
export const DEV_RUN_MAX_ROWS_MAX = 200;
export const DEV_RUN_WAIT_TIMEOUT_MIN = 10;
export const DEV_RUN_WAIT_TIMEOUT_DEFAULT = 120;
export const DEV_RUN_WAIT_TIMEOUT_MAX = 600;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const FAILURE_STRATEGIES = new Set(['CONTINUE', 'END']);

export function optionalPositiveSafeInt(ctx: RuntimeContext, name: string): number | undefined {
  const raw = explicitString(ctx, name);
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  const num = Number(trimmed);
  if (!/^[1-9]\d*$/.test(trimmed) || !Number.isSafeInteger(num)) {
    throw new CliValidationError(`--${name} must be a positive safe integer`, {
      location: { field: name },
    });
  }
  return num;
}

export function optionalBoundedInt(
  ctx: RuntimeContext,
  name: string,
  min: number,
  max: number,
): number | undefined {
  if (!ctx.has?.(name) && explicitString(ctx, name) === undefined) {
    return undefined;
  }
  const raw = ctx.str(name).trim();
  if (!raw) {
    return undefined;
  }
  const num = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isInteger(num) || num < min || num > max) {
    throw new CliValidationError(`--${name} must be an integer between ${min} and ${max}`, {
      location: { field: name },
    });
  }
  return num;
}

export function optionalBaseDate(ctx: RuntimeContext): string | undefined {
  const raw = explicitString(ctx, 'baseDate');
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!DATE_PATTERN.test(trimmed)) {
    throw new CliValidationError('--baseDate must use yyyy-MM-dd format', {
      location: { field: 'baseDate' },
    });
  }
  const [year, month, day] = trimmed.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() + 1 !== month
    || parsed.getUTCDate() !== day
  ) {
    throw new CliValidationError('--baseDate must be a valid yyyy-MM-dd calendar date', {
      location: { field: 'baseDate' },
    });
  }
  return trimmed;
}

export function optionalStringParamsMap(ctx: RuntimeContext): Record<string, string> | undefined {
  const raw = ctx.json('params');
  if (raw === undefined) {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CliValidationError('--params must be a JSON object of string key-value pairs', {
      location: { field: 'params' },
    });
  }
  const record = raw as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!key.trim()) {
      throw new CliValidationError('--params keys must be non-empty strings', {
        location: { field: 'params' },
      });
    }
    if (typeof value !== 'string') {
      throw new CliValidationError(`--params.${key} must be a string`, {
        location: { field: 'params' },
      });
    }
    result[key.trim()] = value;
  }
  return result;
}

export function optionalFailureStrategy(ctx: RuntimeContext): string | undefined {
  const raw = explicitString(ctx, 'failureStrategy');
  if (raw === undefined) {
    return undefined;
  }
  const upper = raw.trim().toUpperCase();
  if (!FAILURE_STRATEGIES.has(upper)) {
    throw new CliValidationError('--failureStrategy only supports CONTINUE or END', {
      location: { field: 'failureStrategy' },
    });
  }
  return upper;
}

export function validateBaseDateConflict(baseDate?: string, params?: Record<string, string>): void {
  if (baseDate && params && Object.prototype.hasOwnProperty.call(params, 'bd') && params.bd !== baseDate) {
    throw new CliValidationError(
      'Pass either --baseDate or --params.bd, or provide matching values',
      { location: { field: 'baseDate' } },
    );
  }
}

export interface WaitDevRunOptions {
  timeoutSeconds: number;
  fetchRun: () => Promise<Record<string, unknown>>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export async function waitForDevRun(options: WaitDevRunOptions): Promise<Record<string, unknown>> {
  const sleepFn = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const nowFn = options.now ?? (() => Date.now());
  const deadline = nowFn() + options.timeoutSeconds * 1000;
  let intervalMs = 2000;
  let lastSnapshot: Record<string, unknown> | undefined;

  while (true) {
    const snapshot = await options.fetchRun();
    lastSnapshot = snapshot;
    if (snapshot?.isTerminal === true) {
      return {
        ...snapshot,
        timedOut: false,
      };
    }
    const remainingMs = deadline - nowFn();
    if (remainingMs <= 0) {
      return {
        ...lastSnapshot,
        timedOut: true,
        waitTimeoutSeconds: options.timeoutSeconds,
        nextAction: 'DEV run is still active. Use dataops_flow +get_dev_run with executeId to keep checking, or +stop_dev_run --yes after confirmation to terminate it.',
      };
    }
    await sleepFn(Math.min(intervalMs, remainingMs));
    intervalMs = Math.min(5000, intervalMs + 1000);
  }
}
