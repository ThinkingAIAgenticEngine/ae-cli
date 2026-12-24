import { executeCapabilityWithEnvelope } from '../../core/capability-api.js';
import { CliValidationError } from '../../core/errors.js';
import { canPromptForConfirmation, confirmHighRiskWrite } from '../../framework/confirmation.js';
import type { RuntimeContext } from '../../framework/types.js';

type Binding = { metricId: string; metricRole: string };

function bindings(value: unknown): Binding[] {
  if (!Array.isArray(value)) throw new CliValidationError('Cannot verify experiment metric bindings.');
  return value.map((item) => {
    const metricId = item?.metricId ?? item?.metric_id;
    const metricRole = item?.metricRole ?? item?.metric_role;
    if (!metricId || !metricRole) throw new CliValidationError('Missing metric ID or role.');
    return { metricId, metricRole };
  });
}

/** Compare against the effective configuration, including when editing a rejected proposal. */
export async function prepareMetricEdit(
  ctx: RuntimeContext,
  input: Record<string, unknown>,
  options: {
    validateDraft?: (req: Record<string, unknown>) => void;
    savedDetail?: Record<string, unknown>;
  } = {},
) {
  const req = input.req as Record<string, unknown>;
  if (!req.expId || req.metrics == null) return input;
  let detail = options.savedDetail;
  if (!detail) {
    const result = await executeCapabilityWithEnvelope(ctx.host(), 'engage', 'experiment.experiment.get', {
      project_id: input.project_id, exp_id: req.expId,
    });
    const data = result.data as Record<string, unknown>;
    detail = (data?.item ?? data) as Record<string, unknown>;
  }
  if (!detail?.status || (detail.expId ?? detail.exp_id) !== req.expId) {
    throw new CliValidationError('Cannot verify the current experiment. Run experiment get first.');
  }
  if (detail.status === 'draft') {
    options.validateDraft?.(req);
    return input;
  }
  const before = bindings(detail.metrics);
  const after = bindings(req.metrics);
  const left = new Map(before.map((m) => [m.metricId, m.metricRole]));
  const right = new Map(after.map((m) => [m.metricId, m.metricRole]));
  if (right.size !== after.length || after.filter((m) => m.metricRole === 'primary').length !== 1) {
    throw new CliValidationError('Provide distinct metric IDs and exactly one primary metric.');
  }
  const diff = [...new Set([...left.keys(), ...right.keys()])]
    .filter((id) => left.get(id) !== right.get(id))
    .map((id) => ({ id, before: left.get(id) ?? null, after: right.get(id) ?? null }));
  if (!diff.length) return input;
  if (!['running', 'paused', 'pending'].includes(String(detail.status))) {
    throw new CliValidationError('This experiment cannot be edited in its current state.');
  }
  const summary = JSON.stringify({ project: input.project_id, experiment: req.expId, status: detail.status,
    changes: diff, approval: (detail.approval as { state?: string } | undefined)?.state,
    recompute: detail.status === 'pending'
      ? 'on start' : diff.every((change) => !change.after)
        ? 'remove unbound results' : 'current report and affected history after activation' });
  if (ctx.executionMode !== 'preview' && ctx.executionMode !== 'confirmed' && !canPromptForConfirmation()) {
    throw new CliValidationError('Review metric changes before submitting: ' + summary, {
      code: 'CONFIRMATION_REQUIRED', hint: 'After explicit confirmation, retry with --yes.',
    });
  }
  if (ctx.executionMode !== 'confirmed') process.stderr.write(summary + '\n');
  if (ctx.executionMode !== 'preview' && ctx.executionMode !== 'confirmed'
      && !await confirmHighRiskWrite('Submit these changes? The primary metric may change the conclusion.')) {
    throw new CliValidationError('Metric changes cancelled.');
  }
  return { ...input, req: { ...req, expectedMetrics: before } };
}
