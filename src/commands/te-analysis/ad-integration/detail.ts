import { createAnalysisCapabilityCommand, idFlag, planInput, projectIdFlag } from './shared.js';

export const detailCapabilityId = 'analysis.ad_integration.detail';

export const analysisAdIntegrationDetail = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'detail',
  capabilityId: detailCapabilityId,
  description: 'Get an ad integration plan, its latest execution and manual pull date limits.',
  flags: [projectIdFlag, idFlag],
  risk: 'read',
  buildInput: planInput,
});
