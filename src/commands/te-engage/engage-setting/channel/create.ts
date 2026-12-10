import { CapabilityGatewayError, executeCapabilityWithEnvelope } from '../../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../../core/capability-routing.js';
import { CliValidationError } from '../../../../core/errors.js';
import type { RuntimeContext } from '../../../../framework/types.js';
import { createEngageSettingCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';

const EMAIL_AUTHORIZATION_LIST = 'engage-setting.email_authorization.list';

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
      hint: authorizationPageHint(host, projectId),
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

function authorizationPageHint(host: string, projectId: number): string {
  const instructions = 'For security, complete AWS SES authorization yourself in the AE web app under '
    + 'Channel Settings > Email > Application Authorization. Enter AWS credentials only in that form. '
    + 'Check that the authorization is connected in the same project, then retry.';
  let hint = instructions;
  if (URL.canParse(host) && Number.isSafeInteger(projectId) && projectId > 0) {
    const url = new URL(host);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      hint += `\n${url.origin}${url.pathname.replace(/\/+$/, '')}/#/hermes/setting/taskSet?currentProjectId=${projectId}`;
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
  prepareInput: prepareEmailInput,
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), req: readRequiredJsonObject(ctx, 'req') }),
});
