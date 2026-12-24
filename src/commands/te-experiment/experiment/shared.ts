import { executeCapability } from '../../../core/capability-api.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { addOptionalString, readNonEmptyString, readPositiveInteger } from '../capability-shared.js';

export const testFlags: Flag[] = [
  { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
  { name: 'exp-id', type: 'string', required: true, desc: 'Feature experiment ID.' },
  { name: 'remark', type: 'string', required: false, desc: 'Operation remark.' },
];

export function testInput(ctx: RuntimeContext, target: 'testing' | 'pending'): Record<string, unknown> {
  const input: Record<string, unknown> = {
    project_id: readPositiveInteger(ctx, 'project-id'),
    exp_id: readNonEmptyString(ctx, 'exp-id'),
    target_status: target,
  };
  addOptionalString(input, 'remark', ctx.str('remark'));
  return input;
}

export async function readTestExperiment(ctx: RuntimeContext, input: Record<string, unknown>) {
  const detail = await executeCapability(ctx.host(), 'engage', 'experiment.experiment.get', {
    project_id: input.project_id,
    exp_id: input.exp_id,
  });
  const item = detail?.item;
  if (!item || item.exp_id !== input.exp_id || (item.project_id != null && item.project_id !== input.project_id)) {
    throw new CliValidationError('Unable to verify experiment detail for the requested project and experiment.', {
      code: 'EXPERIMENT_DETAIL_UNAVAILABLE',
    });
  }
  return item;
}

// The same pending target also submits drafts. Check the current state even for previews.
export async function checkTestTransition(ctx: RuntimeContext, input: Record<string, unknown>) {
  const item = await readTestExperiment(ctx, input);
  const starting = input.target_status === 'testing';
  const status = starting ? 'pending' : 'testing';
  const flag = starting ? 'can_start_test' : 'can_stop_test';
  if (item.exp_type !== 'feature' || item.status !== status || item[flag] !== true) {
    throw new CliValidationError(
      `Cannot ${starting ? 'start' : 'stop'} testing. A Feature experiment with status=${status} and ${flag}=true is required.`,
      {
        code: 'EXPERIMENT_TEST_UNAVAILABLE',
        hint: 'Check experiment experiment get for the current status, test eligibility and schedule. Older servers may omit eligibility flags.',
      },
    );
  }
  return input;
}
