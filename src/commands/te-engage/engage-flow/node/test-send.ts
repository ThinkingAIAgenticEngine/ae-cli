import { createEngageFlowCapabilityCommand, smsRecipientHelp } from '../../shared.js';
import { marketingTestLinkHelp, testSendFlags, testSendInput } from '../../test-send-input.js';

export const nodeTestSend = createEngageFlowCapabilityCommand({
  resource: 'node',
  command: 'test-send',
  capabilityId: 'engage-flow.node.test_send',
  description: 'Send a test message using one saved flow node without running the flow.',
  helpText: [
    'Use --dry-run to check the saved node and channel without sending. Actual sends target only --push-id.',
    'This test uses the channel saved on the node. You cannot override the sender.',
    smsRecipientHelp,
    marketingTestLinkHelp,
  ].join('\n'),
  flags: [
    ...testSendFlags,
    { name: 'flow-uuid', type: 'string', required: true, desc: 'Saved flow version UUID.' },
    { name: 'node-uuid', type: 'string', required: true, desc: 'Push node UUID in that flow version. Use node_list[].id from flow get.' },
  ],
  risk: 'write',
  buildInput: (ctx) => testSendInput(ctx, ['flow-uuid', 'node-uuid']),
});
