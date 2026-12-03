import { createEngageSettingCapabilityCommand } from '../../shared.js';

/** Ends a client-channel Debug send test without changing the channel's enabled state. */
export const clientChannelTestEnd = createEngageSettingCapabilityCommand({
  resource: 'client-channel-test',
  command: 'end',
  capabilityId: 'engage-setting.client_channel_test.end',
  description: 'End a client-triggered channel Debug send test.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'task-id', type: 'string', required: true, desc: 'Debug task ID returned by client-channel-test start.' },
  ],
  risk: 'write',
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), task_id: ctx.str('task-id') }),
});
