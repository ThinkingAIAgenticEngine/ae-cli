import { createEngageSettingCapabilityCommand } from '../../shared.js';

/** Reads the pull and trigger result for a client-channel Debug send test. */
export const clientChannelTestStatus = createEngageSettingCapabilityCommand({
  resource: 'client-channel-test',
  command: 'status',
  capabilityId: 'engage-setting.client_channel_test.status',
  description: 'Query the result of a client-triggered channel send test.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'task-id', type: 'string', required: true, desc: 'Debug task ID returned by client-channel-test start.' },
  ],
  risk: 'read',
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), task_id: ctx.str('task-id') }),
});
