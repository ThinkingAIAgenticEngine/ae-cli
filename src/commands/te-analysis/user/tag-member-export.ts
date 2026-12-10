import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { CliValidationError } from '../../../core/errors.js';
import { parseJsonRequest } from '../../../core/json-utils.js';
import type { RuntimeContext } from '../../../framework/types.js';

const MAX_JSON_BYTES = 1024 * 1024;

function provided(ctx: RuntimeContext, name: string): boolean {
  return ctx.has?.(name) ?? ctx.str(name) !== '';
}

function readJsonFlag(ctx: RuntimeContext, name: string): unknown {
  let text = ctx.str(name);
  if (text.startsWith('@')) {
    let file: number | undefined;
    try {
      file = openSync(text.slice(1), constants.O_RDONLY | constants.O_NONBLOCK);
      const info = fstatSync(file);
      if (!info.isFile() || info.size > MAX_JSON_BYTES) {
        throw new CliValidationError(`--${name} requires a regular JSON file of at most 1 MiB.`);
      }
      const bytes = Buffer.alloc(MAX_JSON_BYTES + 1);
      let count = 0;
      let read: number;
      while (count < bytes.length && (read = readSync(file, bytes, count, bytes.length - count, null)) > 0) {
        count += read;
      }
      if (count > MAX_JSON_BYTES) throw new CliValidationError(`--${name} JSON must not exceed 1 MiB.`);
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count));
      } catch {
        throw new CliValidationError(`--${name} JSON file must contain valid UTF-8.`);
      }
    } catch (error) {
      if (error instanceof CliValidationError) throw error;
      throw new CliValidationError(`Unable to read the JSON file for --${name}.`, {
        hint: 'Pass @<path> for an existing readable regular file.',
      });
    } finally {
      if (file !== undefined) closeSync(file);
    }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_JSON_BYTES) {
    throw new CliValidationError(`--${name} JSON must not exceed 1 MiB.`);
  }
  try {
    return parseJsonRequest(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    if (/forbidden (?:prototype|constructor) property/.test(String((error as { message?: unknown })?.message ?? ''))) {
      throw new CliValidationError(`--${name} contains an unsupported JSON object key.`, {
        code: 'UNSUPPORTED_JSON_KEY',
        hint: 'JSON object keys "__proto__" and "constructor" are rejected; no filter is removed or submitted.',
      });
    }
    throw new CliValidationError(`--${name} must be valid JSON.`, {
      hint: 'Pass inline JSON or @<path> to a UTF-8 JSON file.',
    });
  }
}

export function tagMemberExportSelection(ctx: RuntimeContext): Record<string, unknown> {
  const single = provided(ctx, 'tag-name');
  const batch = provided(ctx, 'tag-names');
  if (single === batch) {
    throw new CliValidationError('Pass exactly one of --tag-name or --tag-names.');
  }
  if (single && provided(ctx, 'tag-filters')) {
    throw new CliValidationError('--tag-filters requires --tag-names; it is not supported with --tag-name.');
  }
  const tagName = ctx.str('tag-name');
  let tagNames: string[];
  if (single) {
    if (!tagName.trim()) throw new CliValidationError('--tag-name must not be blank.');
    tagNames = [tagName];
  } else {
    validateBatchOptions(ctx);
    const values = readJsonFlag(ctx, 'tag-names');
    if (!Array.isArray(values) || values.length === 0
      || values.some((value) => typeof value !== 'string' || !value.trim())) {
      throw new CliValidationError('--tag-names must be a non-empty JSON array of non-blank tag_name strings.');
    }
    tagNames = [...new Set(values)];
  }
  const selection: Record<string, unknown> = single ? { tag_name: tagName } : { tag_names: tagNames };
  if (provided(ctx, 'tag-filters')) {
    const filters = readJsonFlag(ctx, 'tag-filters');
    if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
      throw new CliValidationError('--tag-filters must be a JSON object keyed by selected tag_name values.');
    }
    for (const [name, filter] of Object.entries(filters)) {
      if (!tagNames.includes(name)) {
        throw new CliValidationError('--tag-filters contains a tag_name that was not selected.');
      }
      if (!filter || typeof filter !== 'object' || Array.isArray(filter) || Object.keys(filter).length === 0) {
        throw new CliValidationError('Each --tag-filters value must be a non-empty filter object.');
      }
    }
    selection.tag_filters = filters;
  }
  return selection;
}

function validateBatchOptions(ctx: RuntimeContext): void {
  if (provided(ctx, 'snapshot-date')) {
    const value = ctx.str('snapshot-date');
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== value) {
      throw new CliValidationError('--snapshot-date must be a valid yyyy-MM-dd date when provided for a batch export.');
    }
  }
  if (provided(ctx, 'property-names')) {
    let names: unknown;
    try { names = parseJsonRequest(ctx.str('property-names')); }
    catch { throw new CliValidationError('--property-names must be a JSON array of user property names.'); }
    if (!Array.isArray(names) || names.length > 50
      || names.some((name) => typeof name !== 'string' || !name.trim())) {
      throw new CliValidationError('--property-names must be a JSON array of at most 50 non-blank user property names.');
    }
  }
}
