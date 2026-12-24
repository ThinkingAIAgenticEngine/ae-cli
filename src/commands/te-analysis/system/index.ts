import type { Command } from '../../../framework/types.js';
import { memberCliTokenGet } from './cli-token.js';
import { systemConfigurationCommands } from './configuration.js';
import { systemExternalAccessCommands } from './external-access.js';
import { systemIdentityCommands } from './identity.js';
import { systemMonitoringCommands } from './monitoring.js';
import { systemOpenApiTokenCommands } from './openapi-token.js';
import { systemSecurityCommands } from './security.js';
import { systemUsageCommands } from './usage.js';

const commands: Command[] = [
  ...systemUsageCommands,
  ...systemIdentityCommands,
  ...systemOpenApiTokenCommands,
  ...systemExternalAccessCommands,
  memberCliTokenGet,
  ...systemSecurityCommands,
  ...systemMonitoringCommands,
  ...systemConfigurationCommands,
];

export { memberCliTokenGet };
export default commands;
