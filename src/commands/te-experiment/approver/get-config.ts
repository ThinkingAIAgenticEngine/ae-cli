import type { RuntimeContext } from '../../../framework/types.js';
import { createExperimentCapabilityCommand, readPositiveInteger } from '../capability-shared.js';

function buildInput(ctx: RuntimeContext): Record<string, unknown> {
  return { project_id: readPositiveInteger(ctx, 'project-id') };
}

/** Read the project's cross-approval policy. */
export const approverGetConfig = createExperimentCapabilityCommand({
  resource: 'approver', command: 'get-config', capabilityId: 'experiment.approver.get_config',
  description: 'Read the project experiment cross-approval setting.',
  helpText: 'Requires engage:read and experiment settings view permission (experimentViewSetting).',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Positive integer project ID.' },
  ],
  risk: 'read',
  validate: (ctx) => { buildInput(ctx); },
  buildInput,
});
