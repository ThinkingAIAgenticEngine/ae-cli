import { CapabilityGatewayError, executeCapabilityWithEnvelope } from '../../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../../core/capability-routing.js';
import { CliValidationError } from '../../../../core/errors.js';
import type { RuntimeContext } from '../../../../framework/types.js';
import { createEngageSettingCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';

const EMAIL_AUTHORIZATION_LIST = 'engage-setting.email_authorization.list';
const INFOBIP_AUTHORIZATION_LIST = 'engage_setting.infobip_authorization.list';

async function prepareChannelInput(ctx: RuntimeContext, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const req = input.req as Record<string, unknown>;
  const sms = req.channelType === 8 || req.channelType === '8';
  if (!sms && req.channelSubBizType !== 'infobip_sms') return prepareEmailInput(ctx, input);

  const invalid = (field: string, message = 'Invalid Infobip SMS channel configuration.') => new CliValidationError(message, {
    code: 'SETTING_INPUT_INVALID', location: { field },
    hint: 'Use channelType 8, channelSubBizType infobip_sms and a JSON string containing sender, senderType and messageType.',
  });
  if (!sms || req.channelSubBizType !== 'infobip_sms') throw invalid('req.channelSubBizType');
  if (typeof req.channelName !== 'string' || !req.channelName.trim() || req.channelName.length > 80) {
    throw invalid('req.channelName', 'req.channelName must be a non-blank string of at most 80 characters.');
  }
  if (typeof req.pushIdType !== 'string' || !req.pushIdType.trim()) {
    throw invalid('req.pushIdType', 'req.pushIdType must name a phone property.');
  }
  if (req.enableTouchEvent !== 0 && req.enableTouchEvent !== 1) {
    throw invalid('req.enableTouchEvent', 'req.enableTouchEvent must be 0 or 1.');
  }
  if (typeof req.config !== 'string') throw invalid('req.config');
  let parsed: unknown;
  try {
    parsed = JSON.parse(req.config);
  } catch {
    throw invalid('req.config');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid('req.config');
  const config = parsed as Record<string, unknown>;
  const { appAuthId, sender, senderType, messageType, purpose } = config;
  if (typeof sender !== 'string' || !sender.trim()) throw invalid('req.config.sender');
  if (senderType !== 'ALPHANUMERIC' && senderType !== 'NUMBER' && senderType !== 'TWO_WAY_NUMBER') {
    throw invalid('req.config.senderType');
  }
  if (senderType !== 'ALPHANUMERIC' && !/^\+?\d+$/.test(sender)) throw invalid('req.config.sender');
  if (messageType !== 'SMS' && messageType !== 'LMS') throw invalid('req.config.messageType');
  if (purpose != null && purpose !== 'MARKETING' && purpose !== 'TRANSACTIONAL') throw invalid('req.config.purpose');
  for (const flag of ['shortenUrl', 'clickTrackingEnabled']) {
    if (config[flag] != null && typeof config[flag] !== 'boolean') throw invalid('req.config.' + flag);
  }
  for (const field of ['apiKey', 'credentialConfig', 'accountRef', 'smsBinding']) {
    if (field in config) throw invalid('req.config.' + field);
  }
  if (appAuthId != null && typeof appAuthId !== 'string') throw invalid('req.config.appAuthId');
  if (appAuthId?.trim()) return input;

  const host = ctx.host();
  const projectId = ctx.num('project-id');
  const result = await executeCapabilityWithEnvelope(
    host, resolveGatewayDomain('engage-setting', 'engage'), INFOBIP_AUTHORIZATION_LIST, { project_id: projectId },
  ).catch((error: unknown) => {
    if (error instanceof CapabilityGatewayError
      && (error.code === 'CAPABILITY_NOT_FOUND' || (error.httpStatus === 404 && !error.code))) {
      throw new CliValidationError('This host does not expose Infobip authorization discovery.', {
        code: 'INFOBIP_AUTHORIZATION_LOOKUP_UNAVAILABLE',
        hint: 'Set req.config.appAuthId to a verified Infobip authorization ID from this project.',
      });
    }
    throw error;
  });
  const items = result.data?.items;
  if (!Array.isArray(items) || !items.every(item => typeof item?.app_auth_id === 'string'
    && item.app_auth_id.trim() && typeof item.app_auth_name === 'string' && item.app_auth_name.trim()
    && item.provider_code === 'INFOBIP' && item.app_auth_status === 1)) {
    throw new CliValidationError('Invalid Infobip authorization list.', { code: 'INVALID_INFOBIP_AUTHORIZATION_LIST' });
  }
  if (!items.length) {
    throw new CliValidationError('No usable Infobip authorization is available.', {
      code: 'INFOBIP_AUTHORIZATION_REQUIRED',
      hint: authorizationPageHint(host, projectId, 'sms'),
    });
  }
  if (items.length > 1) {
    throw new CliValidationError('Multiple Infobip authorizations are available.', {
      code: 'INFOBIP_AUTHORIZATION_AMBIGUOUS',
      hint: 'Run ae-cli engage-setting infobip-authorization list --project-id ' + projectId
        + ' and set req.config.appAuthId to the selected app_auth_id.',
    });
  }
  return { ...input, req: { ...req, config: JSON.stringify({ ...config, appAuthId: items[0].app_auth_id }) } };
}

async function prepareEmailInput(ctx: RuntimeContext, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const req = input.req as Record<string, unknown>;
  const isEmailType = req.channelType === 7 || req.channelType === '7';
  if (!isEmailType || req.channelSubBizType !== 'aws_ses_email' || typeof req.config !== 'string') return input;

  let parsedConfig: unknown;
  try {
    parsedConfig = JSON.parse(req.config);
  } catch {
    return input;
  }
  if (!parsedConfig || typeof parsedConfig !== 'object' || Array.isArray(parsedConfig)) return input;

  const config = parsedConfig as Record<string, unknown>;
  const missing = ['schemaVersion', 'providerCode', 'fromAddress', 'emailType']
    .filter(field => config[field] == null)
    .map(field => `req.config.${field}`);
  if (missing.length) {
    throw new CliValidationError(`Required AWS SES configuration fields are missing (${missing.join(', ')}).`, {
      code: 'SETTING_INPUT_INVALID',
      hint: 'Encode req.config as a JSON string with schemaVersion 1, providerCode AWS_SES, the verified fromAddress, and emailType MARKETING or TRANSACTIONAL.',
    });
  }

  const { appAuthId, emailType } = config;
  if (emailType !== 'MARKETING' && emailType !== 'TRANSACTIONAL') {
    throw new CliValidationError('req.config.emailType must be MARKETING or TRANSACTIONAL.', {
      code: 'SETTING_INPUT_INVALID',
      location: { field: 'req.config.emailType' },
    });
  }
  if (appAuthId != null && typeof appAuthId !== 'string') {
    throw new CliValidationError('req.config.appAuthId must be a string.', {
      code: 'SETTING_INPUT_INVALID',
      location: { field: 'req.config.appAuthId' },
    });
  }
  if (appAuthId?.trim()) {
    return input;
  }

  const host = ctx.host();
  const projectId = ctx.num('project-id');
  const result = await executeCapabilityWithEnvelope(
    host, resolveGatewayDomain('engage-setting', 'engage'), EMAIL_AUTHORIZATION_LIST, { project_id: projectId },
  ).catch((error: unknown) => {
    if (error instanceof CapabilityGatewayError
      && (error.code === 'CAPABILITY_NOT_FOUND' || (error.httpStatus === 404 && !error.code))) {
      throw new CliValidationError('This host does not expose AWS SES authorization discovery.', {
        code: 'EMAIL_AUTHORIZATION_LOOKUP_UNAVAILABLE',
        hint: 'Reuse a verified authorization from an existing email channel in this project, '
          + 'and set its ID at req.config.appAuthId, or use a Hermes deployment that exposes AWS SES authorization discovery.',
      });
    }
    throw error;
  });
  const items = result.data?.items;
  if (!Array.isArray(items) || !items.every(item => item && typeof item.app_auth_id === 'string'
    && item.app_auth_id.trim() && typeof item.app_auth_name === 'string' && item.app_auth_name.trim())) {
    throw new CliValidationError('The AWS SES authorization lookup returned an invalid list.', {
      code: 'INVALID_EMAIL_AUTHORIZATION_LIST',
    });
  }
  if (items.length === 0) {
    throw new CliValidationError('No usable AWS SES authorization is available for this project.', {
      code: 'EMAIL_AUTHORIZATION_REQUIRED',
      hint: authorizationPageHint(host, projectId, 'email'),
    });
  }
  if (items.length > 1) {
    const candidates = items.map(item => ({
      app_auth_name: item.app_auth_name,
      provider_code: typeof item.provider_code === 'string' ? item.provider_code : undefined,
      region: typeof item.region === 'string' ? item.region : undefined,
      remark: typeof item.remark === 'string' ? item.remark : undefined,
    }));
    throw new CliValidationError('Multiple AWS SES authorizations are available for this project.', {
      code: 'EMAIL_AUTHORIZATION_AMBIGUOUS',
      hint: `Choose an authorization by name. Available authorizations: ${JSON.stringify(candidates)}. `
        + `Resolve the selected ID with ae-cli capability run ${EMAIL_AUTHORIZATION_LIST} `
        + `--input '{"project_id":${projectId}}' on the same AE host. `
        + 'Set req.config.appAuthId inside the JSON string stored in req.config.',
    });
  }
  return {
    ...input,
    req: { ...req, config: JSON.stringify({ ...config, appAuthId: items[0].app_auth_id }) },
  };
}

function authorizationPageHint(host: string, projectId: number, channel: 'email' | 'sms'): string {
  let hint = channel === 'sms'
    ? 'Connect Infobip in the AE web app under Channel Settings > SMS > Application Authorization. '
      + 'Enter the Infobip API key only in that form. After authorization is connected, retry.'
    : 'For security, complete AWS SES authorization yourself in the AE web app under '
      + 'Channel Settings > Email > Application Authorization. Enter AWS credentials only in that form. '
      + 'Check that the authorization is connected in the same project, then retry.';
  if (URL.canParse(host) && Number.isSafeInteger(projectId) && projectId > 0) {
    const url = new URL(host);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      hint += `\n${url.origin}${url.pathname.replace(/\/+$/, '')}/#/hermes/setting/taskSet?currentProjectId=${projectId}`;
      if (channel === 'sms') hint += '&tab=sms';
    }
  }
  return hint;
}

/** Creates a channel. */
export const channelCreate = createEngageSettingCapabilityCommand({
  resource: 'channel',
  command: 'create',
  capabilityId: 'engage-setting.channel.create',
  description: 'Create a channel.',
  helpText: [
    'For Infobip SMS use channelType 8, channelSubBizType infobip_sms and a phone property as pushIdType.',
    'Provide a non-blank channelName of at most 80 characters and set enableTouchEvent to 0 or 1.',
    'Encode config as JSON with sender, senderType (NUMBER, TWO_WAY_NUMBER or ALPHANUMERIC) and messageType (SMS or LMS).',
    'SMS channel creation does not require market.',
    'LMS supports South Korean numbers (+82) only. Channel setup needs neither a recipient number nor a title.',
    'Set title in the LMS message content when composing a message.',
    'Use purpose MARKETING or TRANSACTIONAL. Omit appAuthId only when there is one usable authorization.',
    'For AWS SES email, set req.channelType to 7 and req.channelSubBizType to aws_ses_email.',
    'Set req.pushIdType to a verified recipient email user property, such as user:email.',
    'Encode req.config as a JSON string with schemaVersion 1, providerCode AWS_SES, and fromAddress.',
    'Set the required req.config.emailType to MARKETING or TRANSACTIONAL.',
    'To choose an authorization, set req.config.appAuthId inside that JSON string.',
    'If req.config.appAuthId is omitted, the CLI can select the sole usable authorization in the project.',
  ].join('\n'),
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'req', type: 'json', required: true, desc: 'ChannelNewDTO request JSON object.' },
  ],
  risk: 'write',
  validate: (ctx) => { readRequiredJsonObject(ctx, 'req'); },
  prepareInput: prepareChannelInput,
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), req: readRequiredJsonObject(ctx, 'req') }),
});
