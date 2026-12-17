import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { safeJsonParse } from '../src/core/json-utils.js';
import { DEMO_PREPARE_OVERVIEW, onboardingDemoCurrency } from '../src/core/onboarding/contracts.js';
import { isOnboardingProgressHost, verifyAndCompleteProgress, type OnboardingProgress } from '../src/core/onboarding/progress.js';
import { OnboardingRuntime } from '../src/core/onboarding/runtime.js';
import { OnboardingStore } from '../src/core/onboarding/session-store.js';

const overseasTestHost = 'https://plg-test-overseas-web.thinkingai.io';

test('shared progress uses the production product origins and the overseas test origin', () => {
  assert.equal(isOnboardingProgressHost('https://ae-web.thinkingai.cn/'), true);
  assert.equal(isOnboardingProgressHost('https://ae-web-global.thinkingai.io'), true);
  assert.equal(isOnboardingProgressHost(overseasTestHost + '/'), true);
  assert.equal(isOnboardingProgressHost('http://ae-web.thinkingai.cn'), false);
  assert.equal(isOnboardingProgressHost('https://ae-web.thinkingai.cn.example.org'), false);
  assert.equal(isOnboardingProgressHost(overseasTestHost + '.example.org'), false);
  assert.equal(isOnboardingProgressHost(overseasTestHost + ':8443'), false);
  assert.equal(isOnboardingProgressHost('https://plg-test-web.thinkingai.cn'), false);
  assert.equal(onboardingDemoCurrency(overseasTestHost, 'cn'), 'USD');
});

