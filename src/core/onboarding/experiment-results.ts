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
  query_attempts: number;
  elapsed_ms: number;
  results?: { control: ArmResult; treatment: ArmResult };
}

/** Match every outcome to its exposed account and reject conflicting order values. */
export function summarizeReplay(rows: unknown[][], receipt: ReplayReceipt, costPerOrder: number): EventVerification['results'] {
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
    const [event, account, group, order, amount, currency] = row;
    if (typeof event !== 'string' || typeof account !== 'string') throw new Error('Invalid Demo event identity.');
    const key = identity(event, account, event === 'te_experiment_exposure' ? String(group) : '');
    if (!expected.has(key)) throw new Error('Demo replay contains an unexpected event or account.');
    found.add(key);
    if (event !== 'payment_success') continue;
    if (currency !== receipt.currency || typeof order !== 'string' || !order.trim()
        || amount === null || amount === '' || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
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
  costPerOrder: number, budgetMs = 25_000, delayMs = 5_000): Promise<EventVerification> {
  const started = Date.now();
  const deadline = started + budgetMs;
  const signal = () => AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  let attempts = 0;
  try {
    const source = await resolveEventSource((id, input) => query(id, input, signal()), projectId);
    const group = source.eventColumns.has('#experiment_group_id') ? 'e."#experiment_group_id"' : 'e.experiment_group_id';
    const experiment = source.eventColumns.has('#experiment_id') ? 'e."#experiment_id"' : 'e.experiment_id';
    const required = ['order_id', 'amount', 'currency', 'demo_run_id', 'plg_sample_id', 'item_id'];
    if (required.some(column => !source.eventColumns.has(column))
        || !['#experiment_id', 'experiment_id'].some(c => source.eventColumns.has(c))
        || !['#experiment_group_id', 'experiment_group_id'].some(c => source.eventColumns.has(c))) {
      throw new Error('The Demo event view is missing replay verification fields.');
    }
    const dates = replayReportDates(receipt);
    const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
    const sql = `SELECT DISTINCT e."$part_event", CAST(${source.account} AS varchar),
      CASE WHEN e."$part_event" = 'te_experiment_exposure' THEN CAST(${group} AS varchar) ELSE '' END,
      e.order_id, e.amount, e.currency FROM ${source.from}
      WHERE e."$part_date" BETWEEN ${sqlString(shift(dates.start_time, -1))} AND ${sqlString(shift(dates.end_time, 1))}
      AND ((e."$part_event" = 'te_experiment_exposure' AND CAST(${experiment} AS varchar) = ${sqlString(receipt.experiment_id)})
        OR (e.demo_run_id = ${sqlString(receipt.run_id)} AND e.plg_sample_id = ${sqlString(receipt.sample_id)}
          AND e.item_id = ${sqlString(receipt.item_id)} AND e."$part_event" IN ('payment_success', 'demo_coupon_claim')))`;
    const previewRows = Math.max(100, 1 + Object.values(receipt.arms).reduce((count, arm) =>
      count + arm.exposed_account_ids.length + arm.coupon_claim_account_ids.length + arm.paid_account_ids.length, 0));
    do {
      attempts++;
      const response = await query('analysis.adhoc.run', { project_id: projectId, model_type: 'sql',
        definition: { sql }, use_cache: false, preview_rows: previewRows }, signal());
      if (response?.has_more !== false || !Array.isArray(response.rows)) {
        throw new Error('The Demo event query did not return a complete result.');
      }
      const results = summarizeReplay(response.rows, receipt, costPerOrder);
      if (results) return { state: 'verified', query_attempts: attempts, elapsed_ms: Date.now() - started, results };
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await delay(Math.min(delayMs, remaining));
    } while (Date.now() < deadline);
  } catch (error) {
    if (!(error instanceof DOMException && ['TimeoutError', 'AbortError'].includes(error.name))) throw error;
  }
  return { state: 'pending', query_attempts: attempts, elapsed_ms: Date.now() - started };
}
