import { executeCapability } from '../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../core/capability-routing.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { detailCapabilityId } from './detail.js';
import { createAnalysisCapabilityCommand, idFlag, planInput, projectIdFlag } from './shared.js';

const startDateFlag: Flag = {
  name: 'start-date',
  type: 'string',
  required: true,
  desc: 'Pull start date (YYYY-MM-DD).',
};

const endDateFlag: Flag = {
  name: 'end-date',
  type: 'string',
  required: true,
  desc: 'Pull end date (YYYY-MM-DD).',
};

function dateInput(ctx: RuntimeContext, name: string): string {
  const value = ctx.str(name);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new CliValidationError(`--${name} must be a valid YYYY-MM-DD date.`);
  }
  return value;
}

type PlanDetail = {
  config_disabled?: boolean;
  view_config?: {
    regular?: { limited_date_range?: string; max_pull_days?: number | null };
  };
};

const DAY_MS = 86_400_000;

function validatePullDates(detail: PlanDetail | null, start: string, end: string) {
  if (detail?.config_disabled) {
    throw new CliValidationError('This ad integration plan is disabled.');
  }
  const regular = detail?.view_config?.regular;
  const range = regular?.limited_date_range;
  const maxDays = regular?.max_pull_days;
  if (typeof range !== 'string' || !/^\s*\d+\s*,\s*\d+\s*$/.test(range)
      || (maxDays != null && (!Number.isInteger(maxDays) || maxDays < 0))) {
    throw new CliValidationError('This plan has no valid manual pull date limits. Check the plan with ad-integration detail.');
  }
  const [minAge, maxAge] = range.split(',').map(Number);
  // Match the Web picker's local calendar while counting whole days across DST changes.
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const earliest = new Date(today - maxAge * DAY_MS);
  const latest = new Date(today - minAge * DAY_MS);
  if (!(earliest <= latest)) {
    throw new CliValidationError('Invalid limited_date_range in the ad integration plan.');
  }
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (startMs < earliest.getTime() || endMs > latest.getTime()) {
    throw new CliValidationError(
      `Pull dates must be between ${earliest.toISOString().slice(0, 10)} and ${latest.toISOString().slice(0, 10)} (inclusive).`,
    );
  }
  const days = (endMs - startMs) / DAY_MS + 1;
  if (maxDays && days > maxDays) {
    throw new CliValidationError(`Requested ${days} days. This plan allows at most ${maxDays} days per pull (inclusive).`);
  }
}

export const analysisAdIntegrationPull = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'pull',
  capabilityId: 'analysis.ad_integration.pull',
  description: 'Check the date limits of an existing ad integration plan and submit a date-range pull.',
  flags: [projectIdFlag, idFlag, startDateFlag, endDateFlag],
  risk: 'write',
  buildInput: (ctx) => {
    const start = dateInput(ctx, 'start-date');
    const end = dateInput(ctx, 'end-date');
    if (start > end) {
      throw new CliValidationError('--start-date must be on or before --end-date.');
    }
    return { ...planInput(ctx), start_date: start, end_date: end };
  },
  prepareInput: async (ctx, input) => {
    const detail = await executeCapability(ctx.host(), resolveGatewayDomain(ctx.service()), detailCapabilityId, {
      project_id: input.project_id,
      id: input.id,
    });
    validatePullDates(detail, input.start_date as string, input.end_date as string);
    return input;
  },
});
