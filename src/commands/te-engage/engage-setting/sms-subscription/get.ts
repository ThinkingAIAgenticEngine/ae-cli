import { createEngageSettingCapabilityCommand } from '../../shared.js';

export const smsSubscriptionGet = createEngageSettingCapabilityCommand({
  resource: 'sms-subscription',
  command: 'get',
  capabilityId: 'engage_setting.sms_subscription.get',
  description: 'Read SMS opt-out rules for a project or the effective rules of a channel.',
  helpText: 'Only the project response contains the revision required for update. Channel results are read-only.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'channel-id', type: 'string', required: false, desc: 'SMS channel ID for effective rules.' },
  ],
  risk: 'read',
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    channel_id: ctx.str('channel-id') || undefined,
  }),
});
