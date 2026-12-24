import { executeCapabilityWithEnvelope } from '../../../core/capability-api.js';
import { prepareMetricEdit } from '../shared.js';
import { CliValidationError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';
import { createExperimentCapabilityCommand, readPositiveInteger, readRequiredObject } from '../capability-shared.js';

const layerTypes = new Set(['remote', 'local']);
const MAX_SAMPLE_SIZE = 2_147_483_647;

/** Validates traffic-layer mode fields before saving an experiment draft. */
export function validateExperimentSaveRequest(req: Record<string, unknown>): void {
  const layerType = req.layerType;
  if (layerType !== undefined
      && (typeof layerType !== 'string' || !layerTypes.has(layerType))) {
    throw new Error('Flag --req.layerType must be one of: remote, local');
  }
  if (layerType !== undefined && req.isExpSharing !== 0) {
    throw new Error('Flag --req.layerType requires --req.isExpSharing=0');
  }
  if (layerType === 'local' && req.bucketId === '#user_id') {
    throw new Error('Flag --req.bucketId #user_id is not supported when --req.layerType=local');
  }
}

/** Reads an optional timestamp without inferring the caller's timezone. */
function readTimestamp(ctx: RuntimeContext, name: string): string | undefined {
  const value = ctx.str(name);
  if (!(ctx.has?.(name) ?? value !== '')) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      || !Number.isFinite(Date.parse(value))) {
    throw new CliValidationError(`Flag --${name} must be an ISO-8601 timestamp with a timezone offset`);
  }
  return value;
}

function hasSampleSize(ctx: RuntimeContext): boolean {
  return ctx.has?.('sample-size') ?? ctx.str('sample-size') !== '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Keep legacy deadlines on the existing payload shape and merge new end conditions together. */
function applyEndFlags(req: Record<string, unknown>, fixedEndTime?: string, sampleSize?: number): void {
  const flag = sampleSize === undefined ? '--fixed-end-time' : '--sample-size';
  const cycle = req.expCycle ?? {};
  if (typeof cycle !== 'object' || Array.isArray(cycle)) {
    throw new CliValidationError(`Field req.expCycle must be a JSON object when ${flag} is provided`);
  }
  const { cycleType, dayNum, fixedEndTime: legacyDeadline, sampleNum: _sampleNum, endConditions, ...otherFields } =
    cycle as Record<string, unknown>;
  if (endConditions == null && sampleSize === undefined) {
    req.expCycle = { ...cycle, cycleType: 'time', fixedEndTime };
    return;
  }
  if (endConditions != null && (typeof endConditions !== 'object' || Array.isArray(endConditions))) {
    throw new CliValidationError(`Field req.expCycle.endConditions must be a JSON object when ${flag} is provided`);
  }

  const conditions = { ...(endConditions as Record<string, unknown> | undefined) };
  if (fixedEndTime !== undefined) {
    conditions.time = { type: 'time', fixedEndTime };
  } else if (endConditions == null && cycleType === 'day') {
    conditions.time = { type: 'day', dayNum };
  } else if (endConditions == null && cycleType === 'time') {
    conditions.time = { type: 'time', fixedEndTime: legacyDeadline };
  }
  if (sampleSize !== undefined) conditions.sample = { target: sampleSize };
  req.expCycle = { ...otherFields, endConditions: conditions };
}

/** Merges optional Feature timing and sample-size flags into the native save request. */
function buildInput(ctx: RuntimeContext): Record<string, unknown> {
  const req = { ...readRequiredObject(ctx, 'req') };
  validateExperimentSaveRequest(req);
  const startTime = readTimestamp(ctx, 'start-time');
  const fixedEndTime = readTimestamp(ctx, 'fixed-end-time');
  const sampleSize = hasSampleSize(ctx) ? readPositiveInteger(ctx, 'sample-size') : undefined;
  if (sampleSize !== undefined) {
    if (sampleSize > MAX_SAMPLE_SIZE) {
      throw new CliValidationError(`Flag --sample-size must be at most ${MAX_SAMPLE_SIZE}`);
    }
    if (req.expType && req.expType !== 'feature') {
      throw new CliValidationError('Flag --sample-size only supports Feature experiments');
    }
  }
  if (startTime !== undefined || fixedEndTime !== undefined) {
    if (req.expType && req.expType !== 'feature') {
      throw new CliValidationError('Flags --start-time and --fixed-end-time only support Feature experiments');
    }
    if (startTime !== undefined) req.startTime = startTime;
  }
  if (fixedEndTime !== undefined || sampleSize !== undefined) applyEndFlags(req, fixedEndTime, sampleSize);
  return { project_id: ctx.num('project-id'), req };
}

/** Reads either saved time representation and converts it to the write DTO. */
function savedTimeCondition(cycle: unknown): Record<string, unknown> | undefined {
  if (cycle == null) return undefined;
  const unreadable = () => new CliValidationError('Unable to read the saved experiment end conditions', {
    code: 'EXPERIMENT_END_CONDITIONS_UNAVAILABLE',
    hint: 'Use experiment experiment get to inspect the experiment and pass its intended time condition in req.expCycle.',
  });
  if (!isRecord(cycle)) throw unreadable();
  const conditions = cycle.end_conditions;
  if (conditions != null && !isRecord(conditions)) throw unreadable();
  if (conditions ? conditions.time == null && isRecord(conditions.sample) : cycle.cycle_type === 'sample') {
    return undefined;
  }
  const time = conditions?.time ?? {
    type: cycle.cycle_type, day_num: cycle.day_num, fixed_end_time: cycle.fixed_end_time,
  };
  if (isRecord(time) && time.type === 'day' && typeof time.day_num === 'number'
      && Number.isInteger(time.day_num) && time.day_num >= 1 && time.day_num <= 365) {
    return { type: 'day', dayNum: time.day_num };
  }
  if (isRecord(time) && time.type === 'time') {
    const deadline = time.fixed_end_time;
    if (typeof deadline === 'string' && deadline.trim()) return { type: 'time', fixedEndTime: deadline };
    if (typeof deadline === 'number' && Number.isFinite(new Date(deadline).getTime())) {
      return { type: 'time', fixedEndTime: new Date(deadline).toISOString() };
    }
  }
  throw unreadable();
}

/** Preserve a saved time condition when the flag is the only edit to the end settings. */
function shouldPreserveTime(ctx: RuntimeContext): boolean {
  if (!hasSampleSize(ctx)) return false;
  const requested = readRequiredObject(ctx, 'req');
  if (typeof requested.expId !== 'string' || !requested.expId.trim() || ctx.str('fixed-end-time')) return false;
  const requestedCycle = requested.expCycle;
  if (isRecord(requestedCycle)) {
    const conditions = requestedCycle.endConditions;
    if (requestedCycle.cycleType != null || (isRecord(conditions) && ('time' in conditions || 'sample' in conditions))) {
      return false;
    }
  }
  return true;
}

/** Use one saved configuration for the end condition and metric confirmation. */
async function prepareSaveInput(ctx: RuntimeContext, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!shouldPreserveTime(ctx)) return prepareMetricEdit(ctx, input);
  const req = input.req as Record<string, unknown>;
  const { data } = await executeCapabilityWithEnvelope(ctx.host(), 'engage', 'experiment.experiment.get', {
    project_id: input.project_id, exp_id: req.expId,
  });
  const item = isRecord(data) ? data.item : undefined;
  if (!isRecord(item) || item.exp_id !== req.expId || typeof item.exp_type !== 'string') {
    throw new CliValidationError('Unable to read the existing experiment before updating its sample target', {
      code: 'EXPERIMENT_DETAIL_UNAVAILABLE',
      hint: 'Verify the experiment ID and project with experiment experiment get, then retry.',
    });
  }
  if (item.exp_type !== 'feature') {
    throw new CliValidationError('Flag --sample-size only supports Feature experiments');
  }
  const time = savedTimeCondition(item.exp_cycle);
  if (time !== undefined) {
    const cycle = req.expCycle as { endConditions: Record<string, unknown> };
    input = { ...input, req: { ...req, expCycle: { ...cycle, endConditions: { ...cycle.endConditions, time } } } };
  }
  return prepareMetricEdit(ctx, input, { savedDetail: item });
}

