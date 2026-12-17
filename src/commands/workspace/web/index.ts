import { CliValidationError } from '../../../core/errors.js';
import { readExternalCliToken } from '../../../core/external-cli-token.js';
import type { Command, Flag, RuntimeContext } from '../../../framework/types.js';
import { buildWorkspaceCliUrl, postWorkspaceApi, WORKSPACE_CLI_BASE_PATH } from '../client.js';
import { workspaceTargetFlags, resolveWorkspaceTarget, workspaceTargetPath } from '../target.js';

const endpoint = WORKSPACE_CLI_BASE_PATH + '/web';
// Verifying a hit and reading its body can require two bounded upstream operations.
const bodyReadTimeoutMs = 90_000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const taskIdFlag: Flag = {
  name: 'request-id',
  type: 'string',
  required: true,
  sensitive: true,
  desc: 'Parent task ID returned by workspace web task',
};
const queryIdFlag: Flag = {
  ...taskIdFlag,
  desc: 'Child request ID from an approved task’s queries array',
};
const queriesFlag: Flag = {
  name: 'queries',
  type: 'json',
  required: true,
  sensitive: true,
  desc: 'JSON array of one to six distinct public search phrases prepared for this topic',
};

function publicLine(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 240 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
  );
}

function publicQueries(ctx: RuntimeContext): string[] {
  const terms = ctx.json('queries');
  if (
    !Array.isArray(terms) ||
    terms.length < 1 ||
    terms.length > 6 ||
    !terms.every(publicLine) ||
    new Set(terms).size !== terms.length
  )
    throw new CliValidationError(
      'Supply one to six distinct public phrases, each one visible line of up to 240 characters.',
    );
  return terms;
}

type Action = 'task' | 'decide' | 'status' | 'extend' | 'search' | 'fetch';

function webInput(ctx: RuntimeContext, action: Action) {
  if (readExternalCliToken(ctx.host())?.taskContext || process.env.TE_AGENT_CONVERSATION_ID?.trim())
    throw new CliValidationError('Platform tasks must use their own turn-scoped web tools.');
  workspaceTargetPath(ctx);
  if (action === 'task') {
    const intent = ctx.str('intent');
    const topic = ctx.str('topic');
    if (intent !== 'direct' && intent !== 'optional')
      throw new CliValidationError('--intent must be direct or optional.');
    if (!publicLine(topic))
      throw new CliValidationError('--topic must be one public line of up to 240 characters.');
    return { action, intent, topic, queries: publicQueries(ctx) } as const;
  }
  const requestId = ctx.str('requestId');
  if (!uuid.test(requestId))
    throw new CliValidationError('Use the issued task or child query ID described in --help.');
  if (action === 'decide') {
    const choice = ctx.str('choice');
    if (choice !== 'allow' && choice !== 'deny')
      throw new CliValidationError('--choice must be allow or deny.');
    return { action, requestId, choice } as const;
  }
  if (action === 'extend') return { action, requestId, queries: publicQueries(ctx) } as const;
  if (action === 'fetch') {
    const hitId = ctx.num('hitId');
    if (!Number.isInteger(hitId) || hitId < 1 || hitId > 10)
      throw new CliValidationError('--hit-id must be an integer from 1 to 10.');
    return { action, requestId, hitId } as const;
  }
  return { action, requestId } as const;
}

type WebInput = ReturnType<typeof webInput>;
type TaskReceipt = {
  requestId: string;
  expiresAt: number;
  state: string;
  topic?: string;
  intent?: 'direct' | 'optional';
  queries?: { requestId: string; query: string }[];
};

