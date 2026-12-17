import { getInteractiveViewMaxBytes, parseInteractiveView } from '../../../generated/a2ui-validator.js';

import provenance from '../../../generated/a2ui-validator.source.json' with { type: 'json' };
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { preparePageDefinition } from '../page/progressive.js';
import { readPageJson, requirePageUi } from '../page/shared.js';
import { invalidViewError } from './validation-error.js';
export { invalidViewError };
function validate(ctx: RuntimeContext) {
  const input = requirePageUi(readPageJson(ctx, 'ui'));
  const parsed = preparePageDefinition(input)?.parsed ?? parseInteractiveView(input);
  if (!parsed.ok) throw invalidViewError(`The A2UI view is ${parsed.reason}.`, parsed);
  return {
    valid: true,
    evidenceChecked: false,
    schemaVersion: 3,
    warnings: [...(parsed.warnings ?? [])],
    validatorSource: { sha256: provenance.sha256 },
    report: parsed.view,
  };
}
export const validateWorkspaceView: Command = {
  service: 'workspace',
  resource: 'view',
  command: 'validate',
  description: 'Validate raw A2UI v3 JSON or an ae-ui-stream block locally, without network, credentials, or a workspace',
  usesAeHost: false,
  sensitiveOutput: true,
  risk: 'read',
  flags: [
    {
      name: 'ui',
      type: 'string',
      desc: `Regular UTF-8 JSON file or ae-ui-stream JSONL file, optionally prefixed with @; maximum ${getInteractiveViewMaxBytes()} bytes`,
    },
    { name: 'stdin', type: 'boolean', desc: 'Read bounded UTF-8 JSON or ae-ui-stream JSONL from stdin instead of --ui' },
  ],
  validate: (ctx) => {
    validate(ctx);
  },
  dryRun: async (ctx) => validate(ctx),
  execute: async (ctx) => validate(ctx),
};
