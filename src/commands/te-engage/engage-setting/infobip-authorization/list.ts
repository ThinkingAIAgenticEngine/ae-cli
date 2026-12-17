import { createEngageSettingCapabilityCommand } from '../../shared.js';

export const infobipAuthorizationList = createEngageSettingCapabilityCommand({
  resource: 'infobip-authorization',
  command: 'list',
  capabilityId: 'engage_setting.infobip_authorization.list',
  description: 'List usable Infobip authorizations for SMS channel creation.',
  helpText: 'Use app_auth_id as req.config.appAuthId. Manage credentials only in the AE web app.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
  ],
  risk: 'read',
  buildInput: (ctx) => ({ project_id: ctx.num('project-id') }),
});
