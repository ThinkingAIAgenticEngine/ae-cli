import type { OutputFormat, OutputEnvelope } from './types.js';
import { logger } from '../core/logger.js';
import { getPendingHostCompatNotice, getPendingUpdateNotice } from '../core/compat-check.js';
import { redactExternalCliToken } from '../core/external-cli-token.js';

const KNOWN_ARRAY_FIELDS = [
  'items', 'events', 'reports', 'dashboards', 'tags', 'clusters',
  'flows', 'tasks', 'channels', 'nodes', 'members', 'records',
  'entities', 'metrics', 'tables', 'columns', 'properties',
];

const OUTPUT_METADATA = Symbol('ae-cli-output-metadata');

interface OutputWithMetadata {
  [OUTPUT_METADATA]: true;
  data: any;
  meta: Record<string, unknown>;
}

export function withOutputMetadata(data: any, meta?: Record<string, unknown>): any {
  if (!meta || Object.keys(meta).length === 0) return data;
  if (isOutputWithMetadata(data)) {
    return {
      [OUTPUT_METADATA]: true,
      data: data.data,
      meta: { ...data.meta, ...meta },
    } satisfies OutputWithMetadata;
  }
  return {
    [OUTPUT_METADATA]: true,
    data,
    meta,
  } satisfies OutputWithMetadata;
}

function isOutputWithMetadata(value: any): value is OutputWithMetadata {
  return Boolean(value?.[OUTPUT_METADATA]);
}

/** Return the command payload without the framework-only output metadata wrapper. */
export function unwrapOutputData(value: any): any {
  return isOutputWithMetadata(value) ? value.data : value;
}

/** Return capability response metadata carried by the framework-only output wrapper. */
export function readOutputMetadata(value: any): Record<string, unknown> | undefined {
  return isOutputWithMetadata(value) ? value.meta : undefined;
}

interface ArrayField {
  key?: string;
  rows: any[];
}

function findArrayField(data: any): ArrayField | null {
  if (Array.isArray(data)) return { rows: data };
  if (typeof data !== 'object' || data === null) return null;
  for (const key of KNOWN_ARRAY_FIELDS) {
    if (Array.isArray(data[key])) return { key, rows: data[key] };
  }
  for (const key of Object.keys(data)) {
    if (Array.isArray(data[key])) return { key, rows: data[key] };
  }
  return null;
}

async function formatTable(data: any): Promise<string> {
  const { default: Table } = await import('cli-table3');
  if (Array.isArray(data?.title) && data.title.length > 0 && Array.isArray(data?.rows)) {
    const headers: string[] = data.title.map((value: unknown) => String(value));
    const table = new Table({ head: headers, wordWrap: true });
    for (const row of data.rows) {
      const values = Array.isArray(row) ? row : [row];
      table.push(headers.map((_header: string, index: number) => {
        const value = values[index];
        if (value === undefined || value === null) return '';
        if (typeof value === 'object') return JSON.stringify(value);
        return String(value);
      }));
    }
    return table.toString();
  }
  const arrayField = findArrayField(data);
  if (!arrayField || arrayField.rows.length === 0) {
    return JSON.stringify(data, null, 2);
  }
  const rows = arrayField.rows;
  const allKeys = new Set<string>();
  for (const row of rows) {
    if (typeof row === 'object' && row !== null) {
      Object.keys(row).forEach(k => allKeys.add(k));
    }
  }
  const keys = Array.from(allKeys);
  if (keys.length === 0) return JSON.stringify(rows, null, 2);

  const table = new Table({ head: keys, wordWrap: true });
  for (const row of rows) {
    table.push(keys.map(k => {
      const v = row?.[k];
      if (v === undefined || v === null) return '';
      if (typeof v === 'object') return JSON.stringify(v);
      return String(v);
    }));
  }
  const sections: string[] = [];
  if (arrayField.key && typeof data === 'object' && data !== null) {
    const summaryEntries = Object.entries(data).filter(([key]) => key !== arrayField.key);
    if (summaryEntries.length > 0) {
      const summary = new Table({ head: ['field', 'value'], wordWrap: true });
      for (const [key, value] of summaryEntries) {
        summary.push([key, typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '')]);
      }
      sections.push(summary.toString());
    }
  }
  sections.push(table.toString());
  return sections.join('\n\n');
}

/**
 * Apply a real jq (1.8) expression to command payload data (before output envelope wrapping).
 * Multi-value streams (e.g. `.items[]`) become arrays; a single value is unwrapped.
 */
