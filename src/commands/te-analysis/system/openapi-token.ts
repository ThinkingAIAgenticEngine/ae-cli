import { resolve } from 'node:path';
import { CliApiError, CliValidationError } from '../../../core/errors.js';
import { requireNewOutput, writeToken } from './private-token-output.js';
import { createAnalysisCapabilityCommand } from '../capability-shared.js';
import {
  companyId, companyIdFlag, expiryFlag, openIdsFlag, responseRecord, tokenBatchSelection, tokenBatchSummary, ZONED_TIMESTAMP,
} from './external-access-shared.js';

function invalidTokenResponse() {
  return new CliApiError('Invalid OpenAPI token response from the server.', { code: 'INVALID_OPENAPI_TOKEN_RESPONSE' });
}

export const systemOpenApiTokenCommands = [
  createAnalysisCapabilityCommand({
    resource: 'system openapi-token',
    command: 'batch-generate',
    capabilityId: 'system.openapi_token.batch_generate',
    description: 'Generate OpenAPI tokens for selected company members and report per-member results.',
    helpText: 'Discover member open IDs with system member list. Use --dry-run to review the batch and --yes for explicit non-interactive confirmation.',
    flags: [companyIdFlag, openIdsFlag, expiryFlag],
    risk: 'high-risk-write',
    buildInput: ctx => ({ company_id: companyId(ctx), ...tokenBatchSelection(ctx) }),
    prepareExecuteInput: (_ctx, input) => ({ ...input, yes: true }),
    postProcess: result => tokenBatchSummary(result, invalidTokenResponse),
  }),
  createAnalysisCapabilityCommand({
    resource: 'system openapi-token',
    command: 'get',
    capabilityId: 'system.openapi_token.get',
    description: 'Get personal OpenAPI token status and expiration for the current account.',
    helpText: 'Supply --output to save an active token to a new private local file. The output envelope contains status and file metadata.',
    flags: [
      { name: 'output', type: 'string', sensitive: true, desc: 'Save an active token to this new private local file.' },
    ],
    risk: 'read',
    buildInput: ctx => {
      const file = ctx.str('output');
      if ((ctx.has?.('output') || file) && !file.trim()) {
        throw new CliValidationError('--output must be a nonblank local file path.');
      }
      return {};
    },
    prepareExecuteInput: async (ctx, input) => {
      const file = ctx.str('output');
      if (!file) return input;
      await requireNewOutput(resolve(file), 'OpenAPI');
      return { ...input, reveal: true };
    },
    postProcess: async (result, input, ctx) => {
      const { status, expires_at, token } = responseRecord(result, invalidTokenResponse);
      if (status !== 'active' && status !== 'expired' && status !== 'not_generated' && status !== 'disabled') {
        throw invalidTokenResponse();
      }
      const summary = {
        status,
        ...(typeof expires_at === 'string' && ZONED_TIMESTAMP.test(expires_at) ? { expires_at } : {}),
      };
      if (input.reveal !== true || status !== 'active') return summary;
      if (typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) throw invalidTokenResponse();
      const outputFile = resolve(ctx.str('output'));
      await writeToken(outputFile, token, 'OpenAPI');
      return { ...summary, output_file: outputFile };
    },
  }),
];
