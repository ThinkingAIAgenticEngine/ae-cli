import { readCliAgentContext } from '../../../core/cli-agent-context.js';
import { CliValidationError } from '../../../core/errors.js';
import { createAnalysisCapabilityCommand } from '../capability-shared.js';
import type { RuntimeContext } from '../../../framework/types.js';

export const semanticUsageOutcomes = ['adopted', 'none_relevant', 'no_candidates', 'not_checked'] as const;
const MAX_CANDIDATES = 10000;
const MAX_REFS = 50;
const MAX_REASON = 500;
// Mirrors the Common contract: entry sources carry an ID, backgrounds do not.
const REF_PATTERN = /^((global_personal|project_personal):preference_[1-9][0-9]{0,18}|project_entry:semantic_[1-9][0-9]{0,18}|project_background|company_background)$/;

export function analysisSemanticUsageInput(ctx: RuntimeContext): Record<string, unknown> {
  const context = readCliAgentContext({ allowWorkspaceFile: false });
  for (const key of ['agent_session_id', 'agent_turn_id']) {
    if (!context[key]?.trim()) {
      throw new CliValidationError(`Semantic usage reports require ${key} in the CLI Agent context; bind this question's context using TA_CLI_CONTEXT_FILE or supply its runtime identity.`);
    }
  }
  const projectId = ctx.optionalNum('project-id');
  if (projectId === undefined || !Number.isInteger(projectId) || projectId <= 0) {
    throw new CliValidationError('project-id must be a positive integer.');
  }
  const outcome = ctx.str('outcome');
  if (!(semanticUsageOutcomes as readonly string[]).includes(outcome)) {
    throw new CliValidationError(`outcome must be one of ${semanticUsageOutcomes.join(', ')}.`);
  }
  const candidateCount = ctx.optionalNum('candidate-count');
  if (candidateCount !== undefined && (!Number.isInteger(candidateCount) || candidateCount < 0 || candidateCount > MAX_CANDIDATES)) {
    throw new CliValidationError(`candidate-count must be an integer from 0 to ${MAX_CANDIDATES}.`);
  }
  const refsValue: unknown = ctx.json('adopted-refs');
  const refs = refsValue ?? [];
  if (!Array.isArray(refs) || refs.length > MAX_REFS) {
    throw new CliValidationError(`adopted-refs must be a JSON array of at most ${MAX_REFS} items.`);
  }
  for (const ref of refs) {
    if (typeof ref !== 'string' || !REF_PATTERN.test(ref)) {
      throw new CliValidationError(`adopted-refs item must be global_personal:preference_<id>, project_personal:preference_<id>, project_entry:semantic_<id>, project_background or company_background: ${JSON.stringify(ref)}`);
    }
  }
  if (new Set(refs).size !== refs.length) throw new CliValidationError('adopted-refs must not repeat an item.');
  if (outcome === 'adopted') {
    if (refs.length === 0) throw new CliValidationError('adopted requires at least one adopted-refs item.');
    if (candidateCount === undefined || candidateCount < refs.length) {
      throw new CliValidationError('adopted requires candidate-count at least the number of adopted-refs.');
    }
  } else {
    if (refs.length > 0) throw new CliValidationError(`${outcome} must not include adopted-refs.`);
    if (outcome === 'none_relevant' && (candidateCount === undefined || candidateCount < 1)) {
      throw new CliValidationError('none_relevant requires candidate-count of at least 1.');
    }
    if (outcome === 'no_candidates' && candidateCount !== undefined && candidateCount !== 0) {
      throw new CliValidationError('no_candidates requires candidate-count 0 or omitted.');
    }
    if (outcome === 'not_checked' && candidateCount !== undefined) {
      throw new CliValidationError('not_checked must omit candidate-count.');
    }
  }
  const reason = ctx.str('reason');
  if (reason && (!reason.trim() || reason.length > MAX_REASON)) {
    throw new CliValidationError(`reason must be a nonblank string up to ${MAX_REASON} characters.`);
  }
  return {
    project_id: projectId, outcome,
    ...(candidateCount !== undefined ? { candidate_count: candidateCount } : {}),
    ...(refs.length > 0 ? { adopted_refs: refs } : {}),
    ...(reason ? { reason } : {}),
  };
}

export const analysisSemanticUsageReport = createAnalysisCapabilityCommand({
  resource: 'semantic-usage', command: 'report', capabilityId: 'analysis.semantic_usage.report', risk: 'write',
  description: 'Report once per answered analysis question which semantics were reviewed and adopted, for semantic hit-rate telemetry. Requires agent_session_id and agent_turn_id in the Agent context; writes no business data.',
  flags: [
    { name: 'project-id', type: 'number', required: true, desc: 'Analysis project ID of the answered question.' },
    { name: 'outcome', type: 'string', required: true, desc: 'adopted, none_relevant (candidates reviewed, none applied), no_candidates, or not_checked.' },
    { name: 'candidate-count', type: 'number', desc: 'Semantic entries and backgrounds reviewed for this question. Required for adopted and none_relevant; 0 or omitted for no_candidates; omitted for not_checked.' },
    { name: 'adopted-refs', type: 'json', desc: 'JSON array of adopted semantics as source:id, e.g. ["project_personal:preference_12","project_entry:semantic_34","company_background"]. Required for adopted only.' },
    { name: 'reason', type: 'string', sensitive: true, desc: 'Optional short reason, up to 500 characters, such as why no reviewed candidate applied. No answer content.' },
  ],
  buildInput: analysisSemanticUsageInput,
});