test('an existing overseas test account can check and start versioned onboarding on its own host', async t => {
  const root = mkdtempSync(join(tmpdir(), 'ae-onboarding-progress-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const progressActions: Array<Record<string, unknown>> = [];
  let signedIn = false;
  const runtime = new OnboardingRuntime(new OnboardingStore(root), {
    activeHost: () => overseasTestHost,
    authenticated: host => signedIn && host === overseasTestHost,
    credentialKey: () => 'test-credential',
    compatibility: async () => undefined,
    open: () => { throw new Error('The authenticated flow must not open a browser'); },
    capability: async (host, id, input) => {
      assert.equal(host, overseasTestHost);
      switch (id) {
        case 'analysis.plg_onboarding.progress':
          progressActions.push(input);
          if (input.action === 'start') return { state: 'in_progress', version: 2, journey_id: 'test-journey' };
          if (input.action === 'check_demo') return { state: 'ready' };
          return { state: 'not_started', version: 2 };
        case 'project.plg_demo.context':
          return { business_project: { project_id: 7 }, recommended_sample: 'star-island' };
        case DEMO_PREPARE_OVERVIEW:
          assert.deepEqual(input, { sample_id: 'star-island', wait_ms: 0 });
          return { status: 'ready', project_id: 40, sample_id: 'star-island', item_id: 'starlight-bundle', overview: {} };
        default:
          throw new Error(id);
      }
    },
  });
  assert.deepEqual(await runtime.invoke('progress', { host: overseasTestHost }), { state: 'disabled' });
  assert.deepEqual(progressActions, []);
  signedIn = true;
  assert.deepEqual(await runtime.invoke('progress', { host: overseasTestHost }), { state: 'not_started', version: 2 });
  assert.deepEqual(progressActions, [{ action: 'status' }]);
  const result = await runtime.invoke('run', { choice: 'demo' });
  assert.equal(result.demo_project_id, 40);
  assert.deepEqual(progressActions, [
    { action: 'status' }, { action: 'status' }, { action: 'start', version: 2 }, { action: 'check_demo', demo_project_id: 40 },
  ]);
});

const exposureSchemas = [
  { label: 'legacy exposure columns', host: 'https://ae-web.thinkingai.cn', currency: 'CNY',
    columns: ['experiment_id', 'experiment_group_id'], refs: ['e.experiment_id', 'e.experiment_group_id'] },
  { label: 'reserved exposure columns', host: 'https://ae-web-global.thinkingai.io', currency: 'USD',
    columns: ['#experiment_id', '#experiment_group_id'], refs: ['e."#experiment_id"', 'e."#experiment_group_id"'] },
];

for (const { label, host, currency, columns, refs } of exposureSchemas) {
  test(`a shared experiment with ${label} completes only after the recorded exposures and outcomes are persisted`, async () => {
    const run = '1'.repeat(32);
    const checkpoint = {
      state: 'in_progress', run_id: run, journey_id: 'journey', demo_project_id: 9, experiment_id: 'exp-1',
      receipt: {
        sample_id: 'star-island', item_id: 'bundle', currency, timezone: '+08:00',
        start: '2026-11-23T12:00:00Z', end: '2026-11-23T12:00:05Z',
        arms: {
          control: { group_id: 'a', exposed_account_ids: ['alice'], paid_account_ids: [], coupon_claim_account_ids: [] },
          treatment: { group_id: 'b', exposed_account_ids: ['bob'],
            paid_account_ids: ['bob'], coupon_claim_account_ids: ['bob'] },
        },
      },
    };
    const rows = [
      ['te_experiment_exposure', 'alice', 'a'],
      ['te_experiment_exposure', 'bob', 'b'],
      ['demo_coupon_claim', 'bob', ''],
    ];
    let completed = false;
    const capability = async (_host: string, id: string, input: Record<string, unknown>) => {
      switch (id) {
        case 'analysis.plg_onboarding.progress':
          if (input.action === 'status') return checkpoint;
          assert.deepEqual(input, { action: 'complete', journey_id: 'journey',
            run_id: run, demo_project_id: 9, experiment_id: 'exp-1' });
          completed = true;
          return { state: 'completed' };
        case 'analysis.sql_table.list':
          return { items: [{ table_type: 'eventView', sql_reference: '"hive"."te"."v_event_9"' }], has_more: false };
        case 'analysis.sql_table.columns':
          return { columns: ['#event_time', '$part_date', '$part_event', 'plg_sample_id', 'item_id',
            'plg_seed_event_id', '#account_id', ...columns].map(column => ({ column })) };
        case 'analysis.adhoc.run': {
          const { sql } = input.definition as { sql: string };
          assert.ok(sql.includes(`CAST(${refs[0]} AS varchar) = 'exp-1'`));
          assert.ok(sql.includes(`CAST(${refs[1]} AS varchar) ELSE ''`));
          assert.ok(sql.includes(`e.currency = '${currency}'`));
          assert.ok(sql.includes(`e.demo_run_id = '${run}'`));
          return { rows, has_more: false };
        }
        default:
          throw new Error(id);
      }
    };
    const verify = () => verifyAndCompleteProgress({ capability }, host, run);
    assert.equal((await verify()).state, 'in_progress');
    assert.equal(completed, false);
    rows.push(['payment_success', 'bob', '']);
    assert.equal((await verify()).state, 'completed');
    assert.equal(completed, true);
  });
}

test('US progress refuses legacy replays without an explicitly USD currency', async () => {
  const run = '1'.repeat(32);
  const checkpoint = {
    state: 'in_progress', run_id: run, journey_id: 'journey', demo_project_id: 9, experiment_id: 'exp-1',
    receipt: {
      sample_id: 'star-island', item_id: 'bundle', timezone: '+00:00',
      start: '2026-11-23T12:00:00Z', end: '2026-11-23T12:00:05Z',
      arms: {
        control: { group_id: 'a', exposed_account_ids: ['alice'], paid_account_ids: [], coupon_claim_account_ids: [] },
        treatment: { group_id: 'b', exposed_account_ids: ['bob'], paid_account_ids: ['bob'], coupon_claim_account_ids: [] },
      },
    },
  };
  for (const currency of [undefined, 'CNY']) {
    const receipt = currency ? { ...checkpoint.receipt, currency } : checkpoint.receipt;
    const capability = async (_host: string, id: string, input: Record<string, unknown>) => {
      assert.equal(id, 'analysis.plg_onboarding.progress');
      assert.deepEqual(input, { action: 'status' });
      return { ...checkpoint, receipt };
    };
    await assert.rejects(verifyAndCompleteProgress({ capability }, 'https://ae-web-global.thinkingai.io', run),
      /saved Demo replay does not use USD/);
    await assert.rejects(verifyAndCompleteProgress({ capability }, 'https://onboarding-sandbox.invalid', run, 'us'),
      /saved Demo replay does not use USD/);
  }
});

function reportFixture(t: TestContext, mode: 'shared' | 'repeat' | 'legacy') {
  const root = mkdtempSync(join(tmpdir(), 'ae-onboarding-report-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new OnboardingStore(root);
  const sessionId = '10000000-1000-4000-8000-100000000001';
  const runId = '7'.repeat(32);
  const host = mode === 'legacy' ? 'https://plg-test-web.thinkingai.cn' : overseasTestHost;
  const currency = mode === 'legacy' ? 'CNY' : 'USD';
  const scope = { sample_id: 'star-island', item_id: 'bundle', project_id: 9 };
  const control = { group_id: 'a', exposed_account_ids: ['alice'], paid_account_ids: ['alice'], coupon_claim_account_ids: [] };
  const treatment = { group_id: 'b', exposed_account_ids: ['bob', 'carl'], paid_account_ids: ['bob'], coupon_claim_account_ids: ['bob'] };
  const receipt = { sample_id: scope.sample_id, item_id: scope.item_id, currency, timezone: '+08:00',
    start: '2026-11-23T15:59:58Z', end: '2026-11-23T16:00:03Z', arms: { control, treatment } };
  store.save({ schema_version: 1, id: sessionId, host, choice: 'demo', sample_id: scope.sample_id,
    ready_demo: scope, credential_key: 'report-account', updated_at: '2026-11-23T16:00:04Z',
    ...(mode !== 'legacy' ? { journey_id: 'report-journey' } : {}) });
  store.write(`experiment-plan-${runId}.json`, { phase: 'ready', run_id: runId, session_id: sessionId, host,
    sample_id: scope.sample_id, item_id: scope.item_id, demo_project_id: scope.project_id,
    experiment_type: 'item-coupon', plan: { currency, cost_per_paid_order: 50 } });
  store.write(`experiment-replay-${runId}.json`, { ...receipt, version: 'ae-plg-demo-experiment-replay/v1',
    run_id: runId, experiment_id: 'exp-example', experiment_type: 'item-coupon', arms: {
      control: { ...control, assigned_account_ids: ['alice', 'fran'] },
      treatment: { ...treatment, assigned_account_ids: ['bob', 'carl'] },
    } });
  store.write(`experiment-launch-${runId}.json`, { experiment_id: 'exp-example', experiment_status: 'running',
    replay: { status: 'receiver_accepted' } });
  const progress: OnboardingProgress = { state: mode === 'repeat' ? 'completed' : 'in_progress', journey_id: 'report-journey',
    run_id: mode === 'repeat' ? '6'.repeat(32) : runId, demo_project_id: scope.project_id, experiment_id: 'exp-example', receipt };
  const metrics = { rows: [
    ['te_experiment_exposure', 'alice', 'a', null, null], ['te_experiment_exposure', 'bob', 'b', null, null],
    ['te_experiment_exposure', 'carl', 'b', null, null], ['demo_coupon_claim', 'bob', '', null, null],
    ['payment_success', 'alice', '', 'order-1', '100'], ['payment_success', 'bob', '', 'order-2', '87.50'],
    ['payment_success', 'bob', '', 'order-2', '87.50'],
  ], has_more: false, afterQuery: undefined as undefined | (() => void) };
  const calls: string[] = [];
  const runtime = new OnboardingRuntime(store, {
    activeHost: () => 'https://other-account.invalid', authenticated: requested => requested === host,
    credentialKey: () => 'report-account', webConversation: mode === 'shared',
    capability: async (requested, id, input) => {
      assert.equal(requested, host);
      calls.push(id === 'analysis.plg_onboarding.progress' ? String(input.action) : id);
      switch (id) {
        case 'analysis.plg_onboarding.progress':
          if (input.action === 'status') return safeJsonParse(JSON.stringify(progress));
          assert.deepEqual(input, { action: 'complete', journey_id: 'report-journey',
            run_id: runId, demo_project_id: 9, experiment_id: 'exp-example' });
          progress.state = 'completed';
          return progress;
        case 'analysis.sql_table.list':
          return { items: [{ table_type: 'eventView', sql_reference: '"hive"."te"."v_event_9"' }], has_more: false };
        case 'analysis.sql_table.columns':
          return { columns: ['#event_time', '$part_date', '$part_event', 'plg_sample_id', 'item_id',
            'plg_seed_event_id', '#account_id', 'experiment_id', 'experiment_group_id', 'demo_run_id', 'currency',
            'order_id', 'amount'].map(column => ({ column })) };
        case 'analysis.adhoc.run': {
          const { sql } = input.definition as { sql: string };
          assert.equal(input.project_id, 9);
          assert.equal(input.use_cache, false);
          assert.match(sql, /e\."\$part_date" BETWEEN '2026-11-22' AND '2026-11-25'/);
          assert.ok(sql.includes(`CAST(e.experiment_id AS varchar) = 'exp-example'`));
          assert.ok(sql.includes(`e.demo_run_id = '${runId}'`));
          assert.ok(sql.includes('e.currency FROM'));
          assert.ok(sql.includes('CAST(e.order_id AS varchar)'));
          assert.ok(sql.includes('CAST(e.amount AS varchar)'));
          const rows = metrics.rows.map(row => [...row, currency]);
          metrics.afterQuery?.();
          return { rows, has_more: metrics.has_more };
        }
        default:
          throw new Error(id);
      }
    },
  });
  return { calls, metrics, progress, host, verify: (override = {}) => runtime.invoke('progress', {
    include_report: true, session_id: sessionId, run_id: runId, ...override,
  }) };
}

test('one persisted-event query verifies and sums both arms before saving shared Demo completion', async t => {
  const { calls, metrics, verify } = reportFixture(t, 'shared');
  const payment = metrics.rows.splice(5);
  metrics.afterQuery = () => { metrics.rows.push(...payment); metrics.afterQuery = undefined; };
  const summary = await verify();
  assert.equal((summary.event_verification as { query_attempts: number }).query_attempts, 2);
  assert.equal(summary.report_status, 'ready');
  assert.equal(summary.state, 'completed');
  assert.equal(summary.experiment_url, '/#/atlas/experiment/detail?expId=exp-example&currentProjectId=9');
  assert.deepEqual(summary.report, { currency: 'USD', experiment_type: 'item-coupon', difference_pp: -50, arms: {
    control: { assigned: 2, exposed: 1, coupon_claims: 0, buyers: 1, payment_rate: 1,
      orders: 1, revenue: 100, order_cost: 50, profit: 50 },
    treatment: { assigned: 2, exposed: 2, coupon_claims: 1, buyers: 1, payment_rate: 0.5,
      orders: 1, revenue: 87.5, order_cost: 50, profit: 37.5 },
  } });
  assert.deepEqual(calls, ['status', 'analysis.sql_table.list', 'analysis.sql_table.columns', 'analysis.adhoc.run', 'analysis.adhoc.run', 'complete']);
  const beforeCachedRead = calls.length;
  assert.deepEqual((await verify()).report, summary.report);
  assert.equal(calls.filter(call => call === 'complete').length, 1);
  assert.deepEqual(calls.slice(beforeCachedRead), ['status']);
});

test('a truncated or conflicting event query cannot record shared completion', async t => {
  const { calls, metrics, verify, progress } = reportFixture(t, 'shared');
  metrics.has_more = true;
  await assert.rejects(verify(), /did not return a complete result/);
  metrics.has_more = false;
  metrics.rows.push(['payment_success', 'bob', '', 'order-1', '100']);
  await assert.rejects(verify(), /conflicting|more than one order/);
  assert.equal(calls.includes('complete'), false);

  progress.experiment_id = 'other-experiment';
  calls.length = 0;
  await assert.rejects(verify(), /does not match the current shared onboarding checkpoint/);
  assert.deepEqual(calls, ['status']);
  await assert.rejects(verify({ host: 'https://other-account.invalid' }), /belongs to another AE host/);
});

test('a repeat or unversioned round verifies its own saved replay without a shared completion write', async t => {
  for (const mode of ['repeat', 'legacy'] as const) {
    const { calls, host, verify } = reportFixture(t, mode);
    const summary = await verify();
    assert.equal(summary.report_status, 'ready');
    assert.equal(summary.state, mode === 'repeat' ? 'completed' : 'disabled');
    assert.equal(summary.experiment_url, `${host}/#/atlas/experiment/detail?expId=exp-example&currentProjectId=9`);
    assert.equal(calls.filter(call => call === 'analysis.adhoc.run').length, 1);
    assert.equal(calls.includes('complete'), false);
  }
});
