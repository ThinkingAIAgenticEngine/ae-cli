import { createAnalysisCapabilityCommand, projectIdFlag, projectInput } from './shared.js';

export const analysisAdIntegrationList = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'list',
  capabilityId: 'analysis.ad_integration.list',
  description: 'List ad integration plans and their latest execution.',
  flags: [projectIdFlag],
  risk: 'read',
  buildInput: projectInput,
});
