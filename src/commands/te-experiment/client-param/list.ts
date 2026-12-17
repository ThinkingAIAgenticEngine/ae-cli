import { createExperimentCapabilityCommand, readPositiveInteger } from '../capability-shared.js';
import { projectFlag } from './shared.js';

export const clientParamList = createExperimentCapabilityCommand({
  resource: 'client-param', command: 'list', capabilityId: 'experiment.client_param.list',
  description: 'List custom request parameters for a project’s Atlas experiments.',
  flags: [projectFlag],
  risk: 'read',
  buildInput: (ctx) => ({ project_id: readPositiveInteger(ctx, 'project-id') }),
});
