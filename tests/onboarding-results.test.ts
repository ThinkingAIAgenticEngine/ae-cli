import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { summarizeReplay, waitForReplayEvents, type ReplayReceipt } from '../src/core/onboarding/experiment-results.js';
import { waitForExperimentSampleSize } from '../src/core/onboarding/experiment-report-wait.js';

const generator = fileURLToPath(new URL('../skills/ae-onboarding/scripts/generate.mjs', import.meta.url));
for (const [sample, item] of [['star-island', 'starlight-bundle'], ['season-pass', 'season-pass-item']]) {
  for (const scenario of ['item-coupon', 'checkout-recovery']) {
    for (const currency of ['CNY', 'USD']) {
      test(`persisted results reconcile generated ${sample}/${scenario}/${currency}`, t => {
        const dir = mkdtempSync(join(tmpdir(), 'ae-result-matrix-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const cohort = join(dir, 'cohort.json');
        writeFileSync(cohort, JSON.stringify(Array.from({ length: 28 }, (_, i) => `${sample}-user-${i + 1}`)));
        const end = new Date();
        const args = { phase: 'plg-experiment-today', 'cohort-file': cohort, 'sample-id': sample, 'item-id': item,
          'run-id': 'result-test', 'experiment-id': 'exp', 'control-id': 'a', 'treatment-id': 'b',
          'experiment-type': scenario, currency, start: new Date(end.getTime() - 5000).toISOString(),
          end: end.toISOString(), timezone: 'UTC', 'output-dir': join(dir, 'replay') };
        const generated = spawnSync(process.execPath, [generator, ...Object.entries(args).map(([k, v]) => `--${k}=${v}`)], { encoding: 'utf8' });
        assert.equal(generated.status, 0, generated.stderr);
        const receipt: ReplayReceipt = JSON.parse(readFileSync(join(dir, 'replay', 'plg-experiment-receipt.json'), 'utf8'));
        const rows = readFileSync(join(dir, 'replay', 'replay.jsonl'), 'utf8').trim().split('\n').map(line => {
          const e = JSON.parse(line);
          return [e.event_name, e.account_id, e.experiment_group_id ?? '', e.order_id ?? null, e.amount ?? null, e.currency ?? null];
        });
        const results = summarizeReplay(rows, receipt, 50)!;
        assert.ok(results);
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
