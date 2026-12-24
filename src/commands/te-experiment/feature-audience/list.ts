import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { buildTarget, targetFlags } from './shared.js';

/** Lists one Feature's audience rules in match order. */
export const featureAudienceList = createExperimentCapabilityCommand({
  resource: 'feature audience', command: 'list',
  capabilityId: 'experiment.feature_audience.list',
  description: 'List audience rules for one Feature in match order.',
  flags: [...targetFlags],
  risk: 'read',
  buildInput: buildTarget,
});
