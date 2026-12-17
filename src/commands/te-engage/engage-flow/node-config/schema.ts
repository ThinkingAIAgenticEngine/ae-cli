import { createEngageFlowCapabilityCommand } from '../../shared.js';

/** Gets a flow node configuration schema. */
export const nodeConfigSchema = createEngageFlowCapabilityCommand({
  resource: 'node-config', command: 'schema', capabilityId: 'engage-flow.node-config.schema',
  description: 'Get the configuration schema for one flow node type.',
  helpText: 'Use sms_push with an enabled Infobip channel. For SMS use channelType 8 and serialize {"text":"Hello"} as each language item content. LMS requires title. Examples: --node-type feature_split_flow for an audience split, or --node-type ab_split_flow for an A/B split. See the ae-engage flow-node-config-schema reference for more node types.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'node-type', type: 'string', required: true, desc: 'Flow node type.' },
  ],
  risk: 'read',
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), node_type: ctx.str('node-type') }),
  postProcess: (data) => {
    const result = data as { schema?: { warning?: string } } | null;
    if (result?.schema?.warning !== 'unknown nodeType, call without nodeType to get full node_types') return data;
    return {
      ...result,
      schema: {
        ...result.schema,
        warning: 'Unknown node type. Pass an explicit --node-type such as feature_split_flow or ab_split_flow. See the ae-engage flow-node-config-schema reference for more node types.',
      },
    };
  },
});
