import { CliValidationError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';
import { createExperimentCapabilityCommand, readPositiveInteger } from '../capability-shared.js';

function buildInput(ctx: RuntimeContext): Record<string, unknown> {
  const projectId = readPositiveInteger(ctx, 'project-id');
  const enabled = ctx.optionalBool('cross-approval-enabled');
  if (enabled === undefined) {
    throw new CliValidationError('Flag --cross-approval-enabled must be true or false');
  }
  return {
    project_id: projectId,
    cross_approval_enabled: enabled,
  };
}

/** Change whether experiment creators may review their own experiments. */
export const approverUpdateConfig = createExperimentCapabilityCommand({
  resource: 'approver', command: 'update-config', capabilityId: 'experiment.approver.update_config',
  description: 'Enable or disable project experiment cross-approval.',
  helpText: 'Requires engage:write and experiment settings edit permission (experimentEditSetting).\n'
    + 'Enabling requires at least two eligible project experiment approvers. The setting applies to pending reviews.\n'
    + 'Use --yes for an authorized non-interactive change, or --dry-run to preview the request.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Positive integer project ID.' },
    {
      name: 'cross-approval-enabled', type: 'boolean', required: true, strictBoolean: true,
      desc: 'Supply true to prevent self-review or false to allow it for eligible approvers.',
      hint: 'Pass --cross-approval-enabled true or --cross-approval-enabled false.',
    },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => { buildInput(ctx); },
  buildInput,
});
