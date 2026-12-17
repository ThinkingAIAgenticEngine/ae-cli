import { CapabilityGatewayError, executeCapabilityWithEnvelope } from '../../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../../core/capability-routing.js';
import { CliValidationError } from '../../../../core/errors.js';
import { withOutputMetadata } from '../../../../framework/output.js';
import type { RuntimeContext } from '../../../../framework/types.js';
import { createEngageTaskCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';
import { clientExperimentEntity, isClientChannel, missingEntity } from './experiment-entity.js';
import {
  validateEmbeddedSemanticDefinitions,
  validateTaskAudienceChannelCompatibility,
  validateTaskTriggerPeriodDefinition,
} from '../../semantic-qp-validation.js';

const FREQUENCY_LIMIT_RULE_TYPES = new Set(['TASK', 'TIME_CYCLE', 'TIME_CYCLE_ROLL', 'CLIENT_START']);

function invalidFrequencyLimits(field: string, message: string): never {
  throw new CliValidationError(message, {
    code: 'TASK_FREQUENCY_LIMITS_INVALID',
    location: { field: `req.controlConfig.frequencyLimits${field}` },
  });
}

function validateFrequencyLimits(value: unknown): void {
  if (value === undefined || value === null) return;
  let config = value;
  if (typeof config === 'string') {
    try {
      config = JSON.parse(config);
    } catch {
      invalidFrequencyLimits('', 'frequencyLimits must be a JSON object or a stringified JSON object.');
    }
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    invalidFrequencyLimits('', 'frequencyLimits must be a JSON object or a stringified JSON object.');
  }
  const { enableFrequencyLimits, ruleList } = config as Record<string, unknown>;
  if (enableFrequencyLimits !== true) return;
  if (!Array.isArray(ruleList) || ruleList.length === 0) {
    invalidFrequencyLimits('.ruleList', 'ruleList must be a non-empty array when frequency limits are enabled.');
  }
  for (const [index, rule] of ruleList.entries()) {
    if (!FREQUENCY_LIMIT_RULE_TYPES.has(rule?.ruleType)) {
      invalidFrequencyLimits(`.ruleList[${index}].ruleType`, 'ruleType must be TASK, TIME_CYCLE, TIME_CYCLE_ROLL, or CLIENT_START.');
    }
    if (rule.ruleType === 'TASK') {
      const { maxTimes } = rule;
      const times = typeof maxTimes === 'string' && /^\d+$/.test(maxTimes.trim()) ? Number(maxTimes) : maxTimes;
      if (typeof times !== 'number' || !Number.isInteger(times) || times < 1 || times > 100) {
        invalidFrequencyLimits(`.ruleList[${index}].maxTimes`, 'TASK frequency limit maxTimes must be an integer from 1 to 100.');
      }
    }
  }
}

function isJsonArrayString(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return Array.isArray(JSON.parse(value));
  } catch {
    return false;
  }
}

function validateEmailContent(ctx: RuntimeContext): void {
  const { channelConfig } = readRequiredJsonObject(ctx, 'req');
  if (channelConfig?.channelType !== 7 && channelConfig?.channelType !== '7') return;
  if (!Array.isArray(channelConfig.groupContentList)) return;

  for (const [groupIndex, group] of channelConfig.groupContentList.entries()) {
    if (!Array.isArray(group?.contentList)) continue;
    for (const [contentIndex, item] of group.contentList.entries()) {
      if (item?.content === undefined || isJsonArrayString(item.content)) continue;
      const field = `req.channelConfig.groupContentList[${groupIndex}].contentList[${contentIndex}].content`;
      throw new CliValidationError(`${field} must be a valid JSON array string.`, {
        code: 'INVALID_EMAIL_CONTENT_JSON',
        hint: 'Use JSON.stringify on the array of email content items before setting content.',
        location: { field },
      });
    }
  }
}

function matchesTaskDetailId(value: unknown, expected: unknown): boolean {
  // Older gateways may omit IDs. Compare returned IDs without coercing arrays or losing precision.
  return value === undefined
    || ((typeof value === 'string' || Number.isSafeInteger(value)) && String(value) === String(expected));
}