/** Creates or updates an experiment, including Feature end conditions. */
export const experimentSave = createExperimentCapabilityCommand({
  resource: 'experiment', command: 'save', capabilityId: 'experiment.experiment.save',
  description: 'Create or update an experiment, including Feature timing and sample-size end conditions.',
  helpText: 'Timing and sample-size flags override matching fields in --req. Saving a draft does not submit or start it.\n'
    + 'For a new draft, --sample-size alone sets a sample-only end condition. Supply a time condition to end when either is reached.\n'
    + 'On updates, --sample-size preserves the saved time condition when --req omits expCycle and --fixed-end-time is absent.\n'
    + 'Sample-size end conditions require Hermes support for req.expCycle.endConditions.\n'
    + 'After readiness checks, use experiment experiment manage --target-status pending to submit once.\n'
    + 'That submission path works on older and approval-enabled servers.\n'
    + 'On updated servers, delivery changes enter approval only for Feature experiments with configured approvers.\n'
    + 'External experiments and Feature experiments with an empty roster save directly; existing pending reviews still block edits.\n'
    + 'Verify runtime status with experiment get; use approval commands only when supported.\n'
    + 'For request-parameter conditions, use targeting.envConfig and look up custom names with experiment client-param list.\n'
    + 'Use timestamps with minutes 00 or 30 to align with scheduling checks.\n'
    + 'For a Feature with enum_options, use a configured actual value in each group. '
    + 'Encode groups[].expGroupValue as a string containing a JSON array in featureKeyList order.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    {
      name: 'req',
      type: 'json',
      required: true,
      desc: 'Native camelCase request; custom audiences use targeting.definitionRequest, never targetConfig; optional domainId selects an exclusive draft domain; exclusive local routing uses isExpSharing=0, layerType=local, and a bucketId other than #user_id.',
    },
    { name: 'start-time', type: 'string', desc: 'Optional Feature start timestamp with timezone offset; overrides req.startTime. The server clears seconds and milliseconds.' },
    { name: 'fixed-end-time', type: 'string', desc: 'Optional Feature deadline with timezone offset; sets or overrides the fixed time end condition.' },
    { name: 'sample-size', type: 'string', desc: 'Optional positive Feature sample target (1..2147483647). Combine with a supplied time condition to end when either is reached.' },
  ],
  risk: 'write',
  validate: (ctx) => { buildInput(ctx); },
  buildInput,
  prepareInput: prepareSaveInput,
});
