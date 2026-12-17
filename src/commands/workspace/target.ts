import { CliValidationError } from '../../core/errors.js';
import type { Flag, RuntimeContext } from '../../framework/types.js';
import { currentAgentSpaceId } from '../../core/agent-space-context.js';
import { getWorkspaceApi, WORKSPACE_CLI_BASE_PATH } from './client.js';

export type WorkspaceTarget = {
  agentSpaceId: string;
  spaceType: 'personal' | 'shared';
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
  capabilities?: Record<string, boolean>;
};

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

export const workspaceTargetFlags: Flag[] = [
  {
    name: 'workspace-id',
    type: 'string',
    required: false,
    desc: 'AgentSpace ID; defaults to the current AgentSpace or resolves from the current conversation',
  },
  {
    name: 'space',
    type: 'string',
    required: false,
    desc: 'Alias for --workspace-id; conflicting targets are rejected',
  },
  {
    name: 'conversation-id',
    type: 'string',
    required: false,
    desc: 'Conversation ID used to verify or resolve the AgentSpace target',
  },
];

export function explicitWorkspaceId(ctx: RuntimeContext): string | undefined {
  const workspaceId = optional(ctx.str('workspaceId'));
  const space = optional(ctx.str('space'));
  if (workspaceId && space && workspaceId !== space) {
    throw new CliValidationError('--space and --workspace-id must identify the same workspace.');
  }
  return workspaceId ?? space;
}

export function workspaceTargetParams(ctx: RuntimeContext): URLSearchParams {
  const params = new URLSearchParams();
  const activeConversation = optional(process.env.TE_AGENT_CONVERSATION_ID);
  const activeWorkspace = currentAgentSpaceId();
  const workspaceId = explicitWorkspaceId(ctx) ?? activeWorkspace;
  const conversationId = optional(ctx.str('conversationId')) ?? activeConversation;
  if (activeConversation && conversationId !== activeConversation) {
    throw new CliValidationError('Use the current conversation for workspace operations.');
  }
  if (activeConversation && activeWorkspace && workspaceId !== activeWorkspace) {
    throw new CliValidationError('Use the current workspace for this conversation.');
  }
  if (!workspaceId && !conversationId) {
    throw new CliValidationError(
      'Workspace target is required. Provide --workspace-id, --space, or --conversation-id, or run inside an AgentSpace conversation.',
    );
  }
  if (workspaceId) params.set('agentSpaceId', workspaceId);
  if (conversationId) params.set('conversationId', conversationId);
  return params;
}

export function workspaceTargetPath(ctx: RuntimeContext): string {
  return `${WORKSPACE_CLI_BASE_PATH}/target?${workspaceTargetParams(ctx).toString()}`;
}

export async function resolveWorkspaceTarget(ctx: RuntimeContext): Promise<WorkspaceTarget> {
  const params = workspaceTargetParams(ctx);
  const target = await getWorkspaceApi<WorkspaceTarget>(ctx, WORKSPACE_CLI_BASE_PATH + '/target?' + params);
  const requested = params.get('agentSpaceId');
  if (!/^[A-Za-z0-9_-]{1,191}$/.test(target?.agentSpaceId ?? '') ||
      (requested && requested !== target.agentSpaceId)) {
    throw new CliValidationError('The resolved workspace does not match the requested target.');
  }
  return target;
}

export function workspaceResourcePath(agentSpaceId: string, suffix = ''): string {
  return `${WORKSPACE_CLI_BASE_PATH}/agent-spaces/${encodeURIComponent(agentSpaceId)}${suffix}`;
}

export function previewWorkspaceResourcePath(ctx: RuntimeContext, suffix = ''): string {
  const id =
    explicitWorkspaceId(ctx) ??
    currentAgentSpaceId() ??
    ':resolved-workspace-id';
  return workspaceResourcePath(id, suffix);
}
