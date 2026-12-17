import { createExperimentCapabilityCommand, readNonEmptyString } from '../capability-shared.js';
import { editableFlags, editableInput, nameFlag, parameterInput, projectFlag } from './shared.js';

export const clientParamCreate = createExperimentCapabilityCommand({
  resource: 'client-param', command: 'create', capabilityId: 'experiment.client_param.create',
  description: 'Create a custom request parameter for Atlas experiments.',
  helpText: 'The server derives the select type. Parameter names and types are fixed after creation.',
  flags: [projectFlag, nameFlag,
    { name: 'column-type', type: 'string', required: true, desc: 'Parameter type: varchar, bigint, double or boolean.' },
    ...editableFlags],
  risk: 'write',
  buildInput: (ctx) => ({ ...parameterInput(ctx), column_type: readNonEmptyString(ctx, 'column-type'), ...editableInput(ctx) }),
});
