import { CliValidationError } from '../../../core/errors.js';
import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { editableFlags, editableInput, nameFlag, parameterInput, projectFlag } from './shared.js';

export const clientParamUpdate = createExperimentCapabilityCommand({
  resource: 'client-param', command: 'update', capabilityId: 'experiment.client_param.update',
  description: 'Update an experiment custom parameter’s display name, remark or manual options.',
  helpText: 'Supply one or more editable fields. Omitted fields keep their saved values.',
  flags: [projectFlag, nameFlag, ...editableFlags],
  risk: 'write',
  buildInput: (ctx) => {
    const changes = editableInput(ctx);
    if (Object.keys(changes).length === 0) {
      throw new CliValidationError('Supply --column-desc, --column-remark or --alternative-val to update');
    }
    return { ...parameterInput(ctx), ...changes };
  },
});
