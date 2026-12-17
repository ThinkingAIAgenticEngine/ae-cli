import { isDeepStrictEqual } from 'node:util';
import { CliValidationError, PermissionError } from '../../../core/errors.js';
import { evidenceId, evidenceRequestId, label, object, only, validateEvidenceInput } from './evidence-input.js';
import { readExternalCliToken } from '../../../core/external-cli-token.js';
import { logger } from '../../../core/logger.js';
import { TeAgentApiError } from '../../../core/te-agent-client.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { postWorkspaceApi } from '../client.js';
import { WORKSPACE_SERVICE } from '../shared.js';
import { workspaceResourcePath } from '../target.js';
import { pageTargetDryRun, pageTargetFlags, readPageRequest, resolvePageTarget } from './shared.js';

const apiPath = '/pages/read-evidence';
const requestIdRegex = /^[A-Za-z0-9_-]{1,96}$/;

export const READ_EVIDENCE_ATTEMPT_TIMEOUT_MS = 65_000;
export const READ_EVIDENCE_TOTAL_BUDGET_MS = 180_000;
const DEFAULT_RETRY_AFTER_MS = 1_000;
const MIN_RETRY_AFTER_MS = 50;
const MAX_RETRY_AFTER_MS = 10_000;

const generatedRequestIds = new WeakMap<RuntimeContext, string>();

function parseQueryPayload(ctx: RuntimeContext): Record<string, unknown> {
  const raw = readPageRequest(ctx, 'query');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CliValidationError('--query must contain a JSON object.');
  }
  const { preview, ...payload } = raw as Record<string, unknown>;
  validateEvidenceInput(payload);
  if (preview !== undefined) {
    if (
      !object(preview) ||
      !only(preview, ['title', 'tableTitle', 'columns']) ||
      !label(preview.title) ||
      !label(preview.tableTitle)
    ) {
      throw new CliValidationError('preview requires title and tableTitle, each 1 to 120 characters.');
    }
    if (preview.columns !== undefined) {
      const { columns } = preview;
      const dataset = payload.dataset;
      const keys = new Set(object(dataset) && Array.isArray(dataset.columns)
        ? dataset.columns.filter(object).map((c) => c.key) : []);
      if (!Array.isArray(columns) || !columns.length || new Set(columns).size !== columns.length ||
          columns.some((key) => typeof key !== 'string' || !keys.has(key))) {
        throw new CliValidationError('preview.columns must list distinct keys from this dataset.');
      }
    }
    // A local CLI has no native chat preview. Its read still returns the same signed table.
    if (readExternalCliToken()?.taskContext) payload.preview = preview;
  }
  if (payload.reuse !== undefined) payload.reuseOnly = true;
  if (payload.reuseOnly === true && !payload.reuse) {
    throw new CliValidationError('reuseOnly requires an original reuse receipt.');
  }
  if (payload.requestId !== undefined) {
    if (payload.reuseOnly === true) {
      throw new CliValidationError('requestId cannot be combined with reuseOnly.');
    }
    if (typeof payload.requestId !== 'string' || !requestIdRegex.test(payload.requestId)) {
      throw new CliValidationError('query.requestId must match ^[A-Za-z0-9_-]{1,96}$.');
    }
  }
  return payload;
}