function isTaskChannelType(value: unknown): boolean {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

async function prepareTaskInput(ctx: RuntimeContext, input: Record<string, unknown>) {
  const req = input.req as Record<string, any>;
  const exp = req.expConfig;
  if (exp?.enableExp !== true) return input;

  let channelType = req.channelConfig?.channelType;
  if (channelType != null && !isClientChannel(channelType)) return input;
  const taskId = String(req.taskId ?? '').trim();
  let entity = exp.expEntityId;
  if (taskId && (channelType == null || missingEntity(entity))) {
    const { data } = await executeCapabilityWithEnvelope(
      ctx.host(), resolveGatewayDomain('engage-task', 'engage'), 'engage-task.task.get',
      { project_id: input.project_id, task_id: taskId },
    );
    const original = data?.result;
    if (!original || typeof original !== 'object' || Array.isArray(original)) {
      throw new CapabilityGatewayError('Invalid task detail response.', 'TASK_DETAIL_INVALID');
    }
    if (!matchesTaskDetailId(original.task_id, taskId) || !matchesTaskDetailId(original.project_id, input.project_id)) {
      throw new CapabilityGatewayError('Task details do not match the requested task and project.', 'TASK_DETAIL_INVALID');
    }
    const originalChannel = original.channel_type === undefined ? channelType : original.channel_type;
    if (!isTaskChannelType(originalChannel)) {
      throw new CapabilityGatewayError('Cannot determine the original task or its channel type.', 'TASK_DETAIL_INVALID');
    }
    channelType ??= originalChannel;
    if (missingEntity(entity)) entity = original.exp_config?.exp_entity_id;
  }
  if (!isClientChannel(channelType)) return input;
  const expEntityId = clientExperimentEntity(entity, !!taskId);
  return { ...input, req: { ...req, expConfig: { ...exp, expEntityId } } };
}

/** Creates or updates a task draft (draft or paused). */
const saveCommand = createEngageTaskCapabilityCommand({
  resource: 'task', command: 'save', capabilityId: 'engage-task.task.save',
  description: 'Create a task draft, or update an existing draft/paused task.',
  helpText: 'For SMS use channelType 8 and serialize {"text":"Hello"} as each language item content. LMS requires title. '
    + 'Client experiments default expConfig.expEntityId to #client_user_id on create and inherit the saved value on update.',
  flags: [{ name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'req', type: 'json', required: true, sensitive: true,
      desc: 'Task save JSON; triggered tasks require periodTimeSymbol on the primary trigger rule.' }],
  risk: 'write', validate: (ctx) => {
    const req = readRequiredJsonObject(ctx, 'req');
    const taskDesc = req.baseInfo?.taskDesc;
    if (typeof taskDesc === 'string' && taskDesc.length > 60) {
      throw new CliValidationError('taskDesc must be at most 60 characters.', {
        code: 'TASK_DESCRIPTION_TOO_LONG',
        location: { field: 'req.baseInfo.taskDesc' },
      });
    }
    validateFrequencyLimits(req.controlConfig?.frequencyLimits);
    validateEmbeddedSemanticDefinitions(req, '--req');
    validateTaskAudienceChannelCompatibility(req, '--req');
    validateTaskTriggerPeriodDefinition(req, '--req');
  },
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), req: readRequiredJsonObject(ctx, 'req') }),
  prepareInput: prepareTaskInput,
  postProcess: (data) => {
    const result = (data as { result?: unknown } | null)?.result;
    if (typeof result === 'string' && result.trim() !== '') {
      return withOutputMetadata(data, { task_saved: true });
    }
    if (result && typeof result === 'object' && 'valid' in result && result.valid === false) {
      process.stderr.write('[ae-cli] Task save was rejected. See data.result.errors for details.\n');
      return withOutputMetadata(data, { task_saved: false });
    }
    return data;
  },
});

export const taskSave = {
  ...saveCommand,
  validateInput(ctx: RuntimeContext) {
    validateEmailContent(ctx);
    return saveCommand.validateInput!(ctx);
  },
  dryRun(ctx: RuntimeContext) {
    validateEmailContent(ctx);
    return saveCommand.dryRun!(ctx);
  },
};
