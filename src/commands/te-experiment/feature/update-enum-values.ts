import { CliValidationError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';
import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { featureIdentity } from './shared.js';

function buildInput(ctx: RuntimeContext): Record<string, unknown> {
  const input = featureIdentity(ctx);
  const options: unknown = ctx.json('enum-options');
  if (
    !Array.isArray(options) ||
    !options.every((option) =>
      option &&
      typeof option === 'object' &&
      Object.keys(option).length === 2 &&
      typeof option.value === 'string' &&
      option.value.trim() !== '' &&
      typeof option.display_name === 'string' &&
      option.display_name.trim() !== '',
    )
  ) {
    throw new CliValidationError('Flag --enum-options must contain options with non-blank value and display_name strings');
  }
  return { ...input, enum_options: options };
}

export const featureUpdateEnumValues = createExperimentCapabilityCommand({
  resource: 'feature',
  command: 'update-enum-values',
  capabilityId: 'experiment.feature.update_enum_values',
  description: 'Replace the ordered Feature enum values available to experiment groups.',
  helpText: 'Pass the complete list with --enum-options. Use [] to clear it. Read the current list with experiment feature get.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'feature-key', type: 'string', required: true, desc: 'Feature key, up to 80 characters.' },
    { name: 'enum-options', type: 'json', required: true, desc: 'Ordered JSON array of objects with value and display_name strings.' },
  ],
  risk: 'write',
  buildInput,
});
