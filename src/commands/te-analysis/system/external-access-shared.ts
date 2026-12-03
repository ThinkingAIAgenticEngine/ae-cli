import { CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';

const MAX_BATCH_MEMBERS = 200;
export const MAX_INT32 = 2147483647;
export const ZONED_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const companyIdFlag: Flag = {
  name: 'company-id', type: 'number', required: true, min: 1, max: MAX_INT32, desc: 'Company ID.',
};

export const openIdsFlag: Flag = {
  name: 'open-ids', type: 'json', required: true, desc: 'JSON array of 1 to 200 company member open IDs.',
};

export const expiryFlag: Flag = {
  name: 'expires-at', type: 'string', required: true, desc: 'Expiration timestamp with an explicit ISO-8601 timezone.',
};

export function companyId(ctx: RuntimeContext): number {
  const value = ctx.num('company-id');
  if (!Number.isInteger(value) || value < 1 || value > MAX_INT32) {
    throw new CliValidationError('--company-id must be a positive company ID.');
  }
  return value;
}

export function memberOpenIds(ctx: RuntimeContext): string[] {
  const ids: unknown = ctx.json('open-ids');
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BATCH_MEMBERS
      || !ids.every((id): id is string => typeof id === 'string' && id.trim().length > 0)) {
    throw new CliValidationError('--open-ids must be a JSON array of 1 to 200 nonblank member open IDs.');
  }
  return [...new Set(ids.map(id => id.trim()))];
}

export function tokenExpiry(ctx: RuntimeContext): string {
  const expiry = ctx.str('expires-at');
  if (!ZONED_TIMESTAMP.test(expiry) || !Number.isFinite(Date.parse(expiry))
      || !new Date(`${expiry.slice(0, 10)}T00:00:00Z`).toISOString().startsWith(expiry.slice(0, 10))) {
    throw new CliValidationError('--expires-at must be an ISO-8601 timestamp with an explicit timezone.');
  }
  return expiry;
}

export function tokenBatchSelection(ctx: RuntimeContext) {
  return { open_ids: memberOpenIds(ctx), expires_at: tokenExpiry(ctx) };
}

export function responseRecord(result: unknown, invalidResponse: () => Error): Record<string, unknown> {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) throw invalidResponse();
  return result as Record<string, unknown>;
}

export function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function tokenBatchSummary(result: unknown, invalidResponse: () => Error) {
  const { items, generated_count, skipped_count, failed_count } = responseRecord(result, invalidResponse);
  if (!Array.isArray(items) || ![generated_count, skipped_count, failed_count].every(isNonnegativeInteger)) {
    throw invalidResponse();
  }
  const summaries = items.map(value => {
    const { open_id, status, expires_at, code } = responseRecord(value, invalidResponse);
    if (typeof open_id !== 'string' || (status !== 'generated' && status !== 'skipped' && status !== 'failed')) {
      throw invalidResponse();
    }
    return {
      open_id,
      status,
      ...(typeof expires_at === 'string' && ZONED_TIMESTAMP.test(expires_at) ? { expires_at } : {}),
      ...(typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(code) ? { code } : {}),
    };
  });
  return { items: summaries, generated_count, skipped_count, failed_count };
}
