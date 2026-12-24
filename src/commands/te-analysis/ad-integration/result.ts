import type { Flag } from '../../../framework/types.js';
import { createAnalysisCapabilityCommand, idFlag, planInput, projectIdFlag } from './shared.js';

const requestIdFlag: Flag = {
  name: 'request-id',
  type: 'string',
  required: true,
  desc: 'Request ID returned by pull.',
  pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$',
};

export const analysisAdIntegrationResult = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'result',
  capabilityId: 'analysis.ad_integration.result',
  description: 'Get the result for one submitted ad integration pull.',
  flags: [projectIdFlag, idFlag, requestIdFlag],
  risk: 'read',
  buildInput: (ctx) => ({ ...planInput(ctx), request_id: ctx.str('request-id') }),
  postProcess: (result) => {
    if (result == null) {
      process.stderr.write('No execution record yet.\n');
      return null;
    }
    return result;
  },
});
