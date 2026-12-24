import { createEngageSettingCapabilityCommand, smsRecipientHelp } from '../../shared.js';
import { marketingTestLinkHelp } from '../../test-send-input.js';
import { printError } from '../../../../framework/output.js';

function validateContentListShape(contentList: unknown): void {
  if (!Array.isArray(contentList)) {
    printError(
      'validation',
      '--content-list must be a JSON array of channel template key/value entries.',
      'Example: --content-list \'[{"key":"title","value":"hello"}]\'. For OBJ_ARRAY params, value must be a JSON-array string, e.g. \'[{"key":"obj","value":"[]"}]\'.',
    );
    process.exit(1);
  }

  for (const [index, item] of contentList.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      printError(
        'validation',
        `--content-list[${index}] must be an object with key and value.`,
        'Example: --content-list \'[{"key":"title","value":"hello"}]\'.',
      );
      process.exit(1);
    }

    const record = item as Record<string, unknown>;
    if ('pushLanguageCode' in record || 'content' in record) {
      printError(
        'validation',
        '--content-list for channel test-send expects direct key/value entries, not the task/flow language wrapper.',
        'Use [{"key":"<channel_param_key>","value":"<value>"}]. For this OBJ_ARRAY-style channel, use [{"key":"obj","value":"[]"}] instead of [{"pushLanguageCode":"default","content":"[]"}].',
      );
      process.exit(1);
    }

    if (typeof record.key !== 'string' || record.key.length === 0 || !('value' in record)) {
      printError(
        'validation',
        `--content-list[${index}] must include a non-empty string key and a value field.`,
        'Match a channel template key from engage-setting channel get. Parse data.item.config as JSON to read paramsList.',
      );
      process.exit(1);
    }
  }
}

/** Sends a test push to a recipient or queues a traditional In-app test for a Debug device. */
export const channelTestSend = createEngageSettingCapabilityCommand({
  resource: 'channel',
  command: 'test-send',
  capabilityId: 'engage-setting.channel.test-send',
  description: 'Send a channel test to a recipient, or queue a traditional In-app test for a registered Debug device.',
  helpText: [
    smsRecipientHelp,
    'For SMS use one recipient and direct TEXT fields, e.g. [{"key":"text","value":"Hello"}].',
    'Add imageUrl for MMS. Trials skip project opt-outs and retain provider blocking.',
    'Use --mock-push for an SMS preview without sending (sms_preview, push_succeeded=false).',
    'For AWS SES channel connection tests, use a subject (STRING) and a plain-text body (TEXT) for marketing or transactional email.',
    marketingTestLinkHelp,
    'For a default or custom link, replace only the unsubscribe href in a copy of --content-list.',
    'See the ae-engage channel-test-send reference for preparing the test content.',
    'AWS SES channels may reject --mock-push. For AWS SES, use --validate to check input without sending. Actual test sends also check channel configuration and rendering.',
  ].join('\n'),
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'channel-id', type: 'string', required: true, desc: 'Channel ID to test.' },
    { name: 'push-id', type: 'string', required: false, sensitive: true, desc: 'Recipient send ID for a standard channel test, such as an AWS SES test email address.' },
    { name: 'device-id', type: 'string', required: false, sensitive: true, desc: 'Registered Debug device ID for a traditional In-app test. Provide either this flag or --push-id.' },
    {
      name: 'content-list',
      type: 'json',
      required: true,
      sensitive: true,
      desc: 'Direct channel template key/value entries as a JSON array, e.g. [{"key":"title","value":"hello"}]. '
        + 'For AWS SES email channel tests, use subject (STRING) and body (TEXT). '
        + 'Pass entries without the task/flow pushLanguageCode/content wrapper.',
    },
    {
      name: 'user-params-list',
      type: 'json',
      required: false,
      sensitive: true,
      desc: 'Optional JSON array of custom user params for the test push.',
    },
    { name: 'push-environment', type: 'string', required: false, desc: 'Push environment: dev or pro.' },
    { name: 'mock-push', type: 'boolean', required: false, desc: 'Simulate a supported send or validate an In-app message without creating a Debug task. For AWS SES, use --validate to check input.' },
    { name: 'channel-template-id', type: 'string', required: false, desc: 'WeChat channel template ID.' },
  ],
  risk: 'write',
  validate: (ctx) => {
    const pushId = ctx.str('push-id').trim();
    const deviceId = ctx.str('device-id').trim();
    if (Boolean(pushId) === Boolean(deviceId)) {
      printError('validation', 'Provide exactly one of --push-id and --device-id.', 'Use --device-id for traditional In-app channels.');
      process.exit(1);
    }
    validateContentListShape(ctx.json('content-list'));
  },
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    channel_id: ctx.str('channel-id'),
    push_id: ctx.str('push-id') || undefined,
    device_id: ctx.str('device-id') || undefined,
    content_list: ctx.json('content-list'),
    user_params_list: ctx.json('user-params-list') || undefined,
    push_environment: ctx.str('push-environment') || undefined,
    mock_push: ctx.bool('mock-push'),
    channel_template_id: ctx.str('channel-template-id') || undefined,
  }),
});
