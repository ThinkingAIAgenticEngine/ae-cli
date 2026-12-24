import { CapabilityGatewayError, executeCapabilityWithEnvelope } from '../../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../../core/capability-routing.js';
import { CliValidationError } from '../../../../core/errors.js';
import { withOutputMetadata } from '../../../../framework/output.js';
import type { RuntimeContext } from '../../../../framework/types.js';
import { createEngageTaskCapabilityCommand, smsContentHelp } from '../../shared.js';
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

function parseContentItems(value: unknown, field: string, client: boolean): Array<{ key?: unknown } | null> {
  if (typeof value === 'string') {
    try {
      const items = JSON.parse(value);
      if (Array.isArray(items)) return items;
    } catch {
      // Parser errors may contain private message content.
    }
  }
  throw new CliValidationError(`${field} must be a valid JSON array string.`, {
    code: client ? 'INVALID_CLIENT_CONTENT_JSON' : 'INVALID_EMAIL_CONTENT_JSON',
    hint: client
      ? 'Set content to JSON.stringify(items). For In-app, keep the complete message as a JSON string in items[0].value.'
      : 'Use JSON.stringify on the array of email content items before setting content.',
    location: { field },
  });
}

function missingTaskContent(field: string): CliValidationError {
  return new CliValidationError(`${field} must not be empty.`, {
    code: 'TASK_CONTENT_REQUIRED',
    hint: 'Provide serialized content for every language, including the control group. To keep existing content on edit, omit groupContentList.',
    location: { field },
  });
}

function validateSubmittedContent(groups: unknown, mode: 'email-preview' | 'client-preview' | 'client-save'): void {
  const client = mode !== 'email-preview';
  const preview = mode !== 'client-save';
  // Edits inherit the whole list only. Supplied groups and languages replace existing content.
  if (groups == null) return;
  if (!Array.isArray(groups) || groups.length === 0) {
    if (preview) throw missingTaskContent('req.channelConfig.groupContentList');
    return;
  }
  // Keep the existing email syntax error first, even across languages and groups.
  let contentError: CliValidationError | undefined;
  for (const [groupIndex, group] of groups.entries()) {
    const listField = `req.channelConfig.groupContentList[${groupIndex}].contentList`;
    if (!Array.isArray(group?.contentList) || group.contentList.length === 0) {
      if (preview) contentError ??= missingTaskContent(listField);
      continue;
    }
    for (const [contentIndex, item] of group.contentList.entries()) {
      const field = `${listField}[${contentIndex}].content`;
      const content = item?.content;
      const emptyClientContent = client && (content === null || (typeof content === 'string' && !content.trim()));
      if (preview && (content === undefined || emptyClientContent)
          && item?.key !== undefined && item.type !== undefined && item.value !== undefined) {
        contentError ??= new CliValidationError(`${field} is missing. The language entry contains a content item.`, {
          code: 'TASK_CONTENT_MISPLACED',
          hint: 'Use JSON.stringify on the array of key/type/value items and set content on the language entry.',
          location: { field },
        });
        continue;
      }
      if (content === undefined) {
        if (preview) contentError ??= missingTaskContent(field);
        continue;
      }
      const items = parseContentItems(content, field, client);
      // Client item values, including inAppMessage templates, are opaque to this check.
      if (client) continue;
      const index = items.findIndex(entry => entry?.key === 'config');
      if (index >= 0) {
        const key = `${field}[${index}].key`;
        contentError ??= new CliValidationError(`${key} cannot be a standalone email config item.`, {
          code: 'EMAIL_CONFIG_ITEM_INVALID',
          hint: 'Use subject and body items. Build HTML editor settings in body.config and keep the message in body.value.',
          location: { field: key },
        });
      }
    }
  }
  if (contentError) throw contentError;
}

// Direct saves check only the outer format of supplied client content.
function validateTaskPreflight(ctx: RuntimeContext): void {
  const { taskId, channelConfig, targetConfig, triggerConfig } = readRequiredJsonObject(ctx, 'req');
  const email = channelConfig?.channelType === 7 || channelConfig?.channelType === '7';
  const client = isClientChannel(channelConfig?.channelType);
  if (email || client) validateSubmittedContent(channelConfig.groupContentList, client ? 'client-preview' : 'email-preview');
  // The Gateway rejects explicit non-null QP even on edits with an inherited channel.
  if (targetConfig?.qp != null) {
    throw new CliValidationError('targetConfig.qp is an internal field and cannot be submitted.', {
      code: 'TASK_LEGACY_QP_FORBIDDEN',
      hint: 'Omit qp. Use clusterKey for a supported existing cluster or definitionRequest for a custom audience. Preserve the intended audience.',
      location: { field: 'req.targetConfig.qp' },
    });
  }
  // Edits can inherit the audience and trigger from the saved task.
  if (String(taskId ?? '').trim()) return;
  const audience = targetConfig?.targetClusterType;
  if (email && (audience === 1 || audience === '1') && typeof targetConfig.clusterKey === 'string'
      && targetConfig.clusterKey.trim() && targetConfig.definitionRequest == null) {
    throw new CliValidationError('A clusterKey alone cannot define a custom email audience.', {
      code: 'TASK_AUDIENCE_MISMATCH',
      hint: 'Use targetClusterType=2 with clusterKey for an existing cluster, or supply definitionRequest for a custom audience.',
      location: { field: 'req.targetConfig' },
    });
  }
  const trigger = triggerConfig?.triggerType;
  if (client && (trigger === 2 || trigger === '2')) {
    throw new CliValidationError('Client tasks do not support manual triggers.', {
      code: 'TASK_TRIGGER_UNSUPPORTED',
      hint: 'Confirm the intended trigger before choosing triggerType=3 (complete A) or 5 (complete A without B).',
      location: { field: 'req.triggerConfig.triggerType' },
    });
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
  helpText: smsContentHelp + '\n'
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
  helpText: [
    'Use --validate or --dry-run to check the request without saving. Project settings and task state can still block a save.',
    'For email, use targetClusterType=2 with clusterKey for an existing cluster. Put HTML editor settings in body.config.',
    'Email and client control groups require content even when delivery is skipped. Serialize each language content as a JSON array string.',
    'On edit, omit groupContentList to keep all content or supply the complete replacement.',
    'After saving, check meta.task_saved and data.result.errors before reporting success.',
    saveCommand.helpText,
  ].join('\n'),
  validateInput(ctx: RuntimeContext) {
    validateTaskPreflight(ctx);
    return saveCommand.validateInput!(ctx);
  },
  dryRun(ctx: RuntimeContext) {
    validateTaskPreflight(ctx);
    return saveCommand.dryRun!(ctx);
  },
  async execute(ctx: RuntimeContext) {
    const { channelConfig } = readRequiredJsonObject(ctx, 'req');
    if (isClientChannel(channelConfig?.channelType)) validateSubmittedContent(channelConfig.groupContentList, 'client-save');
    return saveCommand.execute(ctx);
  },
};
