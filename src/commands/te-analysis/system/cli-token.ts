import { generateKeyPairSync, privateDecrypt, type KeyObject } from 'node:crypto';
import { resolve } from 'node:path';
import { CliApiError, CliValidationError } from '../../../core/errors.js';
import { createAnalysisCapabilityCommand } from '../capability-shared.js';
import { companyId, companyIdFlag, responseRecord, ZONED_TIMESTAMP } from './external-access-shared.js';
import { requireNewOutput, writeToken } from './private-token-output.js';

const DELIVERY_KEY_BITS = 2048;

// Keep each private key off the wire and scoped to its own execute request.
const deliveryKeys = new WeakMap<object, KeyObject>();

function invalidResponse() {
  return new CliApiError('Invalid member CLI token response.', { code: 'INVALID_MEMBER_CLI_TOKEN_RESPONSE' });
}

export const memberCliTokenGet = createAnalysisCapabilityCommand({
  resource: 'system cli-token',
  command: 'get',
  capabilityId: 'system.cli_token.get',
  description: 'Check the CLI token of one company member. Requires Manage External Access.',
  helpText: 'Use exactly one member identifier. Only --output saves the active credential. This operation never issues or renews a member token.',
  risk: 'read',
  flags: [
    companyIdFlag,
    { name: 'open-id', type: 'string', desc: 'Unique AE member open ID.' },
    { name: 'login-name', type: 'string', desc: 'Exact login name in the authenticated company.' },
    { name: 'output', type: 'string', sensitive: true, desc: 'New private JSON file for --cli-token-file.' },
  ],
  buildInput(ctx) {
    const openId = ctx.str('open-id').trim();
    const login = ctx.str('login-name').trim();
    if (!!openId === !!login || (ctx.has?.('open-id') && ctx.has?.('login-name'))) {
      throw new CliValidationError('Supply exactly one of --open-id and --login-name.');
    }
    if ((ctx.has?.('output') || ctx.str('output')) && !ctx.str('output').trim()) {
      throw new CliValidationError('--output must be a nonblank local file path.');
    }
    return { company_id: companyId(ctx), ...(openId ? { open_id: openId } : { login_name: login }) };
  },
  async prepareExecuteInput(ctx, input) {
    const file = ctx.str('output');
    if (!file) return input;
    await requireNewOutput(resolve(file), 'CLI');
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: DELIVERY_KEY_BITS });
    const request = {
      ...input, reveal: true,
      delivery_public_key: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    };
    deliveryKeys.set(request, privateKey);
    return request;
  },
  async postProcess(result, input, ctx) {
    const key = deliveryKeys.get(input);
    deliveryKeys.delete(input);
    const { company_id, open_id, status, expires_at, suggested_expires_at, encrypted_credential } =
      responseRecord(result, invalidResponse);
    if (company_id !== input.company_id || typeof open_id !== 'string' || !open_id.trim()
      || (input.open_id !== undefined && open_id !== input.open_id)) throw invalidResponse();
    const summary = { company_id, open_id, status };
    if (status === 'not_generated' || status === 'expired') {
      if (typeof suggested_expires_at !== 'string' || !ZONED_TIMESTAMP.test(suggested_expires_at)) throw invalidResponse();
      return { ...summary, suggested_expires_at };
    }
    if (status !== 'active' || (expires_at != null && (typeof expires_at !== 'string' || !ZONED_TIMESTAMP.test(expires_at)))) {
      throw invalidResponse();
    }
    const active = { ...summary, ...(expires_at == null ? {} : { expires_at }) };
    if (input.reveal !== true) return active;
    if (!key || typeof encrypted_credential !== 'string') throw invalidResponse();
    const ciphertext = Buffer.from(encrypted_credential, 'base64');
    if (ciphertext.length !== DELIVERY_KEY_BITS / 8 || ciphertext.toString('base64') !== encrypted_credential) {
      throw invalidResponse();
    }
    let token: string;
    try {
      token = privateDecrypt({ key, oaepHash: 'sha256' }, ciphertext).toString('utf8');
    } catch {
      throw invalidResponse();
    }
    if (!/^cli_[!-~]+$/.test(token)) throw invalidResponse();
    const outputFile = resolve(ctx.str('output'));
    await writeToken(outputFile, JSON.stringify({ url: ctx.host(), token }), 'CLI');
    return { ...active, output_file: outputFile };
  },
});
