import { readCliAgentContext } from '../../core/cli-agent-context.js';
import { CliValidationError } from '../../core/errors.js';
import { readExternalCliToken } from '../../core/external-cli-token.js';
import type { Command } from '../../framework/types.js';
import { targetCall, targetDryRun, WORKSPACE_SERVICE } from './shared.js';
import { workspaceTargetFlags } from './target.js';

export const recoverWorkspace: Command = {
  service: WORKSPACE_SERVICE,
  command: 'recover',
  description: 'Recover the unavailable runtime for an active AgentSpace',
  flags: workspaceTargetFlags,
  risk: 'write',
  dryRun: (ctx) => targetDryRun(ctx, 'POST', '/recover', { operationSource: 'ae_cli' }),
  execute: async (ctx) => {
    const agent = readCliAgentContext();
    if (agent.agent_client || agent.agent_session_id || agent.agent_turn_id ||
        process.env.TE_AGENT_CONVERSATION_ID?.trim() || readExternalCliToken()?.taskContext)
      throw new CliValidationError('Workspace recovery requires an interactive user. A failed data query is not a runtime failure.');
    return targetCall(ctx, 'POST', '/recover', { operationSource: 'ae_cli' });
  },
};
