import { isDeepStrictEqual } from 'node:util';
import type { OnboardingDependencies } from './runtime.js';
import type { OnboardingStore } from './session-store.js';
import { replayReportDates } from './experiment-report-wait.js';
import { resolveEventSource, sqlString } from './growth.js';
import { CHECKOUT_RECOVERY, CHINA_TRIAL_SAAS_PRODUCT_HOST, isUsOnboarding, OVERSEAS_TEST_PRODUCT_HOSTNAME,
  US_SAAS_PRODUCT_HOST, UUID_PATTERN, type DemoCurrency } from './contracts.js';
import { onboardingExperimentUrl } from './interaction.js';

const PROGRESS = 'analysis.plg_onboarding.progress';
const progressOrigins = new Set([
  CHINA_TRIAL_SAAS_PRODUCT_HOST,
  US_SAAS_PRODUCT_HOST,
  `https://${OVERSEAS_TEST_PRODUCT_HOSTNAME}`,
]);

export function isOnboardingProgressHost(host: string | undefined): boolean {
  if (!host) return false;
  try { return progressOrigins.has(new URL(host).origin); }
  catch { return false; }
}

interface ReplayArm {
  group_id: string;
  exposed_account_ids: string[];
  coupon_claim_account_ids: string[];
  paid_account_ids: string[];
}

export interface ProgressReceipt {
  sample_id: string;
  item_id: string;
  currency: string;
  start: string;
  end: string;
  timezone: string;
  arms: { control: ReplayArm; treatment: ReplayArm };
}

export interface OnboardingProgress {
  state: 'disabled' | 'unavailable' | 'not_started' | 'in_progress' | 'completed';
  version?: number;
  journey_id?: string;
  run_id?: string;
  demo_project_id?: number;
  experiment_id?: string;
  claim_granted?: boolean;
  receipt?: ProgressReceipt;
}

