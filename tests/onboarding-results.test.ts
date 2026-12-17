import assert from 'node:assert/strict';
import { CapabilityGatewayError } from '../src/core/capability-api.js';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { summarizeReplay, verifyReplay, waitForReplayEvents, type ReplayReceipt } from '../src/core/onboarding/experiment-results.js';
import { waitForReplayStart } from '../src/core/onboarding/experiment-replay.js';
import { waitForExperimentSampleSize } from '../src/core/onboarding/experiment-report-wait.js';

import { OnboardingStore } from '../src/core/onboarding/session-store.js';
import { verifyOnboardingExperimentReport } from '../src/core/onboarding/progress.js';

const generator = fileURLToPath(new URL('../skills/ae-onboarding/scripts/generate.mjs', import.meta.url));
for (const [sample, item] of [['star-island', 'starlight-bundle'], ['season-pass', 'season-pass-item']]) {
  for (const scenario of ['item-coupon', 'checkout-recovery']) {
    for (const currency of ['CNY', 'USD']) {
      test(`persisted results reconcile generated ${sample}/${scenario}/${currency}`, async t => {
        const dir = mkdtempSync(join(tmpdir(), 'ae-result-matrix-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const cohort = join(dir, 'cohort.json');
        writeFileSync(cohort, JSON.stringify(Array.from({ length: 28 }, (_, i) => `${sample}-user-${i + 1}`)));
        const end = new Date();
        const args = { phase: 'plg-experiment-today', 'cohort-file': cohort, 'sample-id': sample, 'item-id': item,
          'run-id': '7'.repeat(32), 'experiment-id': 'exp', 'control-id': 'a', 'treatment-id': 'b',
          'experiment-type': scenario, currency, start: new Date(end.getTime() - 5000).toISOString(),
          end: end.toISOString(), timezone: '+00:00', 'output-dir': join(dir, 'replay') };
        const generated = spawnSync(process.execPath, [generator, ...Object.entries(args).map(([k, v]) => `--${k}=${v}`)], { encoding: 'utf8' });
        assert.equal(generated.status, 0, generated.stderr);
        const receipt: ReplayReceipt = JSON.parse(readFileSync(join(dir, 'replay', 'plg-experiment-receipt.json'), 'utf8'));
        const rows = readFileSync(join(dir, 'replay', 'replay.jsonl'), 'utf8').trim().split('\n').map(line => {
          const e = JSON.parse(line);
          return [e.event_name, e.account_id, e.experiment_group_id ?? '', e.order_id ?? null, e.amount ?? null, e.currency ?? null];
        });
        const results = summarizeReplay(rows, receipt, 50)!;
        assert.ok(results);
        const store = new OnboardingStore(join(dir, 'store'));
        const host = currency === 'USD' ? 'https://ae-web-global.thinkingai.io' : 'https://ae-web.thinkingai.cn';
        const sessionId = '10000000-1000-4000-8000-100000000001';
        store.save({ schema_version: 1, id: sessionId, host, choice: 'demo', sample_id: sample,
          project_id: 1, credential_key: 'matrix-account', updated_at: new Date().toISOString(),
          ready_demo: { project_id: 8, sample_id: sample, item_id: item } });
        store.write(`experiment-plan-${receipt.run_id}.json`, { phase: 'ready', session_id: sessionId,
          run_id: receipt.run_id, host, demo_project_id: 8, sample_id: sample, item_id: item,
          experiment_type: scenario, plan: { currency, cost_per_paid_order: 50 } });
        store.write(`experiment-replay-${receipt.run_id}.json`, receipt);
        store.write(`experiment-launch-${receipt.run_id}.json`, { experiment_id: 'exp', experiment_status: 'running',
          replay: { status: 'receiver_accepted' } });
        const calls: string[] = [];
        const query = async (id: string) => {
          calls.push(id);
          if (id === 'analysis.plg_onboarding.progress') return { state: 'completed', run_id: 'old-run' };
          if (id === 'analysis.sql_table.list') return { items: [{ sql_reference: '"hive"."ta"."events"', table_type: 'eventView' }], has_more: false };
          if (id === 'analysis.sql_table.columns') return { columns: columns.map(column => ({ column })) };
          assert.equal(id, 'analysis.adhoc.run');
          return { rows, has_more: false };
        };
        const scope = { host, projectId: 8, credential: 'matrix-account', receipt, costPerOrder: 50 };
        const verified = await verifyReplay(store, query, scope);
        assert.deepEqual(verified.results, results);
        assert.equal(verified.cache_hit, false);
        const deps = { capability: async (_host: string, id: string) => query(id), credentialKey: () => 'matrix-account' };
        calls.length = 0;
        const report = await verifyOnboardingExperimentReport(store, deps, host, sessionId, receipt.run_id);
        assert.equal(report.report_status, 'ready');
        assert.equal((report.event_verification as { cache_hit: boolean }).cache_hit, true);
        assert.deepEqual(calls, ['analysis.plg_onboarding.progress']);
        const arms = (report.report as { arms: Record<string, { revenue: number; payment_rate: number }> }).arms;
        assert.equal(arms.treatment.revenue, results.treatment.revenue);
        assert.equal(arms.control.payment_rate, results.control.conversion_rate);
        store.remove(`experiment-verification-${receipt.run_id}.json`);
        await verifyOnboardingExperimentReport(store, deps, host, sessionId, receipt.run_id);
        calls.length = 0;
        const reused = await verifyReplay(store, query, scope);
        assert.equal(reused.cache_hit, true);
        assert.equal(reused.query_attempts, 0);
        assert.deepEqual(reused.results, results);
        assert.deepEqual(calls, []);

        for (const arm of ['control', 'treatment'] as const) {
          const expected = receipt.arms[arm];
          const price = scenario === 'item-coupon' && arm === 'treatment' ? 80 : 100;
          assert.equal(results[arm].assigned, expected.assigned_account_ids!.length);
          assert.equal(results[arm].exposed, expected.exposed_account_ids.length);
          assert.equal(results[arm].buyers, expected.paid_account_ids.length);
          assert.equal(results[arm].coupon_claims, expected.coupon_claim_account_ids.length);
          assert.equal(results[arm].revenue, expected.paid_account_ids.length * price);
          assert.equal(results[arm].costs, expected.paid_account_ids.length * 50);
          assert.equal(results[arm].profit, expected.paid_account_ids.length * (price - 50));
        }
        assert.deepEqual(summarizeReplay([...rows, ...rows], receipt, 50), results);
        const legacy = { ...receipt, payments: undefined };
        assert.deepEqual(summarizeReplay(rows, legacy, 50), results);
        const extra = [...rows.find(row => row[0] === 'payment_success')!]; extra[3] = 'extra-order';
        assert.throws(() => summarizeReplay([...rows, extra], legacy, 50), /more than one order/);
        assert.equal(summarizeReplay(rows.slice(1), receipt, 50), undefined);
        const payment = rows.find(row => row[0] === 'payment_success')!;
        assert.throws(() => summarizeReplay([...rows, [...payment.slice(0, 5), 'EUR']], receipt, 50), /currency/);
        const altered = rows.map(row => row === payment ? [...row.slice(0, 4), 999, row[5]] : row);
        assert.throws(() => summarizeReplay(altered, receipt, 50), /differs/);
        const conflicting = [...payment]; conflicting[4] = 999;
        assert.throws(() => summarizeReplay([...rows, conflicting], receipt, 50), /conflicting|differs/);
      });
    }
  }
}

const receipt: ReplayReceipt = { run_id: 'run', experiment_id: 'exp', sample_id: 'star-island', item_id: 'starlight-bundle',
  currency: 'CNY', start: '2026-12-03T00:00:00Z', end: '2026-12-03T00:01:00Z', timezone: '+08:00',
  arms: { control: { group_id: 'a', exposed_account_ids: ['alice'], coupon_claim_account_ids: [], paid_account_ids: [] },
    treatment: { group_id: 'b', exposed_account_ids: [], coupon_claim_account_ids: [], paid_account_ids: [] } } };
const columns = ['#event_time', '$part_date', '$part_event', '#account_id', 'plg_seed_event_id', 'plg_sample_id',
  'item_id', '#experiment_id', '#experiment_group_id', 'demo_run_id', 'order_id', 'amount', 'currency'];
function queryFixture(responses: unknown[][][]) {
  const calls: string[] = [];
  return { calls, query: async (id: string, input: Record<string, any>) => {
    calls.push(id);
    if (id === 'analysis.sql_table.list') return { items: [{ sql_reference: '"hive"."ta"."events"', table_type: 'eventView' }], has_more: false };
    if (id === 'analysis.sql_table.columns') return { columns: columns.map(column => ({ column })) };
    assert.match(input.definition.sql, /e.demo_run_id = 'run'/);
    assert.match(input.definition.sql, /CAST\(e\."#experiment_id" AS varchar\) = 'exp'/);
    assert.equal(input.use_cache, false);
    return { rows: responses.length > 1 ? responses.shift() : responses[0], has_more: false };
  } };
}

test('events poll bounded queries, discover metadata once, and handle zero exposure safely', async () => {
  const f = queryFixture([[], [['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  const result = await waitForReplayEvents(f.query, 8, receipt, 50, 1000, 1);
  assert.equal(result.state, 'verified');
  assert.equal(result.query_attempts, 2);
  assert.equal(f.calls.filter(id => id === 'analysis.sql_table.list').length, 1);
  assert.equal(result.results!.treatment.conversion_rate, null);
  assert.equal(result.results!.control.revenue, 0);
});

test('events remain pending when incomplete and reject truncated or mismatched rows', async () => {
  const f = queryFixture([[]]);
  assert.equal((await waitForReplayEvents(f.query, 8, receipt, 50, 0)).state, 'pending');
  await assert.rejects(waitForReplayEvents(async (id, input) => id === 'analysis.adhoc.run'
    ? { rows: [], has_more: true } : f.query(id, input), 8, receipt, 50), /complete result/);
  assert.throws(() => summarizeReplay([['te_experiment_exposure', 'alice', 'wrong']], receipt, 50), /unexpected/);
  await assert.rejects(waitForReplayEvents(async () => { throw new Error('permission denied'); }, 8, receipt, 50), /permission denied/);
});

test('a pending report can be cancelled as soon as event verification finishes', async () => {
  const stop = new AbortController();
  let queried = false;
  const report = waitForExperimentSampleSize(async () => { queried = true; return { report: { has_data: false } }; },
    { project_id: 8, exp_id: 'exp', start_time: '2026-12-03', end_time: '2026-12-03' }, 25000, 5000, stop.signal);
  const f = queryFixture([[['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  try { assert.equal((await waitForReplayEvents(f.query, 8, receipt, 50)).state, 'verified'); }
  finally { stop.abort(); }
  assert.equal((await report).phase, 'pending');
  assert.equal(queried, true);
});

test('event query timeouts remain resumable without swallowing permission failures', async () => {
  const f = queryFixture([[]]);
  const response = await waitForReplayEvents(async (id, input) => {
    if (id === 'analysis.adhoc.run') throw new DOMException('Timed out', 'TimeoutError');
    return f.query(id, input);
  }, 8, receipt, 50);
  assert.equal(response.state, 'pending');
  assert.equal(response.query_attempts, 1);
});

test('report cancellation interrupts an in-flight query', async () => {
  const stop = new AbortController();
  const report = waitForExperimentSampleSize(async (_input, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }), { project_id: 8, exp_id: 'exp', start_time: '2026-12-03', end_time: '2026-12-03' }, 25000, 5000, stop.signal);
  stop.abort();
  assert.equal((await report).phase, 'pending');
});


test('adaptive polling starts at one second and backs off while reusing metadata', async () => {
  const times: number[] = [];
  const f = queryFixture([[], [], [], [['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  const result = await waitForReplayEvents(async (id, input) => {
    if (id === 'analysis.adhoc.run') times.push(performance.now());
    return f.query(id, input);
  }, 8, receipt, 50, 9000);
  assert.equal(result.state, 'verified');
  assert.equal(result.query_attempts, 4);
  assert.ok(times[1] - times[0] >= 900);
  assert.ok(times[2] - times[1] >= 1900);
  assert.ok(times[3] - times[2] >= 3900);
  assert.equal(f.calls.filter(id => id === 'analysis.sql_table.columns').length, 1);
});

test('incomplete events respect the wait budget and can resume without caching partial results', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ae-pending-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new OnboardingStore(dir);
  const f = queryFixture([[]]);
  const scope = { host: 'https://ae-web.thinkingai.cn', projectId: 8, credential: 'account', receipt, costPerOrder: 50 };
  const start = performance.now();
  assert.equal((await verifyReplay(store, f.query, scope, 30)).state, 'pending');
  assert.ok(performance.now() - start < 1000);
  assert.equal(f.calls.filter(id => id === 'analysis.adhoc.run').length, 1);
  assert.equal(store.read('experiment-verification-run.json'), undefined);
  const ready = queryFixture([[['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  assert.equal((await verifyReplay(store, ready.query, scope)).state, 'verified');
  assert.equal((await verifyReplay(store, ready.query, scope)).cache_hit, true);
  const before = ready.calls.length;
  for (const changed of [{ ...scope, credential: 'other-account' }, { ...scope, host: 'https://other.invalid' },
    { ...scope, projectId: 9 }, { ...scope, costPerOrder: 25 },
    { ...scope, receipt: { ...receipt, end: '2026-12-03T00:02:00Z' } }]) {
    assert.equal((await verifyReplay(store, ready.query, changed)).cache_hit, false);
  }
  assert.equal(ready.calls.length - before, 15);
});


test('only a verified replay column missing from the warehouse is retried within the wait budget', async () => {
  const f = queryFixture([[['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  let queries = 0;
  const result = await waitForReplayEvents(async (id, input) => {
    if (id === 'analysis.adhoc.run' && ++queries === 1) {
      throw new CapabilityGatewayError("line 13:174: Column 'e.demo_run_id' cannot be resolved", 'QUERY_FAILED', 500);
    }
    return f.query(id, input);
  }, 8, receipt, 50, 1000, 1);
  assert.equal(result.state, 'verified');
  assert.equal(result.query_attempts, 2);
  assert.equal(f.calls.filter(id => id === 'analysis.sql_table.list').length, 1);
  for (const error of [
    new CapabilityGatewayError("Column 'e.unknown' cannot be resolved", 'QUERY_FAILED', 500),
    new CapabilityGatewayError("Column 'e.demo_run_id' cannot be resolved", 'QUERY_FAILED', 403),
    new CapabilityGatewayError("Column 'e.demo_run_id' cannot be resolved", 'QUERY_FAILED', 500, undefined, undefined, 'validation'),
    new CapabilityGatewayError('Access denied', 'QUERY_FAILED', 500),
  ]) {
    await assert.rejects(waitForReplayEvents(async (id, input) => {
      if (id === 'analysis.adhoc.run') throw error;
      return f.query(id, input);
    }, 8, receipt, 50), error);
  }
  const pending = await waitForReplayEvents(async (id, input) => {
    if (id === 'analysis.adhoc.run') throw new CapabilityGatewayError("Column 'e.demo_run_id' cannot be resolved", 'QUERY_FAILED', 500);
    return f.query(id, input);
  }, 8, receipt, 50, 20);
  assert.equal(pending.state, 'pending');
});


test('settled verification persists its initial delay and deadline across invocations', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ae-settled-wait-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new OnboardingStore(dir);
  const f = queryFixture([[['te_experiment_exposure', 'alice', 'a', null, null, null]]]);
  const scope = { host: 'https://ae-web.thinkingai.cn', projectId: 8, credential: 'account', receipt, costPerOrder: 50 };
  const pending = await verifyReplay(store, f.query, scope, 30, undefined, { acceptedAt: new Date().toISOString() });
  assert.equal(pending.state, 'pending');
  assert.equal(pending.query_attempts, 0);
  assert.deepEqual(f.calls, []);
  const saved = store.read<any>('experiment-wait-run.json')!;
  assert.ok(saved.state.next_query_at - saved.state.started_at >= 2900);
  assert.equal(saved.state.deadline - saved.state.started_at, 30);
  const again = await verifyReplay(store, f.query, scope, 25000, undefined, {});
  assert.equal(again.state, 'pending');
  assert.deepEqual(store.read('experiment-wait-run.json'), saved);
  assert.deepEqual(f.calls, []);
  saved.state.next_query_at = Date.now() - 1;
  store.write('experiment-wait-run.json', saved);
  const ready = await verifyReplay(store, f.query, scope, 25000, undefined, {});
  assert.equal(ready.state, 'verified');
  assert.equal(ready.query_attempts, 1);
  assert.equal(ready.wait_ms, 0);
  assert.equal((await verifyReplay(store, f.query, scope, 25000, undefined, {})).cache_hit, true);
});

test('settled retries record four then eight second gaps without resetting the budget', async () => {
  const f = queryFixture([[]]);
  const state = { started_at: Date.now(), deadline: Date.now() + 30, next_query_at: Date.now(), query_attempts: 0 };
  const schedule = { state, save: () => {}, single_probe: false };
  const pending = await waitForReplayEvents(f.query, 8, receipt, 50, 25000, undefined, schedule);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.query_attempts, 1);
  assert.ok(state.next_query_at - Date.now() > 3900);
  state.next_query_at = Date.now() - 1;
  schedule.single_probe = true;
  const continued = await waitForReplayEvents(f.query, 8, receipt, 50, 25000, undefined, schedule);
  assert.equal(continued.query_attempts, 1);
  assert.equal(continued.total_query_attempts, 2);
  assert.ok(state.next_query_at - Date.now() > 7900);
});

test('startup waiting checks the same running experiment and rejects invalid or excessive clock gaps', async () => {
  let clock = Date.now();
  const original = { exp_id: 'exp', status: 'running', start_time: new Date(clock + 200).toISOString() };
  const waits: number[] = [];
  let reads = 0;
  const sleep = async (ms: number) => { waits.push(ms); clock += ms; };
  const item = await waitForReplayStart(original, async signal => { signal.throwIfAborted(); reads++; return original; }, () => clock, sleep);
  assert.equal(item, original);
  assert.deepEqual(waits, [300]);
  assert.equal(reads, 1);
  await assert.rejects(waitForReplayStart({ ...original, start_time: new Date(clock + 6000).toISOString() },
    async () => original, () => clock, sleep), /still in the future/);
  await assert.rejects(waitForReplayStart({ ...original, start_time: 'invalid' }, async () => original, () => clock, sleep), /valid start time/);
  await assert.rejects(waitForReplayStart({ ...original, start_time: new Date(clock + 200).toISOString() },
    async () => ({ ...original, exp_id: 'other' }), () => clock, sleep), /changed/);
});