function buildQueryWithRequestId(ctx: RuntimeContext): Record<string, unknown> {
  const payload = parseQueryPayload(ctx);
  if (payload.reuseOnly === true || typeof payload.requestId === 'string') {
    return payload;
  }
  let requestId = generatedRequestIds.get(ctx);
  if (!requestId) {
    requestId = evidenceRequestId(payload);
    generatedRequestIds.set(ctx, requestId);
  }
  return { ...payload, requestId };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type ReadEvidencePollOptions = {
  attemptTimeoutMs?: number;
  totalBudgetMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
};

export async function executeReadPageEvidence(
  ctx: RuntimeContext,
  options: ReadEvidencePollOptions = {},
): Promise<Record<string, unknown>> {
  const payload = buildQueryWithRequestId(ctx);
  const target = await resolvePageTarget(ctx);
  return pollReadEvidence(ctx, workspaceResourcePath(target.agentSpaceId, apiPath), payload, options);
}

// A 202, lost connection, pending read or gateway failure is not a failed
// business read. Reconnecting must not silently submit the query twice.
export function readUnconfirmed(status: number, code?: string) {
  return status === 0 || status === 408 || status >= 500 || code === 'WORKSPACE_PAGE_READ_UNCONFIRMED';
}

export function retryHint(status: number, code?: string): string {
  if (code === 'WORKSPACE_WEB_EVIDENCE_MISMATCH')
    return 'Do not repeat this extraction. Use an exact excerpt or a different verified source on the same page.';
  if (status === 401 || status === 403)
    return 'Stop until access is granted. Verify the original read before retrying.';
  if (!readUnconfirmed(status, code))
    return 'Correct the rejected read first. For an explicit retry of this dataset use a new requestId in read-evidence.';
  return 'Status is unconfirmed. Keep the same query and the same requestId to check this read.';
}

function withRequestId(error: unknown, requestId: string | undefined) {
  if (!requestId || !(error instanceof TeAgentApiError || error instanceof PermissionError)) return error;
  const details = { ...(object(error.details) && error.details), requestId };
  if (error instanceof PermissionError) {
    return new PermissionError(error.message, error.code, error.hint, details, error.meta);
  }
  const hint = [error.hint, retryHint(error.status, error.code)].filter(Boolean).join(' ');
  return new TeAgentApiError(error.message, error.status, error.code, error.body, error.errorType, hint, details);
}

function completeRead(payload: Record<string, unknown>, value: unknown) {
  const id = object(payload.dataset) ? payload.dataset.id : undefined;
  if (
    typeof id !== 'string' ||
    !object(value) ||
    value.complete !== true ||
    !object(value.dataset) ||
    value.dataset.id !== id ||
    !Array.isArray(value.dataset.rows) ||
    !object(value.source) ||
    value.source.kind !== 'query' ||
    !evidenceId(value.source.queryId) ||
    !object(value.source.reading) || value.source.reading.complete !== true ||
    !Array.isArray(value.source.datasetIds) ||
    value.source.datasetIds.length !== 1 ||
    value.source.datasetIds[0] !== id
  )
    throw new CliValidationError('Missing complete signed original dataset and source for ' + id);
  if (value.source.reading.rows !== value.dataset.rows.length) {
    throw new CliValidationError('The returned dataset is shorter or longer than its signed source for ' + id);
  }
  return { ...value, dataset: value.dataset, source: value.source };
}

export async function pollReadEvidence(
  ctx: RuntimeContext,
  path: string,
  payload: Record<string, unknown>,
  options: ReadEvidencePollOptions = {},
) {
  const attemptTimeoutMs = options.attemptTimeoutMs ?? READ_EVIDENCE_ATTEMPT_TIMEOUT_MS;
  const totalBudgetMs = options.totalBudgetMs ?? READ_EVIDENCE_TOTAL_BUDGET_MS;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? sleep;
  const deadline = now() + totalBudgetMs;
  const requestId = typeof payload.requestId === 'string' ? payload.requestId : undefined;

  while (true) {
    const remainingMs = deadline - now();
    if (remainingMs <= 0) break;
    const perCallTimeout = Math.max(1, Math.min(attemptTimeoutMs, remainingMs));
    try {
      const result = await postWorkspaceApi<Record<string, unknown>>(ctx, path, payload, perCallTimeout);
      if (result && typeof result === 'object' && result.state === 'running') {
        if (result.requestId !== undefined && result.requestId !== requestId)
          throw new CliValidationError('Pending read returned a different request ID.');
        const afterCallRemaining = deadline - now();
        if (afterCallRemaining <= 0) break;
        const rawRetry =
          typeof result.retryAfterMs === 'number' && Number.isFinite(result.retryAfterMs)
            ? Math.trunc(result.retryAfterMs)
            : DEFAULT_RETRY_AFTER_MS;
        const clampedRetry = Math.min(
          Math.max(MIN_RETRY_AFTER_MS, rawRetry),
          MAX_RETRY_AFTER_MS,
          afterCallRemaining,
        );
        logger.info(
          `read-evidence polling in-progress operation (requestId=${requestId ?? 'reuse'}, retryAfterMs=${clampedRetry})`,
        );
        await wait(clampedRetry);
        continue;
      }
      if (payload.reuseOnly === true) {
        // Inline JSON is parsed losslessly into null-prototype objects. Compare
        // its values with the server's JSON without relaxing type or key checks.
        const original = structuredClone(payload.reuse);
        if (
          !object(original) ||
          !result ||
          result.complete !== true ||
          result.used !== 'existing' ||
          ['dataset', 'source', 'readAt', 'watermark', 'reuseProof'].some(
            (field) => !isDeepStrictEqual(result[field], original[field]),
          )
        ) {
          throw new CliValidationError('Could not verify the original receipt for this source and period.');
        }
      }
      if (result?.requestId !== undefined && result.requestId !== requestId) {
        throw new CliValidationError('Read returned a different request ID.');
      }
      const recovered = result?.operation === 'recovered';
      if (recovered && (!requestId || result.requestId !== requestId || result.complete !== true)) {
        throw new CliValidationError('A recovered read must be complete and match the original request ID.');
      }
      if (payload.fresh === true && result?.used === 'existing' && !recovered) {
        throw new CliValidationError('A previous result cannot satisfy a fresh read.');
      }
      return completeRead(payload, result);
    } catch (error) {
      if (requestId && error instanceof TeAgentApiError && error.code === 'TIMEOUT' && deadline - now() > 0) {
        const retryWait = Math.min(DEFAULT_RETRY_AFTER_MS, Math.max(1, deadline - now()));
        logger.warn(
          `read-evidence request timed out after ${perCallTimeout}ms; reconnecting with stable requestId=${requestId}`,
        );
        await wait(retryWait);
        continue;
      }
      throw withRequestId(error, requestId);
    }
  }

  throw withRequestId(new TeAgentApiError(
    `Read evidence did not complete within ${totalBudgetMs}ms${requestId ? ` (requestId: ${requestId})` : ''}.`,
    0,
    'TIMEOUT',
  ), requestId);
}

export const readPageEvidence: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'read-evidence',
  description:
    'Read the authorized source once. Return the original dataset and source without creating, binding or scheduling a page.',
  helpText:
    'Supply {mapping,dataset:{id,columns}}. Use app-table for AgentSpace logical tables and warehouse-sql for project tables. Space members query all owners by default. Set ownerScope to current_user only for an explicit request for records owned by the current account. Only when a chat preview is requested, add preview:{title,tableTitle} on each final table with the same title. Optional preview.columns selects visible keys in order without removing data from the signed table. Reuse a signed result with reuse, or omit that receipt and set fresh:true for an explicit new read. Use basedOn:{queryId,fields} for a scoped follow-up, without params, reuse or fresh. Only add includeBase:true when a combined read is allowed. Each request uses only its authorized source. Optional sourceIds must include the current object. Keep requestId when reconnecting. Only after a confirmed failure use a new requestId to retry that dataset.',
  flags: [
    ...pageTargetFlags,
    {
      name: 'query',
      sensitive: true,
      type: 'string',
      desc: 'Local file path for standalone clients. In a controlled task use --query-json.',
    },
    {
      name: 'query-json',
      type: 'json',
      sensitive: true,
      desc: 'Inline authorized read request. Use in controlled tasks. Exclusive with --query.',
    },
  ],
  risk: 'read',
  sensitiveOutput: true,
  validate: (ctx) => {
    parseQueryPayload(ctx);
  },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', apiPath, parseQueryPayload(ctx)),
  execute: (ctx) => executeReadPageEvidence(ctx),
};
