import { CliValidationError } from '../../core/errors.js';
import type { Flag, RuntimeContext } from '../../framework/types.js';

export const marketingTestLinkHelp = [
  'Marketing email unsubscribe link choices:',
  '  1. Default test URL (https://www.example.com)',
  '  2. Project-configured unsubscribe URL',
  '  3. Custom test unsubscribe URL',
  'The email client unsubscribe button can still change the test account subscription.',
].join('\n');

export const testSendFlags: Flag[] = [
  { name: 'project-id', type: 'number', required: true, min: 1, alias: 'p', desc: 'Numeric project ID.' },
  { name: 'push-id', type: 'string', required: true, sensitive: true, desc: 'Explicit test recipient. Use one recipient except for AWS SES, which supports up to five email addresses.' },
  { name: 'unsubscribe-test-url', type: 'string', sensitive: true, desc: 'Temporary HTTPS body link for a marketing email test. Pass the default or custom URL, or omit to use the saved unsubscribe settings.' },
  { name: 'push-language-code', type: 'string', desc: 'Exact saved language code. Defaults to default.' },
  { name: 'push-environment', type: 'string', desc: 'Required for APNs and Aurora. Use dev or pro.' },
  { name: 'user-params-list', type: 'json', sensitive: true, desc: 'Webhook only. JSON array of {"key":"...","value":"..."} overrides for existing channel parameters.' },
];

function isTestUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return /^https:\/\/[^/?#@]+(?:[/?]|$)/i.test(value)
      && !url.username && !url.password && !/[\s\\#'<>"]/.test(value)
      && !/[\p{Cc}]|\{[{%]|\$[({\[]/u.test(decodeURIComponent(value));
  } catch {
    return false;
  }
}

export function testSendInput(ctx: RuntimeContext, sourceFields: string[]): Record<string, unknown> {
  const invalid = (field: string, message: string): never => {
    throw new CliValidationError(message, { code: 'TEST_SEND_INPUT_INVALID', location: { field } });
  };
  const projectId = ctx.num('project-id');
  if (!Number.isInteger(projectId) || projectId < 1 || projectId > 2_147_483_647) {
    invalid('project_id', 'Provide a positive integer for --project-id.');
  }
  const input: Record<string, unknown> = { project_id: projectId };
  const testUrl = ctx.str('unsubscribe-test-url');
  if (testUrl || ctx.has?.('unsubscribe-test-url')) {
    if (!isTestUrl(testUrl)) {
      invalid('unsubscribe_test_url', 'Provide a valid HTTPS test URL without credentials, fragments, controls or template expressions.');
    }
    input.unsubscribe_test_url = testUrl;
  }
  for (const flag of [...sourceFields, 'push-id']) {
    const value = ctx.str(flag).trim();
    const field = flag.replaceAll('-', '_');
    if (!value) invalid(field, `--${flag} must not be blank.`);
    input[field] = value;
  }
  for (const flag of ['exp-group-id', 'push-language-code', 'push-environment']) {
    const value = ctx.str(flag).trim();
    if (value && (flag !== 'exp-group-id' || sourceFields.includes('task-id'))) {
      input[flag.replaceAll('-', '_')] = value;
    }
  }
  const environment = input.push_environment;
  if (environment && environment !== 'dev' && environment !== 'pro') {
    invalid('push_environment', '--push-environment must be dev or pro.');
  }
  const params = ctx.json('user-params-list');
  if (params !== undefined) {
    if (!Array.isArray(params) || params.some((item) => !item || typeof item !== 'object'
      || Object.keys(item).length !== 2 || typeof item.key !== 'string' || !item.key.trim()
      || typeof item.value !== 'string' || !item.value.trim())) {
      invalid('user_params_list', '--user-params-list must contain only non-blank key/value objects.');
    }
    input.user_params_list = params;
  }
  return input;
}
