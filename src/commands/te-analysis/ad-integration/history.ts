import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { compactInput } from '../capability-shared.js';
import { createAnalysisCapabilityCommand, idFlag, planInput, projectIdFlag } from './shared.js';

const pageNumFlag = {
  name: 'page-num',
  type: 'number',
  min: 1,
  max: 2_147_483_647,
  desc: 'Page number. Default: 1.',
} satisfies Flag;

const pageSizeFlag = {
  name: 'page-size',
  type: 'number',
  min: 1,
  max: 200,
  desc: 'Records per page. Default: 20.',
} satisfies Flag;

function optionalPageValue(ctx: RuntimeContext, flag: Flag & { min: number; max: number }): number | undefined {
  const value = ctx.optionalNum(flag.name);
  if (value !== undefined && (!Number.isInteger(value) || value < flag.min || value > flag.max)) {
    throw new CliValidationError(`--${flag.name} must be an integer between ${flag.min} and ${flag.max}.`);
  }
  return value;
}

export const analysisAdIntegrationHistory = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'history',
  capabilityId: 'analysis.ad_integration.history',
  description: 'List execution records for one ad integration plan.',
  flags: [projectIdFlag, idFlag, pageNumFlag, pageSizeFlag],
  risk: 'read',
  buildInput: (ctx) => compactInput({
    ...planInput(ctx),
    page_num: optionalPageValue(ctx, pageNumFlag),
    page_size: optionalPageValue(ctx, pageSizeFlag),
  }),
});
