import { CapabilityGatewayError } from '../../../core/capability-api.js';
import { createExperimentCapabilityCommand } from '../capability-shared.js';
import { checkTestTransition, readTestExperiment, testFlags, testInput } from './shared.js';

const checkStatusHint = 'Check experiment experiment get before taking further action. Do not retry stop-test automatically.';

function unconfirmed(message: string) {
  return new CapabilityGatewayError(message, 'EXPERIMENT_TEST_STOP_UNCONFIRMED', undefined, checkStatusHint);
}

export const experimentStopTest = createExperimentCapabilityCommand({
  resource: 'experiment', command: 'stop-test', capabilityId: 'experiment.experiment.manage',
  description: 'Stop a Feature experiment test and verify that it returned to pending.',
  helpText: 'Requires testing status and can_stop_test=true. The test cannot restart.\n'
    + 'A due schedule can start the formal run. A different or unconfirmed status exits with code 1.',
  flags: testFlags,
  risk: 'write',
  buildInput: (ctx) => testInput(ctx, 'pending'),
  prepareInput: checkTestTransition,
  postProcess: async (data, input, ctx) => {
    const result = (data as { result?: unknown } | null)?.result;
    if (result && typeof result === 'object' && 'valid' in result && result.valid === false) {
      throw new CapabilityGatewayError(
        'The server rejected the experiment test stop.', 'EXPERIMENT_TEST_STOP_REJECTED',
        undefined, 'Review error.details before retrying.', undefined, 'validation', result,
      );
    }
    if (result !== true) throw unconfirmed('The server did not confirm the stop request.');

    // A reservation can become due after the preflight. Hermes returns true for either outcome.
    const item = await readTestExperiment(ctx, input).catch(() => {
      throw unconfirmed('The server accepted the stop request, but the status check failed.');
    });
    if (item.exp_type !== 'feature' || typeof item.status !== 'string' || !item.status.trim()) {
      throw unconfirmed('The server accepted the stop request, but the experiment status is unavailable.');
    }
    const state = {
      exp_id: item.exp_id,
      status: item.status,
      start_time: item.start_time ?? null,
      test_start_time: item.test_start_time ?? null,
      test_end_time: item.test_end_time ?? null,
    };
    if (item.status !== 'pending') {
      throw new CapabilityGatewayError(
        item.status === 'running'
          ? 'Testing has ended and the formal experiment is running.'
          : 'The experiment did not return to pending. Check error.details.status.',
        'EXPERIMENT_TEST_STOP_STATUS_MISMATCH', undefined, checkStatusHint, undefined, 'api', state,
      );
    }
    return { result, ...state };
  },
});
