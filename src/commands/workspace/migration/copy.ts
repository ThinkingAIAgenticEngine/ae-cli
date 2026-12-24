import { logger } from '../../../core/logger.js';
import { CliValidationError } from '../../../core/errors.js';
import { MultiselectCancelled, promptMultiselect, promptSingleSelect } from '../../../core/multiselect.js';
import { TeAgentApiError } from '../../../core/te-agent-client.js';
import { canPromptForConfirmation } from '../../../framework/confirmation.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildWorkspaceCliUrl, requestWorkspaceTaskApi, WORKSPACE_CLI_BASE_PATH } from '../client.js';
import { optional, queryPath, WORKSPACE_SERVICE } from '../shared.js';

const base = WORKSPACE_CLI_BASE_PATH + '/migration';
const categories = ['configuration', 'things', 'automations', 'assets'] as const;
type Category = typeof categories[number];
type Scope = { sourceWorkspaceId: string; targetWorkspaceId: string; categories: Category[] };
type Counts = { executable: number; copy: number; reuse: number; pending: number; skipped: number; reasons: Record<string, number> };
type Preview = {
  planId: string | null; canSubmit: boolean; selectedCategories: Category[];
  source: { id: string; name: string }; target: { id: string; name: string };
  visibility: { type: string; activeMembers: number };
  categories: Record<Category, Counts>;
  assetScan: { source: string; target: string };
};
const idPattern = '^[A-Za-z0-9_-]+$';
const planPattern = '^wcp1_[a-f0-9]{64}$';
const notice = 'Copied memories can be used by members and agents in the shared workspace. Copied Threads are readable by active members and retain their selected collaborators.';
const guidance = 'Ask a company administrator to run workspace create --type shared with a same-company owner and an idempotency key. Use workspace provision show or retry with its task ID. Resume as a target Owner or Admin after initialization.';

function selection(ctx: RuntimeContext): Category[] | undefined {
  const input: unknown = ctx.json('categories');
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.some(x => !categories.includes(x)) || new Set(input).size !== input.length)
    throw new CliValidationError('--categories must be a JSON array of unique values from ' + categories.join(', '));
  return categories.filter(x => input.includes(x));
}

function scopeFromFlags(ctx: RuntimeContext): Scope {
  return {
    sourceWorkspaceId: ctx.str('sourceWorkspaceId').trim(), targetWorkspaceId: ctx.str('targetWorkspaceId').trim(),
    categories: selection(ctx) ?? [...categories],
  };
}

function submit(scope: Scope, reviewedPlanId: string) {
  return { ...scope, reviewedPlanId, confirm: true };
}

function validate(ctx: RuntimeContext) {
  const selected = selection(ctx);
  const plan = optional(ctx, 'reviewedPlanId');
  if (Boolean(plan) !== ctx.bool('confirm') || (plan && (!selected?.length || !optional(ctx, 'targetWorkspaceId')))) {
    throw new CliValidationError('Submission requires --target-workspace-id, explicit --categories, --reviewed-plan-id and --confirm together.', {
      code: 'WORKSPACE_COPY_CONFIRM_REQUIRED', hint: 'Run a preview first, then pass the same scope and its planId.',
    });
  }
}

function invalidResponse(): never {
  throw new TeAgentApiError('The Workspace API returned an incomplete or mismatched copy preview.', 200, 'WORKSPACE_INVALID_RESPONSE');
}

async function preview(ctx: RuntimeContext, scope: Scope) {
  const plan = await requestWorkspaceTaskApi<Preview>(ctx, 'POST', base + '/preflight', scope);
  if (plan.source?.id !== scope.sourceWorkspaceId || plan.target?.id !== scope.targetWorkspaceId
      || typeof plan.source.name !== 'string' || typeof plan.target.name !== 'string'
      || JSON.stringify(plan.selectedCategories) !== JSON.stringify(scope.categories)
      || plan.visibility?.type !== 'shared' || !Number.isSafeInteger(plan.visibility.activeMembers)
      || typeof plan.assetScan?.source !== 'string' || typeof plan.assetScan.target !== 'string'
      || typeof plan.canSubmit !== 'boolean' || (plan.canSubmit ? !new RegExp(planPattern).test(plan.planId ?? '') : plan.planId !== null)) invalidResponse();
  for (const key of categories) {
    const counts = plan.categories?.[key];
    if (!counts || [counts.copy, counts.reuse, counts.executable, counts.pending, counts.skipped].some(n => !Number.isSafeInteger(n) || n < 0)
        || counts.executable !== counts.copy + counts.reuse || !counts.reasons || typeof counts.reasons !== 'object') invalidResponse();
  }
  if (plan.canSubmit !== scope.categories.some(key => plan.categories[key].executable > 0)) invalidResponse();
  return { ...plan, visibility: { ...plan.visibility, memoryNotice: notice } };
}

function present(plan: Preview) {
  // JSON quoting keeps user-controlled names and reason keys out of terminal control sequences.
  process.stderr.write(JSON.stringify({
    planId: plan.planId, source: plan.source, target: plan.target, selectedCategories: plan.selectedCategories,
    visibility: plan.visibility, categories: plan.categories, assetScan: plan.assetScan,
    ...(Object.values(plan.assetScan).some(status => status === 'partial' || status === 'unavailable')
      ? { assetNotice: 'Asset counts cover only discovered objects. Review incomplete scans before submitting.' } : {}),
  }, null, 2) + '\n');
}

