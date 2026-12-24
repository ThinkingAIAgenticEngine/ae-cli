import {
  createCapabilityCommand as createCapabilityCommandCore,
  type CreateCapabilityCommandConfig as CoreCapabilityCommandConfig,
} from '../../core/capability-command.js';

type EngageCapabilityCommandConfig = Omit<CoreCapabilityCommandConfig, 'cliService' | 'gatewayDomain'>;

export const smsRecipientHelp = 'SMS accepts international phone numbers with a country code. Delivery depends on provider coverage.\n'
  + 'LMS requires a South Korean number (+82) and a title.';

export const smsChannelHelp = 'For infobip_sms, parse the config JSON string and check messageType (SMS or LMS).\n'
  + 'The market field is retained for backward compatibility. Do not infer SMS coverage from market alone.\n'
  + smsRecipientHelp;

export const smsContentHelp = 'For SMS use channelType 8 and serialize {"text":"Hello"} as each language item content.\n'
  + smsRecipientHelp;

export const smsFlowHelp = 'Use sms_push with an enabled Infobip channel. ' + smsContentHelp;

function createEngageCapabilityCommand(
  cliService:
    | 'engage-flow'
    | 'engage-task'
    | 'engage-setting'
    | 'engage-scene'
    | 'engage-activity'
    | 'engage-workbench'
    | 'engage-query',
  config: EngageCapabilityCommandConfig,
) {
  return createCapabilityCommandCore({
    ...config,
    cliService,
    gatewayDomain: 'engage',
  });
}

/** Creates an engage-flow capability gateway command. */
export function createEngageFlowCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-flow', config);
}

/** Creates an engage-task capability gateway command. */
export function createEngageTaskCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-task', config);
}

/** Creates an engage-setting capability gateway command. */
export function createEngageSettingCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-setting', config);
}

/** Creates an engage-scene (配置中心/场景管理) capability gateway command. */
export function createEngageSceneCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-scene', config);
}

/** Creates an engage-activity (运营活动) capability gateway command. */
export function createEngageActivityCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-activity', config);
}

/** Creates an engage-workbench (工作台) capability gateway command. */
export function createEngageWorkbenchCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-workbench', config);
}

/** Creates an engage-query lifecycle capability gateway command. */
export function createEngageQueryCapabilityCommand(config: EngageCapabilityCommandConfig) {
  return createEngageCapabilityCommand('engage-query', config);
}
