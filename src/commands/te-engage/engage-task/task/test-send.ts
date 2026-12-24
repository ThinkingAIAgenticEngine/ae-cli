import { createEngageTaskCapabilityCommand, smsRecipientHelp } from '../../shared.js';
import { marketingTestLinkHelp, testSendFlags, testSendInput } from '../../test-send-input.js';

export const taskTestSend = createEngageTaskCapabilityCommand({
  resource: 'task',
  command: 'test-send',
  capabilityId: 'engage-task.task.test_send',
  description: 'Send a test message using saved operation task content.',
  helpText: [
    'Use --dry-run to check the saved content and channel without sending. Actual sends target only --push-id.',
    'This test uses the channel saved on the task. You cannot override the sender.',
    smsRecipientHelp,
    marketingTestLinkHelp,
  ].join('\n'),
  flags: [
    ...testSendFlags,
    { name: 'task-id', type: 'string', required: true, desc: 'Saved operation task ID.' },
    { name: 'exp-group-id', type: 'string', desc: 'Required for experiment tasks. Use the ID of a group configured to receive messages.' },
  ],
  risk: 'write',
  buildInput: (ctx) => testSendInput(ctx, ['task-id']),
});
