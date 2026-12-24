import { createExperimentCapabilityCommand, readRequiredStringArray } from '../capability-shared.js';
import { buildTarget, targetFlags } from './shared.js';

/** Deletes audience rules scoped to one Feature. */
export const featureAudienceBatchDelete = createExperimentCapabilityCommand({
  resource: 'feature audience', command: 'batch-delete',
  capabilityId: 'experiment.feature_audience.batch_delete',
  description: 'Delete audience rules from one Feature.',
  flags: [
    ...targetFlags,
    { name: 'rule-ids', type: 'json', required: true, desc: 'Non-empty JSON array of audience rule IDs.' },
  ],
  risk: 'high-risk-write',
  buildInput: (ctx) => ({ ...buildTarget(ctx), rule_ids: readRequiredStringArray(ctx, 'rule-ids') }),
});