export async function applyJq(data: any, expr: string): Promise<any> {
  const trimmed = expr.trim();
  if (!trimmed) return data;

  const { JqError, json: jqJson } = await import('jq-wasm');
  let results: unknown[];
  try {
    // Commands with no content (HTTP 204) yield undefined; jq treats that as null input.
    results = await jqJson(data ?? null, trimmed);
  } catch (err: any) {
    const message = err instanceof JqError
      ? err.message
      : (err?.message || String(err));
    const error = new Error(`Invalid --jq expression: ${message}`);
    (error as any).type = 'validation';
    (error as any).code = 'OUTPUT_PROJECTION_FAILED';
    (error as any).hint = 'The command completed. Original data and metadata are preserved in stdout; fix the jq expression locally without executing the command again. --jq applies to the command data before envelope wrapping.';
    throw error;
  }

  if (results.length === 0) return null;
  if (results.length === 1) return results[0];
  return results;
}

export async function formatOutput(data: any, format: OutputFormat, jqExpr?: string): Promise<string> {
  const outputData = isOutputWithMetadata(data) ? data.data : data;
  const meta = isOutputWithMetadata(data) ? data.meta : undefined;
  let processed = outputData;
  if (jqExpr) {
    processed = await applyJq(outputData, jqExpr);
  }
  if (format === 'table') {
    return redactExternalCliToken(await formatTable(processed));
  }
  const hostCompat = getPendingHostCompatNotice();
  const updateNotice = getPendingUpdateNotice();
  const notices = {
    ...(updateNotice ? {} : hostCompat ? { host_compat: hostCompat } : {}),
    ...(updateNotice ? { update: updateNotice } : {}),
  };
  const envelope: OutputEnvelope = {
    ok: true,
    data: processed,
    ...(meta ? { meta } : {}),
    // Soft tip lives only under _notice (not mirrored into meta) to avoid duplicate fields.
    ...(Object.keys(notices).length > 0 ? { _notice: notices } : {}),
  };
  return redactExternalCliToken(JSON.stringify(envelope, null, 2));
}

export function formatError(
  type: OutputEnvelope['error'] extends infer E ? E extends { type: infer T } ? T : never : never,
  message: string,
  hint?: string,
  code?: string | number,
  meta?: Record<string, unknown>,
  details?: unknown,
): string {
  const envelope: OutputEnvelope = {
    ok: false,
    error: { type, message, hint, code, ...(details === undefined ? {} : { details }) },
    ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
  };
  return redactExternalCliToken(JSON.stringify(envelope, null, 2));
}

export function printError(
  type: import('../core/errors.js').CliErrorType,
  message: string,
  hint?: string,
  code?: string | number,
  meta?: Record<string, unknown>,
  options: { log?: boolean; details?: unknown } = {},
): void {
  const formatted = formatError(type, message, hint, code, meta, options.details);
  process.stderr.write(formatted + '\n');
  if (options.log !== false) {
    logger.error(`[${type}] ${message}${hint ? ' | ' + hint : ''}`);
  }
}

/** Retain only identity and local-output details when a sensitive projection fails. */
function sensitiveRecoveryData(data: any): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  const item: Record<string, unknown> = {};
  if (typeof data?.item?.id === 'string') item.id = data.item.id;
  if (Number.isSafeInteger(data?.item?.contentRevision)) item.contentRevision = data.item.contentRevision;
  if (Object.keys(item).length > 0) safe.item = item;
  if (['markdown', 'text'].includes(data?.contentFormat)) safe.contentFormat = data.contentFormat;
  if (typeof data?.out === 'string') safe.out = data.out;
  return safe;
}

export async function printOutput(data: any, format: OutputFormat, jqExpr?: string, options: { redactErrors?: boolean } = {}): Promise<void> {
  try {
    process.stdout.write(await formatOutput(data, format, jqExpr) + '\n');
  } catch (error: any) {
    if (error?.code === 'OUTPUT_PROJECTION_FAILED') {
      const recoveryData = options.redactErrors ? sensitiveRecoveryData(unwrapOutputData(data)) : unwrapOutputData(data);
      if (options.redactErrors) {
        error.message = 'Invalid --jq expression: output projection failed; source content is omitted from diagnostics.';
        error.hint = recoveryData?.contentFormat === 'text' || recoveryData?.contentFormat === 'markdown'
          ? 'The read completed. Fix --jq and explicitly run read-text again without --out, or inspect the file at data.out if present. This error result excludes source content.'
          : 'Fix --jq and explicitly repeat the same command to see the requested output. Source content is omitted from this error.';
      }
      const recovery = JSON.parse(formatError('validation', error.message, error.hint, error.code,
        options.redactErrors ? undefined : readOutputMetadata(data)));
      await new Promise<void>((resolve, reject) => {
        process.stdout.write(redactExternalCliToken(JSON.stringify({ ...recovery, data: recoveryData }, null, 2)) + '\n',
          (error) => error ? reject(error) : resolve());
      });
    }
    throw error;
  }
}
