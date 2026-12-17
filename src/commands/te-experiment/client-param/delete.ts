import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { nameFlag, parameterInput, projectFlag } from './shared.js';

export const clientParamDelete = createExperimentCapabilityCommand({
  resource: 'client-param', command: 'delete', capabilityId: 'experiment.client_param.delete',
  description: 'Delete an experiment custom parameter if it has no saved or pending experiment references.',
  helpText: 'If deletion is blocked, success is false and experiment_ids identifies the referencing experiments.',
  flags: [projectFlag, nameFlag],
  risk: 'high-risk-write',
  buildInput: parameterInput,
});
