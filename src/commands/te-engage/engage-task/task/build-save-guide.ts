import { createEngageTaskCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';
import { DEFAULT_CLIENT_ENTITY, isClientChannel, missingEntity, validEntity } from './experiment-entity.js';

function addEntityCheck(items: string[], check: string) {
  if (!items.some(item => /expEntityId|exp_entity_id/.test(item))) items.push(check);
}

function completeClientExperimentGuide(data: unknown, input: Record<string, unknown>) {
  const result = (data as { result?: Record<string, any> } | null)?.result;
  const handoff = result?.handoff;
  const template = handoff?.req_template;
  const req = input.req as Record<string, any>;
  const draft = req.draft;
  const channel = result?.scenario?.channel_type ?? req.context?.channelType
    ?? draft?.channelConfig?.channelType ?? template?.channel_config?.channel_type;
  const enabled = result?.scenario?.enable_exp ?? req.context?.enableExp
    ?? draft?.expConfig?.enableExp ?? template?.exp_config?.enable_exp;
  if (!result || !template || !isClientChannel(channel) || enabled !== true) return data;

  const updating = result.scenario?.mode === 'update_draft' || !!String(draft?.taskId ?? '').trim();
  const exp = template.exp_config ??= { enable_exp: true };
  const requested = draft?.expConfig?.expEntityId;
  const entity = missingEntity(requested) ? exp.exp_entity_id : requested;
  if (validEntity(entity)) {
    exp.exp_entity_id = entity;
  } else if (!updating && missingEntity(requested)) {
    exp.exp_entity_id = DEFAULT_CLIENT_ENTITY;
  } else {
    exp.exp_entity_id = '<expEntityId>';
    handoff.ready_to_submit = false;
    addEntityCheck(handoff.blocking_placeholders ??= [], 'expConfig.expEntityId');
  }

  result.required_input ??= {};
  addEntityCheck(result.required_input.exp_config ??= [], 'expEntityId');
  const rules = result.field_rules ??= {};
  rules.blocks ??= {};
  const block = rules.blocks.exp_config ??= {};
  if (!rules.exp_entity_id) {
    block.exp_entity_id ??= {
      default_on_create: DEFAULT_CLIENT_ENTITY,
      account: 'Use #account_id only for account assignment. The client must supply a valid account ID.',
      custom: 'Use a verified request parameter only when enabled for this project. Use 1-80 characters, starting with a letter or #, then letters, digits or underscores. Never use DIY or placeholders.',
      update: 'Read the original exp_config.exp_entity_id with task get and preserve it unless explicitly changed.',
    };
  }
  addEntityCheck(handoff.self_check_list ??= [], updating
    ? 'Run task get and confirm expConfig.expEntityId matches the original assignment unless explicitly changed.'
    : 'Confirm expConfig.expEntityId is a valid client assignment entity and verify it with task get after saving.');
  return data;
}

/** Builds a task save guide. */
export const taskBuildSaveGuide = createEngageTaskCapabilityCommand({
  resource: 'task', command: 'build-save-guide', capabilityId: 'engage-task.task.build-save-guide',
  description: 'Build a scenario-specific task save guide.',
  helpText: 'For SMS use channelType 8 and serialize {"text":"Hello"} as each language item content. LMS requires title.',
  flags: [{ name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'req', type: 'json', required: true, desc: 'Guide request JSON object; use {} for a generic guide.' }],
  risk: 'read', validate: (ctx) => { readRequiredJsonObject(ctx, 'req'); },
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), req: readRequiredJsonObject(ctx, 'req') }),
  postProcess: completeClientExperimentGuide,
});
