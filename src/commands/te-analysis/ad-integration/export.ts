import { lstat } from 'node:fs/promises';
import { extname } from 'node:path';
import { downloadAnalysisArtifact, withInterruptSignal } from '../../../core/analysis-async-artifact.js';
import { CapabilityGatewayError } from '../../../core/capability-api.js';
import { CliValidationError } from '../../../core/errors.js';
import { optionalStringPreserveEmpty } from '../capability-shared.js';
import {
  createAnalysisCapabilityCommand, invalidResponse, record, transferProject, transferProjectFlag, validId,
} from './shared.js';

function selection(raw: string): string[] {
  // Reject fractional and exponent notation before JSON.parse can round a value to an integer.
  if (/\d[.eE]/.test(raw)) {
    throw new CliValidationError('--ids must use decimal integers without fractions or exponents.');
  }
  let ids: unknown;
  try {
    ids = JSON.parse(raw);
  } catch {
    throw new CliValidationError('Invalid JSON for --ids. Provide a non-empty array of plan IDs.');
  }
  if (!Array.isArray(ids) || !ids.length) {
    throw new CliValidationError('--ids must be a non-empty JSON array. Omit it to export all plans.');
  }
  const values = ids.map(id => Number.isSafeInteger(id) ? String(id) : id);
  if (!values.every(validId) || new Set(values).size !== values.length) {
    throw new CliValidationError('--ids must contain distinct positive 64-bit IDs. Quote large IDs.');
  }
  return values;
}

function exists() {
  return new CliValidationError('--output-file already exists. Choose a new path.', { code: 'OUTPUT_ALREADY_EXISTS' });
}

export const analysisAdIntegrationExport = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'export',
  capabilityId: 'analysis.ad_integration.export',
  description: 'Export all or selected ad integration plans as a private JSON file with masked authorization fields.',
  flags: [
    transferProjectFlag,
    { name: 'ids', type: 'json', sensitive: true, desc: 'Distinct plan IDs from list. Omit for all available plans.' },
    { name: 'output-file', type: 'string', required: true, sensitive: true, desc: 'New .json path. Existing files are never replaced.' },
  ],
  risk: 'read',
  buildInput: ctx => {
    if (extname(ctx.str('output-file')).toLowerCase() !== '.json') {
      throw new CliValidationError('--output-file requires a .json extension.');
    }
    const ids = optionalStringPreserveEmpty(ctx, 'ids');
    return { ...transferProject(ctx), ...(ids === undefined ? {} : { ids: selection(ids) }) };
  },
  prepareInput: async (ctx, input) => {
    try {
      await lstat(ctx.str('output-file'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return input;
      throw new CliValidationError('Cannot access --output-file.');
    }
    throw exists();
  },
  postProcess: async (result, input, ctx) => {
    const { total, run_id, artifact_id, run_status, artifact_status } = record(result);
    if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 1
      || typeof run_id !== 'string' || !run_id || typeof artifact_id !== 'string' || !artifact_id
      || run_status !== 'SUCCEEDED' || artifact_status !== 'COMPLETED'
      || (Array.isArray(input.ids) && input.ids.length !== total)) throw invalidResponse();
    const { output_path, bytes } = await withInterruptSignal(signal =>
      downloadAnalysisArtifact(ctx.host(), run_id, artifact_id, ctx.str('output-file'), {
        signal, ensureReady: false, mode: 0o600,
      }), run_id).catch(error => {
      if (error instanceof CapabilityGatewayError && error.code === 'OUTPUT_ALREADY_EXISTS') throw exists();
      throw error;
    });
    return { total, output_path, bytes, run_id, artifact_id, run_status, artifact_status };
  },
});
