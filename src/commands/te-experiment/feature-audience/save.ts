import { CliValidationError } from '../../../core/errors.js';
import { parseJsonRequest } from '../../../core/json-utils.js';
import type { RuntimeContext } from '../../../framework/types.js';
import {
  addOptionalString,
  createExperimentCapabilityCommand,
  readNonEmptyString,
  readRequiredObject,
} from '../capability-shared.js';
import { buildTarget, targetFlags } from './shared.js';

function buildSaveInput(ctx: RuntimeContext): Record<string, unknown> {
  const bucketId = readNonEmptyString(ctx, 'bucket-id');
  if (bucketId === '#device_id') {
    throw new CliValidationError('Feature audience rules do not support #device_id.');
  }
  let value: unknown;
  try {
    value = parseJsonRequest(ctx.str('value'));
  } catch {
    throw new CliValidationError('Flag --value must be valid JSON. Quote string values as JSON strings.');
  }
  if (value === null) {
    throw new CliValidationError('Flag --value must be a non-null JSON value.');
  }
  const input: Record<string, unknown> = { ...buildTarget(ctx), bucket_id: bucketId, value };
  addOptionalString(input, 'rule_id', ctx.str('rule-id').trim());
  if (ctx.str('definition-request') !== '') {
    input.definition_request = readRequiredObject(ctx, 'definition-request');
  }
  if (ctx.str('env-config') !== '') {
    input.env_config = readRequiredObject(ctx, 'env-config');
  }
  if (!input.definition_request && !input.env_config) {
    throw new CliValidationError('Provide at least one of --definition-request or --env-config.');
  }
  const realtime = ctx.optionalBool('realtime');
  if (realtime !== undefined) input.realtime = realtime;
  if (ctx.str('cluster-refresh') !== '') input.cluster_refresh = ctx.num('cluster-refresh');
  addOptionalString(input, 'cluster_refresh_time', ctx.str('cluster-refresh-time').trim());
  return input;
}

/** Creates or replaces and enables one Feature audience rule. */
export const featureAudienceSave = createExperimentCapabilityCommand({
  resource: 'feature audience', command: 'save',
  capabilityId: 'experiment.feature_audience.save',
  description: 'Save and enable an audience rule. Supply the complete configuration when editing.',
  flags: [
    ...targetFlags,
    { name: 'rule-id', type: 'string', desc: 'Existing audience rule ID. Omit to create a rule.' },
    { name: 'bucket-id', type: 'string', required: true, desc: 'Project split subject, such as #user_id or #account_id.' },
    {
      name: 'value', type: 'json', required: true, sensitive: true,
      desc: 'Feature value as JSON. Quote string values as JSON strings.',
    },
    { name: 'definition-request', type: 'json', sensitive: true, desc: 'Semantic user condition definition.' },
    { name: 'env-config', type: 'json', sensitive: true, desc: 'Atlas request-parameter filter object.' },
    { name: 'realtime', type: 'boolean', desc: 'Compute user conditions in real time. Defaults to true.' },
    { name: 'cluster-refresh', type: 'number', desc: 'Scheduled audience refresh interval in hours.' },
    { name: 'cluster-refresh-time', type: 'string', desc: 'Scheduled audience refresh time in HH:mm format.' },
  ],
  risk: 'write',
  validate: (ctx) => { buildSaveInput(ctx); },
  buildInput: buildSaveInput,
});
