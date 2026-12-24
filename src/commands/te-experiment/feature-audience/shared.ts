import type { RuntimeContext } from '../../../framework/types.js';
import { readNonEmptyString, readPositiveInteger } from '../capability-shared.js';

export const targetFlags = [
  { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
  { name: 'feature-key', type: 'string', required: true, desc: 'Existing Feature key.' },
] as const;

export function buildTarget(ctx: RuntimeContext) {
  return {
    project_id: readPositiveInteger(ctx, 'project-id'),
    feature_key: readNonEmptyString(ctx, 'feature-key'),
  };
}
