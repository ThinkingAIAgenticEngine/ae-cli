import { createEngageTaskCapabilityCommand } from '../../shared.js';
import type { RuntimeContext } from '../../../../framework/types.js';
import { clientExperimentEntity, isClientChannel } from './experiment-entity.js';

function prepareApprovalRequest(request: Record<string, any>) {
  if (!isClientChannel(request.channelType ?? request.channel_type)
    || request.taskId != null || request.task_id != null) return request;
  const key = request.expConfig != null ? 'expConfig' : 'exp_config';
  const exp = request[key];
  if ((exp?.enableExp ?? exp?.enable_exp) !== true) return request;
  const field = 'expEntityId' in exp || (!('exp_entity_id' in exp) && key === 'expConfig')
    ? 'expEntityId' : 'exp_entity_id';
  return { ...request, [key]: { ...exp, [field]: clientExperimentEntity(exp[field]) } };
}

/** Builds the mutually exclusive existing-task or legacy approval input. */
function buildSubmitApprovalInput(ctx: RuntimeContext): Record<string, unknown> {
  const taskId = ctx.str('task-id').trim();
  const request = ctx.json('request');
  if ((taskId === '') === (request === undefined)) {
    throw new Error('Exactly one of --task-id or --request is required');
  }
  if (request !== undefined && (request === null || typeof request !== 'object' || Array.isArray(request))) {
    throw new Error('Flag --request must be a JSON object');
  }
  return {
    project_id: ctx.num('project-id'),
    ...(taskId !== '' && { task_id: taskId }),
    ...(request !== undefined && { request: prepareApprovalRequest(request) }),
  };
}

/** Saves a draft task and submits it for approval. */
export const taskSubmitApproval = createEngageTaskCapabilityCommand({
  resource: 'task',
  command: 'submit-approval',
  capabilityId: 'engage-task.task.submit-approval',
  description: 'Save a draft task and submit it for approval.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    {
      name: 'task-id',
      type: 'string',
      required: false,
      desc: 'Existing draft task ID. Exactly one of --task-id or --request is required.',
    },
    {
      name: 'request',
      type: 'json',
      required: false,
      desc: 'Legacy ApprovalSaveAndSubmitDTO JSON. Exactly one of --task-id or --request is required.',
    },
  ],
  risk: 'write',
  validate: (ctx) => { buildSubmitApprovalInput(ctx); },
  buildInput: buildSubmitApprovalInput,
});
