import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { CliApiError, CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { createAnalysisCapabilityCommand, projectIdFlag } from '../capability-shared.js';

export { createAnalysisCapabilityCommand, projectIdFlag };

export const idFlag: Flag = {
  name: 'id',
  type: 'int64',
  required: true,
  min: 1,
  desc: 'Ad integration plan ID.',
};

export function projectInput(ctx: RuntimeContext): Record<string, unknown> {
  return { project_id: ctx.num('project-id') };
}

export function planInput(ctx: RuntimeContext): Record<string, unknown> {
  return { ...projectInput(ctx), id: ctx.int64('id') };
}

export const transferProjectFlag = { ...projectIdFlag, min: 1, max: 2147483647 };

export function transferProject(ctx: RuntimeContext) {
  const id = ctx.num('project-id');
  if (!Number.isInteger(id) || id < 1 || id > transferProjectFlag.max) {
    throw new CliValidationError('--project-id must be a positive 32-bit integer.');
  }
  return { project_id: id };
}

export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

export function invalidResponse() {
  return new CliApiError('Invalid ad integration response. Check the project before retrying an import.', {
    code: 'INVALID_AD_INTEGRATION_RESPONSE',
  });
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidResponse();
  return value as Record<string, unknown>;
}

export async function readConfigFile(path: string) {
  let bytes: Buffer;
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size || stat.size > 10 * 1024 * 1024) throw new Error();
      const buffer = Buffer.alloc(stat.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stat.size) throw new Error();
      bytes = buffer.subarray(0, offset);
    } finally {
      await file.close();
    }
  } catch {
    throw new CliValidationError('Expected a non-empty, readable regular file up to 10 MiB.');
  }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (data?.version !== 1 || !Array.isArray(data.configs) || !data.configs.length) throw new Error();
    return bytes;
  } catch {
    throw new CliValidationError('Expected UTF-8 JSON with version 1 and a non-empty configs array.');
  }
}
