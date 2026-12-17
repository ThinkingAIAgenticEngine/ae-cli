import type { RuntimeContext } from '../../../../framework/types.js';
import { createEngageFlowCapabilityCommand } from '../../shared.js';
import { readRequiredJsonObject } from '../../utils.js';
import {
  validateEmbeddedSemanticDefinitions,
  validateFlowAbIndicatorDefinitions,
} from '../../semantic-qp-validation.js';

const allowedOperations = ['build', 'preview', 'commit'];

/** Reads and validates the operation-based flow request. */
function readRequest(ctx: RuntimeContext): Record<string, unknown> {
  const req = readRequiredJsonObject(ctx, 'req');
  const operation = typeof req.operation === 'string' ? req.operation.trim().toLowerCase() : '';
  if (!allowedOperations.includes(operation)) {
    throw new Error(`Flag --req.operation must be one of: ${allowedOperations.join(', ')}`);
  }
  if ('estimateAudiences' in req && (operation !== 'preview' || typeof req.estimateAudiences !== 'boolean')) {
    throw new Error('Flag --req.estimateAudiences must be a boolean on preview only');
  }
  if ('nodeList' in req || 'edgeList' in req) {
    throw new Error('Flag --req must use nodes/edges instead of legacy nodeList/edgeList');
  }
  if ('sourceFlowUuid' in req) {
    throw new Error('Flag --req.sourceFlowUuid is unsupported; get the source flow and build nodes/edges instead');
  }
  validateEmbeddedSemanticDefinitions(req, '--req');
  validateFlowAbIndicatorDefinitions(req, '--req');
  return req;
}

/** Builds, previews, or commits a flow draft. */
export const flowSave = createEngageFlowCapabilityCommand({
  resource: 'flow', command: 'save', capabilityId: 'engage-flow.flow.save',
  description: 'Build, preview, or commit an operation-based flow draft.',
  helpText: 'Use sms_push with an enabled Infobip channel. For SMS use channelType 8 and serialize {"text":"Hello"} as each language item content. LMS requires title.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    {
      name: 'req',
      type: 'json',
      required: true,
      sensitive: true,
      desc: 'Operation-based flow save request. Set estimateAudiences=true on preview to estimate scheduled custom audiences. Custom audience node configs and branches use targetDefinitionRequest.',
    },
  ],
  risk: 'write',
  validate: (ctx) => { readRequest(ctx); },
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), req: readRequest(ctx) }),
});
