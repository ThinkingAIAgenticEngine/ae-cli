import {
  analysisDataRunRoutingHelp,
  createAnalysisCapabilityCommand,
  syncTimeoutSecondsFlag,
  validateClusterQueryRouting,
} from '../capability-shared.js';
import {
  adhocRunFlags,
  adhocRunInput,
} from './shared.js';

export const adhocRun = createAnalysisCapabilityCommand({
  resource: 'adhoc',
  command: 'run',
  capabilityId: 'analysis.adhoc.run',
  description: `Run one unified ad-hoc analysis from an AI-facing model definition. Supports 13 AI-facing models: 10 common models plus 3 scenario models. Tags and cohorts/clusters are separate capabilities, not ad-hoc model_type values. Returns query_context_id for Redis-backed query follow-ups. ${analysisDataRunRoutingHelp}`,
  flags: [
    ...adhocRunFlags,
    syncTimeoutSecondsFlag,
  ],
  risk: 'read',
  validate: validateClusterQueryRouting,
  intentConsistency: { definitionFlag: 'definition', modelTypeFlag: 'model-type' },
  buildInput: adhocRunInput,
  postProcess: (result) => {
    if (!result || typeof result !== 'object' || !('effective_zone_offset' in result)) return result;
    const offset = result.effective_zone_offset;
    let label = 'Unknown';
    if (offset === 99) label = 'Stored local time (no conversion)';
    else if (typeof offset === 'number' && Number.isInteger(offset) && offset >= -12 && offset <= 14) {
      label = 'UTC' + (offset < 0 ? '-' : '+') + String(Math.abs(offset)).padStart(2, '0') + ':00';
    }
    return { ...result, effective_zone_label: label };
  },
});
