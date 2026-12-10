import { CliValidationError } from '../../../../core/errors.js';
import { createAnalysisCapabilityCommand, projectIdFlag } from '../../capability-shared.js';

export const projectCrossMappingUpdate = createAnalysisCapabilityCommand({
  resource: 'project cross-mapping',
  command: 'update',
  capabilityId: 'project.cross_mapping.update',
  description: 'Enable or disable the project cross-source mapping switch in access configuration.',
  flags: [
    projectIdFlag,
    { name: 'enabled', type: 'boolean', required: true, desc: 'Set the project cross-source mapping switch to true or false.' },
  ],
  risk: 'high-risk-write',
  buildInput: (ctx) => {
    const projectId = ctx.num('project-id');
    if (!Number.isInteger(projectId) || projectId < 1 || projectId > 2_147_483_647) {
      throw new CliValidationError('--project-id must be a positive 32-bit integer.', { code: 'INVALID_PROJECT_ID' });
    }
    return { project_id: projectId, enabled: ctx.bool('enabled') };
  },
  prepareExecuteInput: (_ctx, input) => ({ ...input, yes: true }),
});
