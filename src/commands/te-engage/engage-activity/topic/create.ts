import { createEngageActivityCapabilityCommand } from '../../shared.js';
import { validateActivityTopicPayload } from '../payload-validation.js';

/** Creates a topic and its tasks under an activity from a TopicAddDTO payload. */
export const topicCreate = createEngageActivityCapabilityCommand({
  resource: 'topic',
  command: 'create',
  capabilityId: 'engage-activity.topic.create',
  description: 'Create a topic and its tasks under an activity from a TopicAddDTO payload.',
  helpText: 'SMS tasks inherit channelType 8 and channelId from the topic. Serialize an SMS object per language.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    {
      name: 'payload',
      type: 'json',
      required: true,
      desc:
        'TopicAddDTO JSON body. Use triggerType 0/1 and no experiment. Tasks inherit shared settings and may only add inclusion conditions in definitionRequest. Exclusions on the topic affect every task.',
    },
  ],
  risk: 'write',
  validate: (ctx) => validateActivityTopicPayload(ctx.json('payload')),
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    payload: ctx.json('payload'),
  }),
});