function taskReceipt(input: WebInput, result: TaskReceipt) {
  const expected =
    input.action === 'task'
      ? input.intent === 'direct'
        ? 'approved'
        : 'pending'
      : input.action === 'decide'
        ? input.choice === 'allow'
          ? 'approved'
          : 'denied'
        : input.action === 'extend'
          ? 'approved'
          : undefined;
  if (
    !result ||
    !uuid.test(result.requestId) ||
    !Number.isSafeInteger(result.expiresAt) ||
    (result.topic !== undefined && !publicLine(result.topic)) ||
    (result.intent !== undefined && result.intent !== 'direct' && result.intent !== 'optional') ||
    (input.action === 'task' &&
      ((result.intent !== undefined && result.intent !== input.intent) ||
        (result.topic !== undefined && result.topic !== input.topic))) ||
    ('requestId' in input && result.requestId !== input.requestId) ||
    !['pending', 'approved', 'denied', 'expired'].includes(result.state) ||
    (expected && result.state !== expected)
  )
    throw new CliValidationError(
      'The server did not return the expected public research task. Check the host and CLI versions.',
    );
  const { requestId, expiresAt, state, topic, intent } = result;
  const receipt = { requestId, expiresAt, state, ...(topic && { topic }), ...(intent && { intent }) };
  if (state !== 'approved') return receipt;
  if (
    !Array.isArray(result.queries) ||
    !result.queries.length ||
    result.queries.some(
      (q) => !q || !uuid.test(q.requestId) || q.requestId === requestId || !publicLine(q.query),
    )
  )
    throw new CliValidationError('The approved task did not contain valid child query IDs.');
  return {
    ...receipt,
    queries: result.queries.map((q) => ({ requestId: q.requestId, query: q.query })),
  };
}

function webCommand(action: Action, description: string, flags: Flag[]): Command {
  return {
    service: 'workspace',
    resource: 'web',
    command: action,
    description,
    sensitiveOutput: true,
    risk: ['task', 'decide', 'extend'].includes(action) ? 'write' : 'read',
    flags: [...workspaceTargetFlags, ...flags],
    validate: (ctx) => {
      webInput(ctx, action);
    },
    dryRun: (ctx) => ({
      method: 'POST',
      url: buildWorkspaceCliUrl(ctx, endpoint),
      body: { action, workspaceId: '[resolved]', input: '[redacted]' },
    }),
    async execute(ctx) {
      const input = webInput(ctx, action);
      const target = await resolveWorkspaceTarget(ctx);
      const body = { workspaceId: target.agentSpaceId, ...input };
      if (action === 'search' || action === 'fetch')
        return postWorkspaceApi(ctx, endpoint, body, action === 'fetch' ? bodyReadTimeoutMs : undefined);
      return taskReceipt(input, await postWorkspaceApi<TaskReceipt>(ctx, endpoint, body));
    },
  };
}

export const createWorkspaceWebTask = webCommand(
  'task',
  'Start public research. A direct public question proceeds immediately. Optional corroboration stays pending for one choice in the current client.',
  [
    {
      name: 'intent',
      type: 'string',
      required: true,
      desc: 'direct for requested or necessary public research; optional for supplementary evidence',
    },
    {
      name: 'topic',
      type: 'string',
      required: true,
      sensitive: true,
      desc: 'Public research topic within the user’s request; omit private project data',
    },
    queriesFlag,
  ],
);
export const decideWorkspaceWebTask = webCommand(
  'decide',
  'Record the user’s actual native client choice on a pending optional task.',
  [
    taskIdFlag,
    {
      name: 'choice',
      type: 'string',
      required: true,
      desc: 'allow or deny, as selected by the person in the current client',
    },
  ],
);
export const statusWorkspaceWeb = webCommand(
  'status',
  'Read the current task decision, expiry, and approved query IDs.',
  [taskIdFlag],
);
export const extendWorkspaceWebTask = webCommand(
  'extend',
  'Add public queries within the approved topic, source scope and original expiry.',
  [taskIdFlag, queriesFlag],
);
export const searchWorkspaceWeb = webCommand(
  'search',
  'Search the phrase bound to a child query ID. Results are leads.',
  [queryIdFlag],
);
export const fetchWorkspaceWeb = webCommand(
  'fetch',
  'Read a numbered hit from the same child query. Only a verified body supports quotes or page values.',
  [
    queryIdFlag,
    {
      name: 'hit-id',
      type: 'number',
      required: true,
      min: 1,
      max: 10,
      desc: 'Hit number returned by workspace web search',
    },
  ],
);
