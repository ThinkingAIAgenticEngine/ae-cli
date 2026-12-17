import { randomUUID } from 'node:crypto';
import { readPageAgentIdentity } from '../../../core/cli-agent-context.js';
import type { RuntimeContext } from '../../../framework/types.js';
import { postWorkspaceApi } from '../client.js';
import { workspaceResourcePath } from '../target.js';
import { CliValidationError } from '../../../core/errors.js';
import { TeAgentApiError } from '../../../core/te-agent-client.js';
import { object } from './evidence-input.js';
import { checkTarget } from './session.js';
import { pageVersion, resolvePageTarget } from './shared.js';

type SourceAction = 'bound' | 'unbound' | 'refreshed';
type PageAction =
  SourceAction | 'refresh-partial' | 'refresh-failed' | 'created' | 'replayed' | 'updated' | 'unchanged';
type ChangedPage = { pageId: string; version: number; action: PageAction };

export function pageReceipt(spaceId: string, pages: ChangedPage[], requestId?: unknown) {
  const id =
    typeof requestId === 'string' && requestId.trim()
      ? requestId
      : readPageAgentIdentity().agent_turn_id || randomUUID();
  return { requestId: id, spaceId, pages };
}

export async function postPageSourceChange(
  ctx: RuntimeContext,
  suffix: string,
  body: Record<string, unknown>,
  action: SourceAction,
) {
  const target = await resolvePageTarget(ctx);
  const pageId = ctx.str('pageId');
  const sentVersion = pageVersion(ctx);
  const pinned = await checkTarget(ctx, target.agentSpaceId, { pageId, version: sentVersion });
  const path = workspaceResourcePath(target.agentSpaceId, `/pages/${encodeURIComponent(pageId)}/${suffix}`);
  let result: Record<string, unknown>;
  try {
    result = await postWorkspaceApi<Record<string, unknown>>(ctx, path, {
      ...body,
      ...(pinned && { expectedReader: pinned.expectedReader }),
    });
  } catch (error) {
    if (!(error instanceof TeAgentApiError) || error.status !== 409) throw error;
    const details = error.details && typeof error.details === 'object' ? error.details : {};
    throw new TeAgentApiError(
      error.message,
      error.status,
      error.code,
      error.body,
      error.errorType,
      error.hint ?? 'Read the current page and check the operation status before any further write.',
      { ...details, pageId, sentVersion },
    );
  }
  const version = result?.version;
  if (result?.preview === true || result?.recordEditQuestion !== undefined) {
    const question = result.recordEditQuestion;
    if (
      result.preview !== true || result.pageId !== pageId || version !== sentVersion ||
      action !== 'bound' || !object(body.mapping) || body.mapping.kind !== 'app-table' ||
      body.mapping.recordMode !== 'edit' || !object(question) ||
      !Array.isArray(question.questions) || question.questions.length !== 1 ||
      question.questions[0]?.header !== 'AE_EDIT'
    ) {
      throw new CliValidationError('Invalid edit confirmation. Check the current target before continuing.');
    }
    return { preview: true, pageId, version, recordEditQuestion: question };
  }
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < sentVersion ||
    (result.pageId !== undefined && result.pageId !== pageId)
  ) {
    throw new CliValidationError(
      'The source operation has no matching page version receipt. Read the current page before another write.',
    );
  }
  let confirmedAction: PageAction = action;
  if (
    action === 'refreshed' &&
    typeof result.failedSourceCount === 'number' &&
    result.failedSourceCount > 0
  ) {
    confirmedAction =
      typeof result.successfulSourceCount === 'number' && result.successfulSourceCount > 0
        ? 'refresh-partial'
        : 'refresh-failed';
  }
  const pages = [{ pageId, version, action: confirmedAction }];
  return {
    ...result,
    sentVersion,
    ...pinned?.advance({ pageId, version }),
    pageReceipt: pageReceipt(target.agentSpaceId, pages, result.requestId),
  };
}
