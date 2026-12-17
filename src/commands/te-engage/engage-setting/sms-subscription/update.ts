import { CliValidationError } from '../../../../core/errors.js';
import { createEngageSettingCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';

const fieldByMethod = new Map([['URL', 'page_url'], ['PHONE', 'phone'], ['REPLY', 'reply_keyword']]);

export const smsSubscriptionUpdate = createEngageSettingCapabilityCommand({
  resource: 'sms-subscription',
  command: 'update',
  capabilityId: 'engage_setting.sms_subscription.update',
  description: 'Replace project-wide SMS opt-out rules for formal marketing sends.',
  helpText: 'Read the project without --channel-id first. On conflict read again and review changes before retrying.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'revision', type: 'string', required: true, desc: 'Revision from the project settings read, including initial "0".' },
    { name: 'unsubscribe', type: 'json', required: true, sensitive: true,
      desc: 'JSON object with methods (URL, PHONE, REPLY) and corresponding page_url, phone, reply_keyword strings.' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => {
    const rule = readRequiredJsonObject(ctx, 'unsubscribe');
    const { methods } = rule;
    const fields = [...fieldByMethod.values()];
    if (!ctx.str('revision').trim() || !Array.isArray(methods) || new Set(methods).size !== methods.length
      || Object.keys(rule).some(key => key !== 'methods' && (!fields.includes(key) || typeof rule[key] !== 'string'))
      || methods.some(method => {
        const field = fieldByMethod.get(method);
        return !field || typeof rule[field] !== 'string' || !rule[field].trim();
      })) {
      throw new CliValidationError('Provide a project revision and a complete SMS opt-out rule.', {
        code: 'SETTING_INPUT_INVALID',
        hint: 'Use each method once. URL requires page_url, PHONE requires phone, and REPLY requires reply_keyword.',
      });
    }
  },
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    revision: ctx.str('revision'),
    unsubscribe: readRequiredJsonObject(ctx, 'unsubscribe'),
  }),
});