function cancelPreview() {
  logger.info('Workspace copy preview cancelled.');
  return { cancelled: true };
}

async function reviewInTerminal(ctx: RuntimeContext, scope: Scope) {
  let needsSelection = selection(ctx) === undefined;
  while (true) {
    try {
      const plan = await preview(ctx, scope);
      present(plan);
      if (!needsSelection) {
        const action = await promptSingleSelect({
          title: 'Review this batch', items: [
            { value: 'cancel', label: 'Cancel' }, { value: 'edit', label: 'Change categories and preview again' },
            ...(plan.canSubmit ? [{ value: 'submit', label: 'Confirm and submit this reviewed batch' }] : []),
          ],
        });
        if (action === 'submit' && plan.planId) return requestWorkspaceTaskApi(ctx, 'POST', base + '/tasks', submit(scope, plan.planId));
        if (action !== 'edit') return cancelPreview();
      }
    } catch (error) {
      if (!(error instanceof TeAgentApiError) || !['WORKSPACE_COPY_PREFLIGHT_LIMIT', 'WORKSPACE_COPY_PREFLIGHT_TIMEOUT'].includes(error.code ?? '')) throw error;
      process.stderr.write('Preflight exceeded its budget. Select a smaller scope or cancel.\n');
    }
    const selected = await promptMultiselect<Category>({
      title: 'Select the categories to copy', items: categories.map(value => ({
        value, label: value === 'things' ? 'Threads' : value, preselected: scope.categories.includes(value),
      })),
    });
    scope.categories = categories.filter(value => selected.includes(value));
    needsSelection = false;
  }
}

async function copy(ctx: RuntimeContext) {
  const scope = scopeFromFlags(ctx);
  const reviewed = optional(ctx, 'reviewedPlanId');
  // Replay the exact reviewed request, including after a lost response. The server rechecks access and the plan.
  if (reviewed && ctx.bool('confirm')) return requestWorkspaceTaskApi(ctx, 'POST', base + '/tasks', submit(scope, reviewed));
  const interactive = !ctx.bool('noInput') && process.stdout.isTTY === true && canPromptForConfirmation();
  try {
    if (!scope.targetWorkspaceId) {
      const query = { sourceWorkspaceId: scope.sourceWorkspaceId };
      const inventory = await requestWorkspaceTaskApi(ctx, 'GET', queryPath(base + '/source-inventory', query));
      const { items } = await requestWorkspaceTaskApi<{ items: { id: string; name: string; accessRole: string }[] }>(
        ctx, 'GET', queryPath(base + '/targets', query),
      );
      if (!Array.isArray(items) || items.some(item => !item || typeof item.id !== 'string' || !item.id ||
          typeof item.name !== 'string' || !['OWNER', 'ADMIN'].includes(item.accessRole))) invalidResponse();
      if (!items.length || !interactive) return {
        inventory, targets: items, nextAction: items.length ? 'select_target' : 'provision_shared_workspace',
        ...(items.length ? {} : { guidance }),
      };
      scope.targetWorkspaceId = await promptSingleSelect({
        title: 'Select a shared target', items: items.map(item => ({ value: item.id, label: JSON.stringify(item.name) + ' ' + JSON.stringify(item.id) + ' (' + item.accessRole + ')' })),
      });
    }
    return interactive ? await reviewInTerminal(ctx, scope) : await preview(ctx, scope);
  } catch (error) {
    if (error instanceof MultiselectCancelled) return cancelPreview();
    throw error;
  }
}

export const copyWorkspace: Command = {
  service: WORKSPACE_SERVICE, resource: 'migration', command: 'copy',
  description: 'Review and copy selected personal AgentSpace resources to a shared target',
  risk: 'write', flags: [
    { name: 'source-workspace-id', type: 'string', required: true, maxLength: 191, pattern: idPattern, desc: 'Explicit source personal AgentSpace ID' },
    { name: 'target-workspace-id', type: 'string', maxLength: 191, pattern: idPattern, desc: 'Ready shared AgentSpace ID' },
    { name: 'categories', type: 'json', desc: 'JSON array of configuration, things (Threads), automations and/or assets' },
    { name: 'no-input', type: 'boolean', desc: 'Never prompt; return a preview or target choices unless explicitly submitting' },
    { name: 'reviewed-plan-id', type: 'string', pattern: planPattern, desc: 'Exact planId from a preview for this account and scope' },
    { name: 'confirm', type: 'boolean', desc: 'Submit the specified reviewed plan with the same target and categories' },
  ], validate,
  dryRun(ctx) {
    const scope = scopeFromFlags(ctx);
    if (!scope.targetWorkspaceId) return { method: 'GET', url: buildWorkspaceCliUrl(ctx, queryPath(base + '/source-inventory', {sourceWorkspaceId: scope.sourceWorkspaceId})) };
    const reviewed = optional(ctx, 'reviewedPlanId');
    return { method: 'POST', url: buildWorkspaceCliUrl(ctx, base + (reviewed ? '/tasks' : '/preflight')), body: reviewed ? submit(scope, reviewed) : scope };
  },
  execute: copy,
};