export function writeProgress(deps: Pick<OnboardingDependencies, 'capability'>, host: string,
  action: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<OnboardingProgress> {
  const timeout = AbortSignal.timeout(5000);
  const request = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return deps.capability(host, PROGRESS, { action, ...input }, request);
}

export async function readProgress(deps: Pick<OnboardingDependencies, 'capability'>, host: string, signal?: AbortSignal): Promise<OnboardingProgress> {
  try {
    const result = await writeProgress(deps, host, 'status', {}, signal);
    if (['disabled', 'unavailable', 'not_started', 'in_progress', 'completed'].includes(result?.state)) return result;
    return { state: 'unavailable' };
  } catch (error: any) {
    // Older product servers have no progress capability.
    return { state: error?.httpStatus === 404 || error?.code === 'CAPABILITY_NOT_FOUND' ? 'disabled' : 'unavailable' };
  }
}

function exposureColumn(columns: ReadonlySet<string>, name: 'experiment_id' | 'experiment_group_id'): string {
  if (columns.has(`#${name}`)) return `e."#${name}"`;
  if (columns.has(name)) return `e.${name}`;
  throw new Error('The authorized Demo view is missing the fields required to verify experiment exposure.');
}

const eventKey = (event: string, account: string, group: string) => JSON.stringify([event, account, group]);

function expectedReplayEvents(receipt: ProgressReceipt): Set<string> {
  const expected = new Set<string>();
  for (const arm of Object.values(receipt.arms)) {
    for (const account of arm.exposed_account_ids) expected.add(eventKey('te_experiment_exposure', account, arm.group_id));
    for (const account of arm.coupon_claim_account_ids) expected.add(eventKey('demo_coupon_claim', account, ''));
    for (const account of arm.paid_account_ids) expected.add(eventKey('payment_success', account, ''));
  }
  if (!expected.size) throw new Error('The Demo replay checkpoint contains no events.');
  return expected;
}

function containsExactEvents(expected: Set<string>, found: Set<string>): boolean {
  return found.size === expected.size && [...expected].every(event => found.has(event));
}

async function replayRows(deps: Pick<OnboardingDependencies, 'capability'>, host: string, runId: string,
  projectId: number, experimentId: string, receipt: ProgressReceipt, includeOrders = false): Promise<unknown[][] | undefined> {

  const call = (id: string, input: Record<string, unknown>) =>
    deps.capability(host, id, input, AbortSignal.timeout(10000));
  const source = await resolveEventSource(call, projectId);
  if (includeOrders && !['demo_run_id', 'currency', 'order_id', 'amount'].every(column => source.eventColumns.has(column))) {
    return undefined;
  }
  const experimentColumn = exposureColumn(source.eventColumns, 'experiment_id');
  const groupColumn = exposureColumn(source.eventColumns, 'experiment_group_id');
  const dates = replayReportDates(receipt);
  const shiftDate = (date: string, days: number) =>
    new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
  const orderFields = includeOrders ? `,
    CASE WHEN e."$part_event" = 'payment_success' THEN CAST(e.order_id AS varchar) END,
    CASE WHEN e."$part_event" = 'payment_success' THEN CAST(e.amount AS varchar) END` : '';
  const sql = `SELECT DISTINCT e."$part_event", CAST(${source.account} AS varchar),
    CASE WHEN e."$part_event" = 'te_experiment_exposure' THEN CAST(${groupColumn} AS varchar) ELSE '' END${orderFields}
    FROM ${source.from}
    WHERE e."$part_date" BETWEEN ${sqlString(shiftDate(dates.start_time, -1))} AND ${sqlString(shiftDate(dates.end_time, 1))}
      AND ((e."$part_event" = 'te_experiment_exposure' AND CAST(${experimentColumn} AS varchar) = ${sqlString(experimentId)})
        OR (e.demo_run_id = ${sqlString(runId)} AND e.plg_sample_id = ${sqlString(receipt.sample_id)}
          AND e.item_id = ${sqlString(receipt.item_id)}
          AND (e."$part_event" = 'demo_coupon_claim'
            OR (e."$part_event" = 'payment_success' AND e.currency = ${sqlString(receipt.currency)}))))`;
  const rows = await call('analysis.adhoc.run', {
    project_id: projectId, model_type: 'sql', definition: { sql }, use_cache: false,
  });
  if (rows?.has_more !== false || !Array.isArray(rows.rows)) {
    throw new Error('The Demo event query did not return a complete result.');
  }
  return rows.rows;
}

export async function verifyAndCompleteProgress(deps: Pick<OnboardingDependencies, 'capability'>,
  host: string, runId: string, market?: string): Promise<OnboardingProgress> {
  const progress = await readProgress(deps, host);
  if (progress.state !== 'in_progress') return progress;
  const { receipt, experiment_id, journey_id, demo_project_id } = progress;
  if (progress.run_id !== runId || !receipt || !experiment_id || !journey_id || !demo_project_id) {
    throw new Error('The current Demo replay checkpoint is not ready. Resume the experiment in the session that started it.');
  }
  if (isUsOnboarding(host, market) && receipt.currency !== 'USD') {
    throw new Error('The saved Demo replay does not use USD. Continue with a USD Demo run.');
  }
  const expected = expectedReplayEvents(receipt);
  const rows = (await replayRows(deps, host, runId, demo_project_id, experiment_id, receipt))!;
  const found = new Set(rows.map(([event, account, group]) => JSON.stringify([event, account, group])));
  if (!containsExactEvents(expected, found)) return progress;
  return writeProgress(deps, host, 'complete', { journey_id, run_id: runId, demo_project_id, experiment_id });
}

type ReportDependencies = Pick<OnboardingDependencies, 'capability' | 'credentialKey' | 'webConversation' | 'webMarket'>;
type ExperimentType = 'item-coupon' | typeof CHECKOUT_RECOVERY;
type AssignedArm = ReplayArm & { assigned_account_ids: string[] };
interface ReportReceipt extends ProgressReceipt {
  version: string;
  run_id: string;
  experiment_id: string;
  experiment_type: ExperimentType;
  currency: DemoCurrency;
  arms: { control: AssignedArm; treatment: AssignedArm };
}

interface ReportPlan {
  phase: string;
  run_id: string;
  session_id: string;
  host: string;
  demo_project_id: number;
  sample_id: string;
  item_id: string;
  experiment_type: ExperimentType;
  credential_key?: string;
  plan?: { currency?: string; cost_per_paid_order?: number };
}

function sharedReceipt(receipt: ReportReceipt): ProgressReceipt {
  const { sample_id, item_id, currency, start, end, timezone, arms } = receipt;
  const arm = ({ group_id, exposed_account_ids, coupon_claim_account_ids, paid_account_ids }: AssignedArm) =>
    ({ group_id, exposed_account_ids, coupon_claim_account_ids, paid_account_ids });
  return { sample_id, item_id, currency, start, end, timezone,
    arms: { control: arm(arms.control), treatment: arm(arms.treatment) } };
}

function validAssignments({ control, treatment }: ReportReceipt['arms']): boolean {
  const uniqueIds = (ids: unknown): ids is string[] => Array.isArray(ids)
    && ids.every(id => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length;
  const validArm = (arm: AssignedArm) => typeof arm.group_id === 'string' && arm.group_id.length > 0
    && uniqueIds(arm.assigned_account_ids) && arm.assigned_account_ids.length > 0
    && uniqueIds(arm.exposed_account_ids) && arm.exposed_account_ids.every(id => arm.assigned_account_ids.includes(id))
    && uniqueIds(arm.coupon_claim_account_ids) && arm.coupon_claim_account_ids.every(id => arm.exposed_account_ids.includes(id))
    && uniqueIds(arm.paid_account_ids) && arm.paid_account_ids.every(id => arm.exposed_account_ids.includes(id));
  return validArm(control) && validArm(treatment) && control.group_id !== treatment.group_id
    && control.assigned_account_ids.every(id => !treatment.assigned_account_ids.includes(id));
}

function aggregateReplay(rows: unknown[][], receipt: ReportReceipt, costPerOrder: number) {
  const expected = expectedReplayEvents(receipt);
  const found = new Set<string>();
  const orders = new Map<string, { account: string; amount: number }>();
  const orderByAccount = new Map<string, string>();
  for (const row of rows) {
    if (!Array.isArray(row)) throw new Error('The Demo event query returned a malformed row.');
    const [event, account, group, orderId, rawAmount] = row;
    if (typeof event !== 'string' || typeof account !== 'string' || typeof group !== 'string') {
      throw new Error('The Demo event query returned a malformed identity.');
    }
    const key = eventKey(event, account, group);
    if (!expected.has(key)) throw new Error('The persisted Demo events do not match the replay checkpoint.');
    found.add(key);
    if (event !== 'payment_success') continue;
    const amount = typeof rawAmount === 'string' && rawAmount.trim() ? Number(rawAmount) : Number.NaN;
    if (typeof orderId !== 'string' || !orderId.trim() || !Number.isFinite(amount) || amount < 0) {
      throw new Error('The persisted Demo payment is missing a valid order ID or amount.');
    }
    const priorOrder = orders.get(orderId);
    const priorId = orderByAccount.get(account);
    if ((priorOrder && (priorOrder.account !== account || priorOrder.amount !== amount)) || (priorId && priorId !== orderId)) {
      throw new Error('The persisted Demo orders disagree with the replay checkpoint.');
    }
    orders.set(orderId, { account, amount });
    orderByAccount.set(account, orderId);
  }
  if (!containsExactEvents(expected, found)) return undefined;

  const money = (amount: number) => Number(amount.toFixed(2));
  const armResult = (arm: AssignedArm) => {
    const buyers = new Set(arm.paid_account_ids);
    const payments = [...orders.values()].filter(order => buyers.has(order.account));
    const revenue = money(payments.reduce((total, order) => total + order.amount, 0));
    const orderCost = money(payments.length * costPerOrder);
    const exposed = arm.exposed_account_ids.length;
    return {
      assigned: arm.assigned_account_ids.length, exposed, coupon_claims: arm.coupon_claim_account_ids.length,
      buyers: buyers.size, payment_rate: exposed ? buyers.size / exposed : null,
      orders: payments.length, revenue, order_cost: orderCost, profit: money(revenue - orderCost),
    };
  };
  const control = armResult(receipt.arms.control);
  const treatment = armResult(receipt.arms.treatment);
  return { currency: receipt.currency, experiment_type: receipt.experiment_type, arms: { control, treatment },
    difference_pp: control.payment_rate === null || treatment.payment_rate === null
      ? null : (treatment.payment_rate - control.payment_rate) * 100 };
}

export async function verifyOnboardingExperimentReport(store: OnboardingStore, deps: ReportDependencies,
  host: string, sessionId: string, runId: string): Promise<Record<string, unknown>> {
  if (!UUID_PATTERN.test(sessionId) || !/^[0-9a-f]{32}$/.test(runId)) {
    throw new Error('Pass the onboarding session ID and the run ID returned by experiment-plan.');
  }
  return store.locked(`session:${sessionId}`, async () => {
    const session = store.session(sessionId, host)!;
    const scope = session.ready_demo;
    const credential = session.credential_key;
    const checkAccount = () => {
      if (!credential || session.host !== host || session.requires_auth || deps.credentialKey(host) !== credential) {
        throw new Error('Verify the Demo with the signed-in account that started this experiment.');
      }
    };
    checkAccount();
    const plan = store.read<ReportPlan>(`experiment-plan-${runId}.json`);
    const receipt = store.read<ReportReceipt>(`experiment-replay-${runId}.json`);
    const launch = store.read<{ experiment_id?: string; experiment_status?: string;
      replay?: { status?: string } }>(`experiment-launch-${runId}.json`);
    const fallback = (reason: string) => ({ run_id: runId, report_status: 'unavailable', reason });
    if (!plan || !receipt || !launch || receipt.version !== 'ae-plg-demo-experiment-replay/v1') {
      return fallback('missing_local_replay');
    }
    if (!scope || session.choice !== 'demo' || scope.sample_id !== session.sample_id || scope.project_id === session.project_id
        || !Number.isSafeInteger(scope.project_id) || scope.project_id <= 0 || plan.phase !== 'ready'
        || plan.session_id !== sessionId || plan.run_id !== runId || plan.host !== host
        || (plan.credential_key && plan.credential_key !== credential) || plan.demo_project_id !== scope.project_id
        || plan.sample_id !== scope.sample_id || plan.item_id !== scope.item_id || receipt.sample_id !== scope.sample_id
        || receipt.item_id !== scope.item_id || receipt.run_id !== runId || receipt.experiment_type !== plan.experiment_type
        || (receipt.experiment_type !== 'item-coupon' && receipt.experiment_type !== CHECKOUT_RECOVERY)
        || !receipt.experiment_id || receipt.experiment_id !== launch.experiment_id || launch.experiment_status !== 'running'
        || !['receiver_accepted', 'unknown'].includes(launch.replay?.status ?? '')) {
      throw new Error('The saved replay does not match the running experiment in this Demo session.');
    }
    const us = isUsOnboarding(host, deps.webMarket ?? session.region);
    const currency = plan.plan?.currency ?? 'CNY';
    if (receipt.currency !== currency || (currency !== 'CNY' && currency !== 'USD') || (us && currency !== 'USD')) {
      throw new Error('The saved Demo plan and replay do not match the required reporting currency.');
    }
    const cost = plan.plan?.cost_per_paid_order;
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0
        || !receipt.arms?.control || !receipt.arms.treatment || !validAssignments(receipt.arms)) {
      throw new Error('The saved Demo replay has no valid assignments or order cost.');
    }

    const elapsed = performance.now();
    const progress = deps.webConversation || session.journey_id || isOnboardingProgressHost(host)
      ? await readProgress(deps, host) : { state: 'disabled' as const };
    const sharedRound = progress.run_id === runId;
    if (progress.state === 'unavailable') return { ...fallback('shared_progress_unavailable'), state: progress.state };
    if ((progress.state === 'not_started' && session.journey_id) || (progress.state === 'in_progress' && !sharedRound)
        || (sharedRound && (progress.journey_id !== session.journey_id || !progress.journey_id
          || progress.demo_project_id !== scope.project_id || progress.experiment_id !== receipt.experiment_id
          || !isDeepStrictEqual(structuredClone(progress.receipt), sharedReceipt(receipt))))) {
      throw new Error('The saved Demo replay does not match the current shared onboarding checkpoint.');
    }

    checkAccount();
    const rows = await replayRows(deps, host, runId, scope.project_id, receipt.experiment_id, receipt, true);
    checkAccount();
    if (!rows) return { ...fallback('event_order_fields_unavailable'), state: progress.state };
    const report = aggregateReplay(rows, receipt, cost);
    const result = { run_id: runId, demo_project_id: scope.project_id, experiment_id: receipt.experiment_id,
      experiment_url: onboardingExperimentUrl(scope.project_id, receipt.experiment_id, deps.webConversation ? undefined : host) };
    const timings = (start: number) => Math.round(performance.now() - start);
    if (!report) return { ...result, state: progress.state, report_status: 'pending', poll_after_ms: 2_000,
      elapsed_ms: timings(elapsed) };
    let state = progress.state;
    if (state === 'in_progress') {
      const update = await writeProgress(deps, host, 'complete', { journey_id: progress.journey_id,
        run_id: runId, demo_project_id: scope.project_id, experiment_id: receipt.experiment_id });
      checkAccount();
      if (update.state !== 'completed') throw new Error('The verified Demo completion could not be saved. Retry the same run.');
      state = update.state;
    }
    return { ...result, state, report_status: 'ready', report, elapsed_ms: timings(elapsed) };
  });
}
