import { CliValidationError, PermissionError } from '../../core/errors.js';
import { TeAgentApiError } from '../../core/te-agent-client.js';
import type { Command, Flag } from '../../framework/types.js';
import { queryPath, targetCall, targetDryRun } from './shared.js';
import { workspaceTargetFlags } from './target.js';

const keyFlag: Flag = {
  name: 'key', type: 'string', required: true, pattern: '^[A-Z][A-Z0-9_]{0,63}$',
  desc: 'Published script secret key, e.g. A2UI_CALLBACK_TOKEN',
};

type Summary = { key: string; description: string | null; updatedBy: string; updatedAt: string };
function summary({ key, description, updatedBy, updatedAt }: Summary): Summary {
  return { key, description, updatedBy, updatedAt };
}

function sanitizeSecretText(text: string | undefined, secret: string): string | undefined {
  if (!text) return undefined;
  const trimmed = secret.trim();
  if (text.includes(secret) || (trimmed && text.includes(trimmed))) {
    return undefined;
  }
  return text;
}

async function readSecret(): Promise<string> {
  if (process.stdin.isTTY) throw new CliValidationError('Pipe the secret value to stdin.');
  const maxBytes = 16384;
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBytes) throw new CliValidationError('Secret exceeds the 16384-byte limit.');
    chunks.push(buffer);
  }
  if (!bytes) throw new CliValidationError('Secret input is empty.');
  let value: string;
  try {
    value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new CliValidationError('Secret input must be UTF-8.');
  }
  if (Buffer.byteLength(JSON.stringify(value)) > maxBytes)
    throw new CliValidationError('JSON-encoded secret exceeds the 16384-byte limit.');
  return value;
}

export const listWorkspaceSecrets: Command = {
  service: 'workspace', resource: 'secret', command: 'list', risk: 'read', sensitiveOutput: true,
  description: 'List secret metadata in the authorized workspace', flags: workspaceTargetFlags,
  dryRun: ctx => targetDryRun(ctx, 'GET', '/secrets'),
  execute: async ctx => {
    const { items } = await targetCall<{ items: Summary[] }>(ctx, 'GET', '/secrets');
    return { items: items.map(summary) };
  },
};

export const setWorkspaceSecret: Command = {
  service: 'workspace', resource: 'secret', command: 'set', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Create or rotate a workspace secret from piped UTF-8 input',
  flags: [...workspaceTargetFlags, keyFlag, { name: 'description', type: 'string', maxLength: 255, desc: 'Optional public description' }],
  dryRun: ctx => targetDryRun(ctx, 'PUT', '/secrets', {
    key: ctx.str('key'), value: '[redacted]', ...(ctx.has?.('description') && { description: ctx.str('description') }),
  }),
  execute: async ctx => {
    const value = await readSecret();
    try {
      const { secret } = await targetCall<{ secret: Summary }>(ctx, 'PUT', '/secrets', {
        key: ctx.str('key'), value, ...(ctx.has?.('description') && { description: ctx.str('description') }),
      });
      return { secret: summary(secret) };
    } catch (error) {
      // Clear body and sanitize server message/hint to prevent proxy or server secret reflection.
      if (error instanceof PermissionError)
        throw new PermissionError('Workspace secret was not saved. Owner or admin access is required.', error.code);
      if (error instanceof TeAgentApiError) {
        const safeMessage = sanitizeSecretText(error.message, value)?.trim() || 'Workspace secret was not saved.';
        const safeHint = sanitizeSecretText(error.hint, value)?.trim();
        throw new TeAgentApiError(safeMessage, error.status, error.code, undefined, error.errorType, safeHint);
      }
      throw new Error('Workspace secret was not saved.');
    }
  },
};

export const deleteWorkspaceSecret: Command = {
  service: 'workspace', resource: 'secret', command: 'delete', risk: 'high-risk-write', sensitiveOutput: true,
  description: 'Delete the named workspace secret', flags: [...workspaceTargetFlags, keyFlag],
  dryRun: ctx => targetDryRun(ctx, 'DELETE', queryPath('/secrets', { key: ctx.str('key') })),
  execute: async ctx => {
    const { key, deleted } = await targetCall<{ key: string; deleted: boolean }>(
      ctx, 'DELETE', queryPath('/secrets', { key: ctx.str('key') }),
    );
    return { key, deleted };
  },
};
