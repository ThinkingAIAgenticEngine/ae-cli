import { CapabilityGatewayError } from '../capability-api.js';
import { createHash } from 'node:crypto';
import type { OnboardingStore } from './session-store.js';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveEventSource, sqlString } from './growth.js';
import { replayReportDates } from './experiment-report-wait.js';
import type { ProgressReceipt } from './progress.js';

export interface ReplayReceipt extends ProgressReceipt {
  run_id: string;
  experiment_id: string;
  payments?: { account_id: string; order_id: string; amount: number; currency: string }[];
  arms: {
    control: ProgressReceipt['arms']['control'] & { assigned_account_ids?: string[] };
    treatment: ProgressReceipt['arms']['treatment'] & { assigned_account_ids?: string[] };
  };
}

type Query = (id: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<any>;

export interface ArmResult {
  assigned: number;
  exposed: number;
  coupon_claims: number;
  buyers: number;
  conversion_rate: number | null;
  orders: number;
  revenue: number;
  costs: number;
  profit: number;
  remaining_follow_up: number;
}

export interface EventVerification {
  state: 'verified' | 'pending';
  cache_hit?: boolean;
  wait_ms?: number;
  total_query_attempts?: number;
  poll_after_ms?: number;
  query_attempts: number;
  elapsed_ms: number;
  results?: { control: ArmResult; treatment: ArmResult };
}

export interface ReplayWaitState {
  started_at: number;
  deadline: number;
  next_query_at: number;
  query_attempts: number;
}
export interface SettledReplayWait {
  state: ReplayWaitState;
  save: () => void;
  single_probe: boolean;
}

export class MissingReplayFieldsError extends Error {}

export function validReplayAssignments(receipt: ReplayReceipt): boolean {
  const unique = (ids: unknown): ids is string[] => Array.isArray(ids)
    && ids.every(id => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length;
  const arms = receipt.arms;
  if (!arms?.control || !arms.treatment) return false;
  for (const arm of Object.values(arms)) {
    const assigned = arm.assigned_account_ids ?? arm.exposed_account_ids;
    if (typeof arm.group_id !== 'string' || !arm.group_id || !unique(assigned)
        || !unique(arm.exposed_account_ids) || !unique(arm.paid_account_ids) || !unique(arm.coupon_claim_account_ids)
        || arm.exposed_account_ids.some(id => !assigned.includes(id))
        || [...arm.paid_account_ids, ...arm.coupon_claim_account_ids].some(id => !arm.exposed_account_ids.includes(id))) return false;
  }
  return arms.control.group_id !== arms.treatment.group_id
    && !(arms.control.assigned_account_ids ?? arms.control.exposed_account_ids)
      .some(id => (arms.treatment.assigned_account_ids ?? arms.treatment.exposed_account_ids).includes(id));
}

/** Both report entry points share the same scoped verification and versioned cache. */
export async function verifyReplay(store: OnboardingStore, query: Query, scope: {
  host: string; projectId: number; credential: string; receipt: ReplayReceipt; costPerOrder: number;
}, budgetMs = 25_000, delayMs?: number, settled?: { acceptedAt?: string }): Promise<EventVerification> {
  if (!validReplayAssignments(scope.receipt) || !Number.isFinite(scope.costPerOrder) || scope.costPerOrder < 0) {
    throw new Error('The saved Demo replay has no valid assignments or order cost.');
  }
  const fingerprint = createHash('sha256').update(JSON.stringify({ version: 2, ...scope })).digest('hex');
  const file = `experiment-verification-${scope.receipt.run_id}.json`;
  const cached = store.read<{ fingerprint: string; verification: EventVerification }>(file);
  if (cached?.fingerprint === fingerprint && cached.verification.state === 'verified' && cached.verification.results) {
    return { ...cached.verification, cache_hit: true, query_attempts: 0, elapsed_ms: 0, wait_ms: 0 };
  }
  const waitFile = `experiment-wait-${scope.receipt.run_id}.json`;
  const prior = store.read<{ fingerprint: string; state: ReplayWaitState }>(waitFile);
  let schedule: SettledReplayWait | undefined;
  if (settled || prior?.fingerprint === fingerprint) {
    const now = Date.now();
    const accepted = Date.parse(settled?.acceptedAt ?? '');
    const state = prior?.fingerprint === fingerprint ? prior.state : {
      started_at: now, deadline: now + budgetMs, query_attempts: 0,
      next_query_at: Math.max(now, (Number.isFinite(accepted) && accepted <= now ? accepted : now) + 3000),
    };
    if (![state.started_at, state.deadline, state.next_query_at, state.query_attempts].every(Number.isFinite)
        || state.deadline < state.started_at || state.deadline - state.started_at > 25000
        || !Number.isInteger(state.query_attempts) || state.query_attempts < 0) throw new Error('The saved Demo wait state is invalid.');
    schedule = { state, single_probe: state.deadline <= now,
      save: () => store.write(waitFile, { fingerprint, state }) };
    schedule.save();
  }
  const verification = { ...await waitForReplayEvents(query, scope.projectId, scope.receipt, scope.costPerOrder,
    budgetMs, delayMs, schedule), cache_hit: false };
  if (verification.state === 'verified') store.write(file, { fingerprint, verification });
  return verification;
}

/** Match every outcome to its exposed account and reject conflicting order values. */
export function summarizeReplay(rows: unknown[][], receipt: ReplayReceipt, costPerOrder: number): EventVerification['results'] {
  if (!validReplayAssignments(receipt)) throw new Error('The saved Demo replay has invalid assignments.');
  const expected = new Set<string>();
  const identity = (event: string, account: string, group = '') => JSON.stringify([event, account, group]);
  for (const arm of Object.values(receipt.arms)) {
    for (const account of arm.exposed_account_ids) expected.add(identity('te_experiment_exposure', account, arm.group_id));
    for (const account of arm.coupon_claim_account_ids) expected.add(identity('demo_coupon_claim', account));
    for (const account of arm.paid_account_ids) expected.add(identity('payment_success', account));
  }
  if (!expected.size || !Number.isFinite(costPerOrder) || costPerOrder < 0) throw new Error('Invalid Demo replay expectations.');
  const found = new Set<string>();
  const orders = new Map<string, { account: string; amount: number }>();
  const expectedPayments = receipt.payments && new Map(receipt.payments.map(payment => [payment.order_id, payment]));
  for (const row of rows) {
    if (!Array.isArray(row)) throw new Error('Invalid Demo event row.');
    const [event, account, group, order, amount, currency] = row;
    if (typeof event !== 'string' || typeof account !== 'string' || typeof group !== 'string') throw new Error('Invalid Demo event identity.');
    const key = identity(event, account, event === 'te_experiment_exposure' ? String(group) : '');
    if (!expected.has(key)) throw new Error('Demo replay contains an unexpected event or account.');
    found.add(key);
    if (event !== 'payment_success') continue;
    if (currency !== receipt.currency || typeof order !== 'string' || !order.trim()
        || (typeof amount !== 'number' && typeof amount !== 'string') || amount === ''
        || (typeof amount === 'string' && !amount.trim()) || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
      throw new Error('Demo payment has an invalid order, amount or currency.');
    }
    if (expectedPayments) {
      const saved = expectedPayments.get(order);
      if (!saved || saved.account_id !== account || saved.amount !== Number(amount) || saved.currency !== currency) {
        throw new Error('Demo payment differs from the saved replay.');
      }
    }
    const previous = orders.get(order);
    if (previous && (previous.account !== account || previous.amount !== Number(amount))) {
      throw new Error('Demo order has conflicting payment values.');
    }
    orders.set(order, { account, amount: Number(amount) });
  }
  if (found.size !== expected.size || (expectedPayments && orders.size !== expectedPayments.size)) return undefined;
  if (new Set([...orders.values()].map(order => order.account)).size !== orders.size) {
    throw new Error('Demo replay contains more than one order per buyer.');
  }
  const result = {} as NonNullable<EventVerification['results']>;
  for (const name of ['control', 'treatment'] as const) {
    const arm = receipt.arms[name];
    const exposed = new Set(arm.exposed_account_ids);
    const assigned = new Set(arm.assigned_account_ids ?? arm.exposed_account_ids);
    if (exposed.size !== arm.exposed_account_ids.length || [...exposed].some(a => !assigned.has(a))
        || [...arm.paid_account_ids, ...arm.coupon_claim_account_ids].some(a => !exposed.has(a))) {
      throw new Error('Demo outcomes do not match the exposed audience.');
    }
    const paid = [...orders.values()].filter(order => exposed.has(order.account));
    const buyers = new Set(paid.map(order => order.account)).size;
    const revenue = Math.round(paid.reduce((sum, order) => sum + order.amount, 0) * 100) / 100;
    const costs = Math.round(paid.length * costPerOrder * 100) / 100;
    result[name] = { assigned: assigned.size, exposed: exposed.size,
      coupon_claims: new Set(arm.coupon_claim_account_ids).size, buyers,
      conversion_rate: exposed.size ? buyers / exposed.size : null, orders: paid.length,
      revenue, costs, profit: Math.round((revenue - costs) * 100) / 100,
      remaining_follow_up: assigned.size - buyers };
  }
  if (receipt.arms.control.group_id === receipt.arms.treatment.group_id
      || receipt.arms.control.exposed_account_ids.some(a => receipt.arms.treatment.exposed_account_ids.includes(a))) {
    throw new Error('Demo experiment arms overlap.');
  }
  return result;
}

/** Resolve metadata once per invocation, then poll only the bounded event query. */
export async function waitForReplayEvents(query: Query, projectId: number, receipt: ReplayReceipt,
  costPerOrder: number, budgetMs = 25_000, delayMs?: number, schedule?: SettledReplayWait): Promise<EventVerification> {
  const started = Date.now();
  const deadline = schedule ? (schedule.single_probe ? started + 10000 : schedule.state.deadline) : started + budgetMs;
  let waited = 0;
  const waitUntil = async (target: number) => {
    const duration = Math.max(0, Math.min(target, deadline) - Date.now());
    if (duration) { const begin = Date.now(); await delay(duration); waited += Date.now() - begin; }
  };
  const pending = () => ({ state: 'pending' as const, query_attempts: attempts, elapsed_ms: Date.now() - started,
    ...(schedule ? { wait_ms: waited, total_query_attempts: schedule.state.query_attempts,
      poll_after_ms: Math.max(1, schedule.state.next_query_at - Date.now()) } : {}) });
  const signal = () => AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  let attempts = 0;
  try {
    if (schedule) {
      if (schedule.single_probe && Date.now() < schedule.state.next_query_at) return pending();
      await waitUntil(schedule.state.next_query_at);
      if (Date.now() >= deadline) return pending();
    }
    const source = await resolveEventSource((id, input) => query(id, input, signal()), projectId);
    const group = source.eventColumns.has('#experiment_group_id') ? 'e."#experiment_group_id"' : 'e.experiment_group_id';
    const experiment = source.eventColumns.has('#experiment_id') ? 'e."#experiment_id"' : 'e.experiment_id';
    const required = ['order_id', 'amount', 'currency', 'demo_run_id', 'plg_sample_id', 'item_id'];
    if (required.some(column => !source.eventColumns.has(column))) {
      throw new MissingReplayFieldsError('The Demo event view is missing replay verification fields.');
    }
    if (!['#experiment_id', 'experiment_id'].some(c => source.eventColumns.has(c))
        || !['#experiment_group_id', 'experiment_group_id'].some(c => source.eventColumns.has(c))) {
      throw new Error('The authorized Demo view is missing the fields required to verify experiment exposure.');
    }
    const dates = replayReportDates(receipt);
    const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
    const sql = `SELECT DISTINCT e."$part_event", CAST(${source.account} AS varchar),
      CASE WHEN e."$part_event" = 'te_experiment_exposure' THEN CAST(${group} AS varchar) ELSE '' END,
      CAST(e.order_id AS varchar), CAST(e.amount AS varchar), e.currency FROM ${source.from}
      WHERE e."$part_date" BETWEEN ${sqlString(shift(dates.start_time, -1))} AND ${sqlString(shift(dates.end_time, 1))}
      AND ((e."$part_event" = 'te_experiment_exposure' AND CAST(${experiment} AS varchar) = ${sqlString(receipt.experiment_id)})
        OR (e.demo_run_id = ${sqlString(receipt.run_id)} AND e.plg_sample_id = ${sqlString(receipt.sample_id)}
          AND e.item_id = ${sqlString(receipt.item_id)} AND e."$part_event" IN ('payment_success', 'demo_coupon_claim')))`;
    const previewRows = Math.max(100, 1 + Object.values(receipt.arms).reduce((count, arm) =>
      count + arm.exposed_account_ids.length + arm.coupon_claim_account_ids.length + arm.paid_account_ids.length, 0));
    do {
      attempts++;
      if (schedule) {
        schedule.state.query_attempts++;
        schedule.state.next_query_at = Date.now() + (schedule.state.query_attempts === 1 ? 4000 : 8000);
        schedule.save();
      }
      try {
        const response = await query('analysis.adhoc.run', { project_id: projectId, model_type: 'sql',
          definition: { sql }, use_cache: false, preview_rows: previewRows }, signal());
        if (response?.has_more !== false || !Array.isArray(response.rows)) {
          throw new Error('The Demo event query did not return a complete result.');
        }
        const results = summarizeReplay(response.rows, receipt, costPerOrder);
        if (results) return { state: 'verified', query_attempts: attempts, elapsed_ms: Date.now() - started, results,
          ...(schedule ? { wait_ms: waited, total_query_attempts: schedule.state.query_attempts } : {}) };
      } catch (error) {
        // Metadata can arrive before the warehouse exposes a newly ingested replay field.
        const missing = error instanceof CapabilityGatewayError && error.code === 'QUERY_FAILED'
          && error.type === 'api' && error.httpStatus !== 401 && error.httpStatus !== 403
          ? /\bColumn ['"]e\.([#a-zA-Z0-9_]+)['"] cannot be resolved\b/.exec(error.message)?.[1] : undefined;
        if (!missing || ![...required, '#experiment_id', 'experiment_id', '#experiment_group_id', 'experiment_group_id']
          .includes(missing) || !source.eventColumns.has(missing)) throw error;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      if (schedule) {
        schedule.state.next_query_at = Date.now() + (schedule.state.query_attempts === 1 ? 4000 : 8000);
        schedule.save();
        if (schedule.single_probe) break;
        await waitUntil(schedule.state.next_query_at);
      } else await delay(Math.min(delayMs ?? Math.min(1000 * 2 ** (attempts - 1), 4000), remaining));
    } while (Date.now() < deadline);
  } catch (error) {
    if (!(error instanceof DOMException && ['TimeoutError', 'AbortError'].includes(error.name))) throw error;
  }
  return pending();
}
