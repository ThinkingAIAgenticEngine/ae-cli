import type { RuntimeContext } from '../../../framework/types.js';
import { createExperimentCapabilityCommand, readPositiveInteger, readNonEmptyString } from '../capability-shared.js';

function buildInput(ctx: RuntimeContext): Record<string, unknown> {
  return {
    project_id: readPositiveInteger(ctx, 'project-id'),
    approver: readNonEmptyString(ctx, 'approver'),
  };
}

/** Remove one project experiment approver. */
export const approverDelete = createExperimentCapabilityCommand({
  resource: 'approver', command: 'delete', capabilityId: 'experiment.approver.delete',
  description: 'Remove one project experiment approver.',
  helpText: 'Requires engage:write and experiment settings edit permission (experimentEditSetting).\n'
    + 'Removing a member preserves approval history.\n'
    + 'While cross-approval is enabled, at least two eligible approvers must remain after removal.\n'
    + 'With cross-approval off on updated servers, removing the last approver disables subsequent Feature approval.\n'
    + 'Existing pending reviews remain pending; withdraw and resubmit them under the current policy when authorized.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Positive integer project ID.' },
    { name: 'approver', type: 'string', required: true, desc: 'Existing experiment approver open ID to remove.' },
  ],
  risk: 'high-risk-write',
  validate: (ctx) => { buildInput(ctx); },
  buildInput,
});
