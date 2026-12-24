import { CapabilityGatewayError } from '../../../core/capability-api.js';
import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { checkTestTransition, testFlags, testInput } from './shared.js';

export const experimentStartTest = createExperimentCapabilityCommand({
  resource: 'experiment', command: 'start-test', capabilityId: 'experiment.experiment.manage',
  description: 'Start the one-time test of a pending Feature experiment using its live audience and traffic.',
  helpText: 'Requires can_start_test=true. A scheduled start can switch testing to running automatically.\n'
    + 'Verify status and test_start_time with experiment get after execution.',
  flags: testFlags,
  risk: 'write',
  buildInput: (ctx) => testInput(ctx, 'testing'),
  prepareInput: checkTestTransition,
  postProcess: (data) => {
    const result = (data as { result?: unknown } | null)?.result;
    if (result === true) return data;
    // Hermes returns readiness failures inside a successful gateway response.
    if (result && typeof result === 'object' && 'valid' in result && result.valid === false) {
      throw new CapabilityGatewayError(
        'The server rejected the experiment test start.',
        'EXPERIMENT_TEST_START_REJECTED', undefined,
        'Review error.details and resolve the reported issues before retrying.',
        undefined, 'validation', result,
      );
    }
    throw new CapabilityGatewayError(
      'The server did not confirm the experiment test start.',
      'EXPERIMENT_TEST_START_UNCONFIRMED', undefined,
      'Check the current status with experiment experiment get before retrying.',
    );
  },
});
