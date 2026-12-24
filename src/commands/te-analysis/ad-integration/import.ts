import { uploadInputFileBytes } from '../../../core/capability-api.js';
import { resolveGatewayDomain } from '../../../core/capability-routing.js';
import { readOutputMetadata, unwrapOutputData, withOutputMetadata } from '../../../framework/output.js';
import type { Command } from '../../../framework/types.js';
import {
  createAnalysisCapabilityCommand, invalidResponse, readConfigFile, record, transferProject, transferProjectFlag, validId,
} from './shared.js';

function receipt(result: unknown, preview: boolean) {
  const { total, items } = record(result);
  if (!Array.isArray(items) || !items.length || total !== items.length) throw invalidResponse();
  return {
    total,
    items: items.map(item => {
      const { id, original_display_name, display_name, config_disabled, requires_oauth } = record(item);
      if (typeof original_display_name !== 'string' || typeof display_name !== 'string'
        || config_disabled !== true || typeof requires_oauth !== 'boolean'
        || (!preview && !validId(id))) throw invalidResponse();
      return { ...(!preview && { id }), original_display_name, display_name, config_disabled, requires_oauth };
    }),
  };
}

const command = createAnalysisCapabilityCommand({
  resource: 'ad-integration',
  command: 'import',
  capabilityId: 'analysis.ad_integration.import',
  description: 'Create all plans from a version 1 JSON file as new disabled plans. Each submission creates a new batch.',
  helpText: 'All modes upload a temporary file. Use --dry-run to preview names. Check credentials and OAuth before enabling plans.',
  flags: [
    transferProjectFlag,
    { name: 'input-file', type: 'string', required: true, sensitive: true, desc: 'UTF-8 version 1 JSON plan file up to 10 MiB.' },
  ],
  risk: 'write',
  buildInput: transferProject,
  prepareInput: async (ctx, input) => {
    const bytes = await readConfigFile(ctx.str('input-file'));
    const upload = await uploadInputFileBytes(ctx.host(), resolveGatewayDomain('analysis'), ctx.num('project-id'),
      'analysis.ad_integration.json', bytes, 'thirdparty-config.json', 'application/json');
    const id = upload?.input_file_id;
    if (typeof id !== 'string' || !/^ifile_[0-9a-f]{32}$/.test(id)) throw invalidResponse();
    return { ...input, input_file_id: id };
  },
  postProcess: result => receipt(result, false),
});

export const analysisAdIntegrationImport: Command = {
  ...command,
  async dryRun(ctx) {
    const preview = await command.dryRun!(ctx);
    const data = record(unwrapOutputData(preview));
    return withOutputMetadata(receipt(data.normalized_input, true), readOutputMetadata(preview));
  },
};
