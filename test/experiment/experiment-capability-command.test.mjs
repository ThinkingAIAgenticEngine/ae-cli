import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { experimentGet } from '../../src/commands/te-experiment/experiment/get.ts';
import {
  experimentSave,
  validateExperimentSaveRequest,
} from '../../src/commands/te-experiment/experiment/save.ts';
import { experimentManage } from '../../src/commands/te-experiment/experiment/manage.ts';
import { experimentStartTest } from '../../src/commands/te-experiment/experiment/start-test.ts';
import { experimentStopTest } from '../../src/commands/te-experiment/experiment/stop-test.ts';
import { experimentList } from '../../src/commands/te-experiment/experiment/list.ts';
import { reportSummary } from '../../src/commands/te-experiment/report/summary.ts';
import { reportSampleSize } from '../../src/commands/te-experiment/report/sample-size.ts';
import { reportMetricTrend } from '../../src/commands/te-experiment/report/metric-trend.ts';
import { experimentUpdateMetrics } from '../../src/commands/te-experiment/experiment/update-metrics.ts';
import { externalExperimentSaveSubmit } from '../../src/commands/te-experiment/external-experiment/save-submit.ts';
import { featureGet } from '../../src/commands/te-experiment/feature/get.ts';
import { featureUpdateEnumValues } from '../../src/commands/te-experiment/feature/update-enum-values.ts';
import { featureAudienceBatchDelete } from '../../src/commands/te-experiment/feature-audience/batch-delete.ts';
import { featureAudienceList } from '../../src/commands/te-experiment/feature-audience/list.ts';
import { featureAudienceSave } from '../../src/commands/te-experiment/feature-audience/save.ts';
import { featureWhitelistBatchDelete } from '../../src/commands/te-experiment/feature-whitelist/batch-delete.ts';
import { featureWhitelistList } from '../../src/commands/te-experiment/feature-whitelist/list.ts';
import { featureWhitelistSave } from '../../src/commands/te-experiment/feature-whitelist/save.ts';
import { featureWhitelistUpdateStatus } from '../../src/commands/te-experiment/feature-whitelist/update-status.ts';
import {
  metricSave,
  validateMetricSaveRequest,
} from '../../src/commands/te-experiment/metric/save.ts';
import { saveValidate } from '../../src/commands/te-experiment/save/validate.ts';
import { trafficLayerBatchDelete } from '../../src/commands/te-experiment/traffic-layer/batch-delete.ts';
import {
  clearCapabilityGatewayRoutesForTest,
  registerCapabilityGatewayRoute,
} from '../../src/core/capability-routing.ts';

const HOST = 'http://localhost';
const configDir = mkdtempSync(join(tmpdir(), 'ae-experiment-test-'));
const previousConfigDir = process.env.TE_AGENT_CLI_CONFIG_DIR;
writeFileSync(join(configDir, 'cli-token.json'), JSON.stringify({ url: HOST, token: 'cli_test_token' }));
process.env.TE_AGENT_CLI_CONFIG_DIR = configDir;
process.once('exit', () => {
  rmSync(configDir, { recursive: true, force: true });
  if (previousConfigDir === undefined) delete process.env.TE_AGENT_CLI_CONFIG_DIR;
  else process.env.TE_AGENT_CLI_CONFIG_DIR = previousConfigDir;
});

clearCapabilityGatewayRoutesForTest();
registerCapabilityGatewayRoute('experiment', { gatewayDomain: 'engage' });

/** Converts a kebab-case flag name to the test option key. */
function camelCase(value) {
  return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

/** Creates the minimal runtime context used by command builders. */
function makeCtx(options) {
  return {
    has(name) { return Object.hasOwn(options, camelCase(name)); },
    str(name) { return String(options[camelCase(name)] ?? ''); },
    num(name) { return Number(options[camelCase(name)] ?? 0); },
    bool(name) { return Boolean(options[camelCase(name)]); },
    optionalBool(name) { return options[camelCase(name)]; },
    json(name) { return options[camelCase(name)]; },
    host() { return HOST; },
    mcpUrl() { return undefined; },
    service() { return 'experiment'; },
  };
}

/** Captures a Capability request and its returned payload. */
async function captureDryRun(command, options, operation = 'dryRun', data = { dry_run: true }, savedExperiment, requests = []) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    // Agent context is framework metadata and depends on the invoking environment.
    const { client_context: _clientContext, ...body } = JSON.parse(String(init?.body));
    const request = { url: String(url), body, headers: init?.headers };
    requests.push(request);
    let result = data;
    if (request.url.endsWith('/experiment.experiment.get/execute') && command !== experimentGet) {
      assert.equal(body.input.exp_id, options.expId ?? options.req?.expId);
      const item = savedExperiment === undefined ? {
        exp_id: body.input.exp_id, status: options.status ?? 'draft',
        metrics: [{ metric_id: 'old', metric_role: 'primary' }],
      } : savedExperiment;
      result = { item: typeof item === 'function' ? item() : item };
    }
    return new Response(JSON.stringify({ ok: true, data: result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    command.validate?.(makeCtx(options));
    const ctx = makeCtx(options);
    ctx.executionMode = options.mode ?? (operation === 'execute' ? 'interactive' : 'preview');
    const result = await command[operation](ctx);
    return { ...requests.at(-1), result, requests, requestCount: requests.length };
  } finally {
    globalThis.fetch = previousFetch;
  }
}

const getRequest = await captureDryRun(experimentGet, { projectId: 1, expId: 'exp_1' });
assert.equal(getRequest.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.get/dry-run`);
assert.deepEqual(getRequest.body, { input: { project_id: 1, exp_id: 'exp_1' } });

const saveRequest = await captureDryRun(experimentSave, {
  projectId: 1,
  req: {
    expName: 'Demo',
    targeting: {
      definitionRequest: {
        type: 'condition',
        conditions: { relation: 'and', items: [] },
      },
    },
  },
});
assert.deepEqual(saveRequest.body, {
  input: {
    project_id: 1,
    req: {
      expName: 'Demo',
      targeting: {
        definitionRequest: {
          type: 'condition',
          conditions: { relation: 'and', items: [] },
        },
      },
    },
  },
});

const scheduledReq = Object.freeze({
  expId: 'exp_1',
  startTime: '2026-11-01T15:00:00+08:00',
  expCycle: Object.freeze({ cycleType: 'day', dayNum: 7 }),
});
const timingOptions = {
  projectId: 1,
  req: scheduledReq,
  startTime: '2026-11-01T16:00:01.123+08:00',
  fixedEndTime: '2026-11-08T16:30:00+08:00',
};
const expectedTimingInput = {
  project_id: 1,
  req: {
    expId: 'exp_1',
    startTime: timingOptions.startTime,
    expCycle: { cycleType: 'time', dayNum: 7, fixedEndTime: timingOptions.fixedEndTime },
  },
};
for (const [operation, endpoint] of [['validateInput', 'validate'], ['dryRun', 'dry-run'], ['execute', 'execute']]) {
  const request = await captureDryRun(experimentSave, timingOptions, operation);
  assert.equal(request.url,
    `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.save/${endpoint}`);
  assert.deepEqual(request.body, { input: expectedTimingInput });
  assert.equal(request.requestCount, 1, 'saving timing must not submit or start the experiment');
  assert.equal(request.headers['cli-token'], 'cli_test_token');
}
assert.equal(scheduledReq.startTime, '2026-11-01T15:00:00+08:00');
assert.deepEqual(scheduledReq.expCycle, { cycleType: 'day', dayNum: 7 });

// Existing native requests retain their exact timing and omission semantics.
for (const req of [
  { expName: 'Untimed draft' },
  { expId: 'exp_1', startTime: null },
  { expId: 'exp_1', allocation: 20 },
  { expId: 'exp_1', startTime: '2026-11-01T16:00:00+08:00', expCycle: { cycleType: 'day', dayNum: 7 } },
  { expId: 'exp_1', expCycle: { cycleType: 'sample', sampleNum: 1000 } },
  { expId: 'exp_1', expCycle: { cycleType: 'time', fixedEndTime: timingOptions.fixedEndTime } },
  { expId: 'exp_1', expCycle: { endConditions: { time: { type: 'day', dayNum: 7 }, sample: { target: 5000 } } } },
]) {
  const request = await captureDryRun(experimentSave, { projectId: 1, req });
  assert.deepEqual(request.body, { input: { project_id: 1, req } });
}

const startOnlyRequest = await captureDryRun(experimentSave, {
  projectId: 1, req: { expName: 'Scheduled draft' }, startTime: '2026-11-01T08:00:00Z',
});
assert.deepEqual(startOnlyRequest.body.input.req,
  { expName: 'Scheduled draft', startTime: '2026-11-01T08:00:00Z' });
const endOnlyRequest = await captureDryRun(experimentSave, {
  projectId: 1, req: { expId: 'exp_1' }, fixedEndTime: timingOptions.fixedEndTime,
});
assert.deepEqual(endOnlyRequest.body.input.req,
  { expId: 'exp_1', expCycle: { cycleType: 'time', fixedEndTime: timingOptions.fixedEndTime } });

const sampleOnlyOptions = { projectId: 1, req: { expName: 'Sample-based draft' }, sampleSize: '5000' };
for (const [operation, endpoint] of [['validateInput', 'validate'], ['dryRun', 'dry-run'], ['execute', 'execute']]) {
  const request = await captureDryRun(experimentSave, sampleOnlyOptions, operation);
  assert.equal(request.url, `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.save/${endpoint}`);
  assert.deepEqual(request.body.input, {
    project_id: 1,
    req: { expName: 'Sample-based draft', expCycle: { endConditions: { sample: { target: 5000 } } } },
  });
  assert.equal(request.requestCount, 1);
}

const originalDeadline = '2026-11-06T16:30:00+08:00';
const savedExperiment = { exp_id: 'draft_1', exp_type: 'feature', status: 'draft' };
const sampleUpdate = { projectId: 1, req: { expId: 'draft_1' }, sampleSize: '5000' };
const legacyDuration = { cycle_type: 'day', day_num: 7 };
const legacyDeadline = { cycle_type: 'time', fixed_end_time: originalDeadline };
const timestampDeadline = Date.parse(originalDeadline);
for (const [operation, endpoint, cycle, time] of [
  ['validateInput', 'validate', legacyDuration, { type: 'day', dayNum: 7 }],
  ['dryRun', 'dry-run', legacyDeadline, { type: 'time', fixedEndTime: originalDeadline }],
  ['execute', 'execute', { end_conditions: { time: { type: 'time', fixed_end_time: timestampDeadline },
    sample: { target: 1000 } } }, { type: 'time', fixedEndTime: new Date(timestampDeadline).toISOString() }],
  ['execute', 'execute', { cycle_type: 'sample', end_conditions: { sample: { target: 1000 } } }],
]) {
  const request = await captureDryRun(experimentSave, sampleUpdate, operation, { result: true }, {
    ...savedExperiment, exp_cycle: cycle,
  });
  const path = `${HOST}/api/cli/engage/v1/capabilities`;
  assert.deepEqual(request.requests.map((entry) => entry.url), [
    `${path}/experiment.experiment.get/execute`, `${path}/experiment.experiment.save/${endpoint}`,
  ]);
  assert.deepEqual(request.requests[0].body.input, { project_id: 1, exp_id: 'draft_1' });
  assert.deepEqual(request.body.input.req, {
    expId: 'draft_1', expCycle: { endConditions: { sample: { target: 5000 }, ...(time ? { time } : {}) } },
  });
}
const emptyCycleUpdate = await captureDryRun(experimentSave, {
  ...sampleUpdate, req: { ...sampleUpdate.req, expCycle: { endConditions: {} } },
}, 'execute', { result: true }, { ...savedExperiment, exp_cycle: legacyDuration });
assert.equal(emptyCycleUpdate.requestCount, 2);
assert.deepEqual(emptyCycleUpdate.body.input.req.expCycle, {
  endConditions: { time: { type: 'day', dayNum: 7 }, sample: { target: 5000 } },
});

for (const [status, response, pattern] of [
  [200, { ok: true, data: { item: null } }, /Unable to read the existing experiment/],
  [200, { ok: true, data: { item: { ...savedExperiment, exp_type: 'external' } } }, /only supports Feature experiments/],
  [200, { ok: true, data: { item: { ...savedExperiment, exp_cycle: { cycle_type: 'time' } } } }, /Unable to read the saved experiment end conditions/],
  [403, { ok: false, error: { type: 'permission', code: 'FORBIDDEN', message: 'Experiment read denied' } }, /Experiment read denied/],
]) {
  const previousFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify(response), { status, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await assert.rejects(experimentSave.execute(makeCtx(sampleUpdate)), pattern);
    assert.deepEqual(urls, [`${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.get/execute`]);
  } finally {
    globalThis.fetch = previousFetch;
  }
}

const modernCycle = Object.freeze({ endConditions: Object.freeze({
  time: Object.freeze({ type: 'time', fixedEndTime: originalDeadline }), sample: Object.freeze({ target: 1000 }),
}) });
for (const [req, flags, endConditions] of [
  [scheduledReq, { sampleSize: '5000' }, { time: { type: 'day', dayNum: 7 }, sample: { target: 5000 } }],
  [{ expId: 'exp_1', expCycle: { cycleType: 'time', fixedEndTime: originalDeadline } },
    { sampleSize: '5000' }, { time: { type: 'time', fixedEndTime: originalDeadline }, sample: { target: 5000 } }],
  [{ expId: 'exp_1', expCycle: modernCycle }, { sampleSize: '5000' },
    { time: { type: 'time', fixedEndTime: originalDeadline }, sample: { target: 5000 } }],
  [{ expId: 'exp_1', expCycle: modernCycle }, { fixedEndTime: timingOptions.fixedEndTime },
    { time: { type: 'time', fixedEndTime: timingOptions.fixedEndTime }, sample: { target: 1000 } }],
  [{ expId: 'exp_1', expCycle: { endConditions: { sample: { target: 1000 } } } }, { sampleSize: '5000' },
    { sample: { target: 5000 } }],
  [{ expName: 'Combined draft' }, { fixedEndTime: timingOptions.fixedEndTime, sampleSize: '5000' },
    { time: { type: 'time', fixedEndTime: timingOptions.fixedEndTime }, sample: { target: 5000 } }],
]) {
  const request = await captureDryRun(experimentSave, { projectId: 1, req, ...flags });
  assert.equal(request.requestCount, 1);
  assert.deepEqual(request.body.input.req, { ...req, expCycle: { endConditions } });
}
assert.equal(modernCycle.endConditions.sample.target, 1000);
assert.equal(modernCycle.endConditions.time.fixedEndTime, originalDeadline);

for (const sampleSize of ['', '0', '-5', '1.5', '1e3', '2147483648']) {
  assert.throws(() => experimentSave.validate(makeCtx({ ...sampleOnlyOptions, sampleSize })), /--sample-size/);
}
assert.doesNotThrow(() => experimentSave.validate(makeCtx({ ...sampleOnlyOptions, sampleSize: '2147483647' })));
assert.throws(() => experimentSave.validate(makeCtx({ ...sampleOnlyOptions, req: { expType: 'external' } })),
  /--sample-size only supports Feature experiments/);
assert.throws(() => experimentSave.validate(makeCtx({ ...sampleOnlyOptions, req: { expCycle: { endConditions: [] } } })),
  /req.expCycle.endConditions must be a JSON object/);

for (const name of ['startTime', 'fixedEndTime']) {
  for (const value of ['', 'tomorrow', '2026-11-01T16:00:00', '2026-13-01T16:00:00+08:00']) {
    assert.throws(() => experimentSave.validate(makeCtx({
      req: { expId: 'exp_1' }, [name]: value,
    })), /ISO-8601 timestamp with a timezone offset/);
  }
}
assert.throws(() => experimentSave.validate(makeCtx({
  req: { expType: 'external' }, startTime: timingOptions.startTime,
})), /only support Feature experiments/);
for (const expCycle of [[], 'day', 7]) {
  assert.throws(() => experimentSave.validate(makeCtx({
    req: { expId: 'exp_1', expCycle }, fixedEndTime: timingOptions.fixedEndTime,
  })), /req.expCycle must be a JSON object/);
}

const submitRequest = await captureDryRun(experimentManage, {
  projectId: 1, expId: 'exp_1', targetStatus: 'pending',
}, 'execute', { result: true });
assert.equal(submitRequest.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.manage/execute`);
assert.deepEqual(submitRequest.body.input,
  { project_id: 1, exp_id: 'exp_1', target_status: 'pending' });
assert.deepEqual(JSON.parse(JSON.stringify(submitRequest.result)), { result: true });
assert.equal(submitRequest.requestCount, 1);
const testOptions = { projectId: 1, expId: 'exp_1', remark: 'QA' };
const pending = { project_id: 1, exp_id: 'exp_1', exp_type: 'feature', status: 'pending',
  can_start_test: true, can_stop_test: false, start_time: timingOptions.startTime };
const testing = { ...pending, status: 'testing', can_start_test: false, can_stop_test: true,
  test_start_time: '2026-10-01T09:00:00Z' };
for (const [command, item, target] of [
  [experimentStartTest, pending, 'testing'],
  [experimentStopTest, testing, 'pending'],
]) {
  for (const [operation, suffix] of [['dryRun', 'dry-run'], ['validateInput', 'validate'], ['execute', 'execute']]) {
    if (command === experimentStopTest && operation === 'execute') continue;
    const response = operation === 'execute'
      ? { result: true } : { result: { valid: false, issues: ['blocked'] } };
    const req = await captureDryRun(command, testOptions, operation, response, item);
    assert.equal(req.requestCount, 2);
    assert.equal(req.requests[0].url, `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.get/execute`);
    assert.deepEqual(req.requests[0].body.input, { project_id: 1, exp_id: 'exp_1' });
    assert.equal(req.url, `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.manage/${suffix}`);
    assert.deepEqual(req.body.input, { project_id: 1, exp_id: 'exp_1', target_status: target, remark: 'QA' });
    assert.deepEqual(JSON.parse(JSON.stringify(req.result)), response);
  }
}
// The reservation can become due between the eligibility check and the locked write.
const stopped = { ...pending, can_start_test: false, test_start_time: testing.test_start_time,
  test_end_time: '2026-10-01T10:00:00Z' };
const launched = { ...stopped, status: 'running', test_end_time: pending.start_time };
function stopWithReadback(after, requests) {
  let reads = 0;
  return captureDryRun(experimentStopTest, testOptions, 'execute', { result: true }, () => {
    if (++reads === 1) return testing;
    if (after instanceof Error) throw after;
    return after;
  }, requests);
}
const stopRequests = [];
const stopReceipt = await stopWithReadback(stopped, stopRequests);
assert.deepEqual(stopRequests.map(r => r.url.split('/').slice(-2).join('/')), [
  'experiment.experiment.get/execute', 'experiment.experiment.manage/execute', 'experiment.experiment.get/execute',
]);
assert.deepEqual(stopRequests[1].body.input, { project_id: 1, exp_id: 'exp_1', target_status: 'pending', remark: 'QA' });
assert.deepEqual(stopRequests[2].body.input, { project_id: 1, exp_id: 'exp_1' });
assert.deepEqual(JSON.parse(JSON.stringify(stopReceipt.result)), {
  result: true, exp_id: 'exp_1', status: 'pending', start_time: stopped.start_time,
  test_start_time: stopped.test_start_time, test_end_time: stopped.test_end_time,
});
const manual = await stopWithReadback({ ...stopped, start_time: undefined }, []);
assert.equal(manual.result.start_time, null);
for (const after of [launched, testing, { ...stopped, status: 'paused' }]) {
  const requests = [];
  await assert.rejects(stopWithReadback(after, requests), (err) => {
    assert.equal(err.code, 'EXPERIMENT_TEST_STOP_STATUS_MISMATCH');
    assert.equal(err.details.status, after.status);
    assert.equal(err.details.test_end_time, after.test_end_time ?? null);
    assert.equal(err.details.test_start_time, after.test_start_time);
    assert.equal(err.details.start_time, after.start_time);
    return true;
  });
  assert.equal(requests.length, 3);
  assert.equal(requests.filter(r => r.url.endsWith('/experiment.experiment.manage/execute')).length, 1);
}
for (const after of [null, { ...stopped, exp_id: 'other' }, { ...stopped, project_id: 2 },
  { ...stopped, exp_type: 'external' }, { ...stopped, status: undefined }, new Error('Read failed')]) {
  const requests = [];
  await assert.rejects(stopWithReadback(after, requests), { code: 'EXPERIMENT_TEST_STOP_UNCONFIRMED' });
  assert.equal(requests.filter(r => r.url.endsWith('/experiment.experiment.manage/execute')).length, 1);
}
for (const result of [false, null, { valid: false, issues: ['blocked'] }]) {
  const requests = [];
  await assert.rejects(captureDryRun(experimentStopTest, testOptions, 'execute', { result }, testing, requests),
    { code: result?.valid === false ? 'EXPERIMENT_TEST_STOP_REJECTED' : 'EXPERIMENT_TEST_STOP_UNCONFIRMED' });
  assert.equal(requests.length, 2);
}

// Exercise the process exit code when the schedule wins the race.
const stopHook = 'data:text/javascript,' + encodeURIComponent(`
  let writes = 0;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/experiment.experiment.get/execute')) {
      const item = writes === 0 ? ${JSON.stringify(testing)} : ${JSON.stringify(launched)};
      return Response.json({ ok: true, data: { item } });
    }
    if (String(url).endsWith('/experiment.experiment.manage/execute') && ++writes === 1) {
      return Response.json({ ok: true, data: { result: true } });
    }
    throw new Error('Unexpected gateway request');
  };
`);
const stopCli = spawnSync(process.execPath, [
  '--import', 'tsx', '--import', stopHook, 'src/index.ts', '--no-update-check',
  'experiment', 'experiment', 'stop-test', '-p', '1', '--exp-id', 'exp_1',
], { encoding: 'utf8' });
assert.equal(stopCli.status, 1, stopCli.stdout || stopCli.stderr);
assert.equal(stopCli.stdout, '');
const stopError = JSON.parse(stopCli.stderr).error;
assert.equal(stopError.code, 'EXPERIMENT_TEST_STOP_STATUS_MISMATCH');
assert.equal(stopError.details.status, 'running');
assert.equal(stopError.details.test_end_time, launched.test_end_time);

// A successful transport can still carry a failed readiness check.
const blockedStart = { valid: false, issues: [
  { field: 'groups', message: 'Invalid group allocation.' },
  { field: 'runTime', message: 'The experiment window has expired.' },
] };
const blockedHook = 'data:text/javascript,' + encodeURIComponent(`
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/experiment.experiment.get/execute')) {
      return Response.json({ ok: true, data: { item: ${JSON.stringify(pending)} } });
    }
    if (String(url).endsWith('/experiment.experiment.manage/execute')) {
      return Response.json({ ok: true, data: { result: ${JSON.stringify(blockedStart)} } });
    }
    throw new Error('Unexpected gateway request');
  };
`);
const blockedCli = spawnSync(process.execPath, [
  '--import', 'tsx', '--import', blockedHook, 'src/index.ts', '--no-update-check',
  'experiment', 'experiment', 'start-test', '-p', '1', '--exp-id', 'exp_1',
], { encoding: 'utf8' });
assert.equal(blockedCli.status, 1, blockedCli.stdout || blockedCli.stderr);
assert.equal(blockedCli.stdout, '');
const blockedOutput = JSON.parse(blockedCli.stderr);
assert.equal(blockedOutput.ok, false);
assert.equal(blockedOutput.error.type, 'validation');
assert.equal(blockedOutput.error.code, 'EXPERIMENT_TEST_START_REJECTED');
assert.deepEqual(blockedOutput.error.details, blockedStart);

for (const response of [{ result: false }, { result: null }, {}]) {
  await assert.rejects(captureDryRun(experimentStartTest, testOptions, 'execute', response, pending),
    { code: 'EXPERIMENT_TEST_START_UNCONFIRMED' });
}
const legacyBlocked = await captureDryRun(experimentManage, { ...testOptions, targetStatus: 'testing' },
  'execute', { result: blockedStart });
assert.deepEqual(JSON.parse(JSON.stringify(legacyBlocked.result)), { result: blockedStart });

for (const [command, item] of [
  [experimentStartTest, { ...pending, start_time: undefined, can_start_test: undefined }],
  [experimentStartTest, { ...pending, can_start_test: false, test_end_time: '2026-10-01T10:00:00Z' }],
  [experimentStartTest, { ...pending, exp_type: 'external' }],
  [experimentStartTest, { ...pending, project_id: 2 }],
  [experimentStartTest, { ...pending, exp_id: 'exp_2' }],
  [experimentStopTest, { ...testing, status: 'draft' }],
  [experimentStopTest, { ...testing, can_stop_test: false }],
  [experimentStopTest, { ...testing, status: 'running' }],
  [experimentStopTest, { ...testing, can_stop_test: 'false' }],
  [experimentStopTest, null],
]) {
  const requests = [];
  await assert.rejects(captureDryRun(command, testOptions, 'execute', {}, item, requests),
    (err) => ['EXPERIMENT_DETAIL_UNAVAILABLE', 'EXPERIMENT_TEST_UNAVAILABLE'].includes(err.code));
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /experiment\.experiment\.get\/execute$/);
}
const legacyTesting = await captureDryRun(experimentManage, { ...testOptions, targetStatus: 'testing' }, 'execute');
assert.equal(legacyTesting.requestCount, 1);
assert.equal(legacyTesting.body.input.target_status, 'testing');
const filtered = await captureDryRun(experimentList, { projectId: 1, status: 'testing' }, 'execute',
  { items: [testing], total: 1 });
assert.deepEqual(filtered.body.input, { project_id: 1, status: 'testing' });
assert.deepEqual(JSON.parse(JSON.stringify(filtered.result.items)), [testing]);
for (const report of [reportSummary, reportSampleSize, reportMetricTrend]) {
  for (const phase of ['test', 'formal', undefined]) {
    const payload = { report: phase ? { report_phase: phase, has_data: true } : { has_data: false } };
    const req = await captureDryRun(report, { ...testOptions, metricId: 'metric_1',
      startTime: '2026-10-01', endTime: '2026-10-02' }, 'execute', payload);
    assert.deepEqual(JSON.parse(JSON.stringify(req.result)), payload);
    assert.equal('report_phase' in req.body.input, false);
  }
}

const scheduleDetail = { item: {
  exp_id: 'exp_1', status: 'pending', start_time: timingOptions.startTime,
  exp_cycle: { cycle_type: 'time', fixed_end_time: timingOptions.fixedEndTime },
  scheduled_start_error: 'The configured experiment window has expired.',
  start_time_adjustment_required: true,
} };
const detailRequest = await captureDryRun(experimentGet,
  { projectId: 1, expId: 'exp_1' }, 'execute', scheduleDetail);
assert.deepEqual(JSON.parse(JSON.stringify(detailRequest.result)), scheduleDetail);

const manualStartRequest = await captureDryRun(experimentManage, {
  projectId: 1, expId: 'exp_1', targetStatus: 'running', remark: 'Start now',
});
assert.deepEqual(manualStartRequest.body.input,
  { project_id: 1, exp_id: 'exp_1', target_status: 'running', remark: 'Start now' });

// Exercise flag registration, JSON stdout, and validation through the real CLI entry.
const gatewayHook = 'data:text/javascript,' + encodeURIComponent(`
  globalThis.fetch = async (url, init) => new Response(JSON.stringify({
    ok: true, data: { url: String(url), input: JSON.parse(init.body).input }
  }), { headers: { 'Content-Type': 'application/json' } });
`);
function runSaveCli(...flags) {
  return spawnSync(process.execPath, [
    '--import', 'tsx', '--import', gatewayHook, 'src/index.ts', '--no-update-check',
    'experiment', 'experiment', 'save', '--project-id', '1', '--req', JSON.stringify(scheduledReq),
    ...flags, '--dry-run',
  ], { encoding: 'utf8' });
}
const cliPreview = runSaveCli('--start-time', timingOptions.startTime, '--fixed-end-time', timingOptions.fixedEndTime);
assert.equal(cliPreview.status, 0, cliPreview.stderr);
const cliPreviewOutput = JSON.parse(cliPreview.stdout);
assert.equal(cliPreviewOutput.ok, true);
assert.equal(cliPreviewOutput.data.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.save/dry-run`);
assert.deepEqual(cliPreviewOutput.data.input, expectedTimingInput);
const cliInvalidTime = runSaveCli('--start-time', '2026-11-01T16:00:00');
assert.equal(cliInvalidTime.status, 1, cliInvalidTime.stderr);
assert.equal(cliInvalidTime.stdout, '');
const cliInvalidOutput = JSON.parse(cliInvalidTime.stderr);
assert.equal(cliInvalidOutput.ok, false);
assert.equal(cliInvalidOutput.error.type, 'validation');
assert.match(cliInvalidOutput.error.message, /--start-time.*timezone offset/);
const cliSamplePreview = runSaveCli('--sample-size', '5000');
assert.equal(cliSamplePreview.status, 0, cliSamplePreview.stderr);
assert.deepEqual(JSON.parse(cliSamplePreview.stdout).data.input.req, {
  ...scheduledReq,
  expCycle: { endConditions: { time: { type: 'day', dayNum: 7 }, sample: { target: 5000 } } },
});
const cliInvalidSample = runSaveCli('--sample-size', '2147483648');
assert.equal(cliInvalidSample.status, 1, cliInvalidSample.stderr);
assert.equal(cliInvalidSample.stdout, '');
assert.match(JSON.parse(cliInvalidSample.stderr).error.message, /--sample-size.*2147483647/);

// Preserve actionable Gateway errors for native --req calls on both HTTP error paths.
const timingFailures = [
  {
    req: { expId: 'draft_1', startTime: timingOptions.startTime,
      expCycle: { cycleType: 'time', fixedEndTime: timingOptions.startTime } },
    error: {
      type: 'validation', code: 'EXPERIMENT_END_TIME_INVALID',
      message: 'Experiment deadline must be later than its start time.',
      hint: 'Set req.expCycle.fixedEndTime after req.startTime.',
      details: { field: 'req.expCycle.fixedEndTime', related_fields: ['req.startTime'] },
    },
  },
  {
    req: { expId: 'draft_1', expCycle: { cycleType: 'time' } },
    error: {
      type: 'validation', code: 'EXPERIMENT_END_TIME_REQUIRED',
      message: 'req.expCycle.fixedEndTime is required when req.expCycle.cycleType=time.',
      hint: 'Provide req.expCycle.fixedEndTime as an ISO-8601 timestamp with an explicit timezone offset.',
      details: { field: 'req.expCycle.fixedEndTime' },
    },
  },
];
const legacyFailure = {
  req: { expId: 'draft_1', allocation: 10 },
  error: { type: 'api', code: 'CAPABILITY_EXECUTION_FAILED',
    message: 'Capability execution failed. Use invocation_id for troubleshooting.' },
};
for (const [failure, status] of [
  ...timingFailures.flatMap((failure) => [200, 400].map((status) => [failure, status])),
  [legacyFailure, 500],
]) {
  const meta = { capability_id: 'experiment.experiment.save', invocation_id: 'timing-validation-test' };
  const envelope = { ok: false, error: failure.error, meta };
  const hook = 'data:text/javascript,' + encodeURIComponent(`
    globalThis.fetch = async () => new Response(${JSON.stringify(JSON.stringify(envelope))},
      { status: ${status}, headers: { 'Content-Type': 'application/json' } });
  `);
  const result = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', hook, 'src/index.ts', '--no-update-check',
    'experiment', 'experiment', 'save', '--project-id', '1', '--req', JSON.stringify(failure.req),
  ], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.deepEqual(JSON.parse(result.stderr), envelope);
}

const localRoutingRequest = await captureDryRun(experimentSave, {
  projectId: 1,
  req: {
    expName: 'Local routing draft',
    isExpSharing: 0,
    layerType: 'local',
    bucketId: '#account_id',
  },
});
assert.deepEqual(localRoutingRequest.body.input, {
  project_id: 1,
  req: {
    expName: 'Local routing draft',
    isExpSharing: 0,
    layerType: 'local',
    bucketId: '#account_id',
  },
});
assert.doesNotThrow(() => validateExperimentSaveRequest({
  expName: 'Local routing draft',
  isExpSharing: 0,
  layerType: 'local',
  bucketId: '#distinct_id',
}));
assert.doesNotThrow(() => validateExperimentSaveRequest({
  expId: 'exp_1',
  isExpSharing: 0,
  layerType: 'local',
}));
assert.throws(
  () => validateExperimentSaveRequest({ layerType: 'edge' }),
  /layerType must be one of: remote, local/,
);
assert.throws(
  () => validateExperimentSaveRequest({ isExpSharing: 1, layerType: 'local' }),
  /layerType requires --req.isExpSharing=0/,
);
assert.throws(
  () => validateExperimentSaveRequest({ layerType: 'local' }),
  /layerType requires --req.isExpSharing=0/,
);
assert.throws(
  () => validateExperimentSaveRequest({
    isExpSharing: 0, layerType: 'local', bucketId: '#user_id',
  }),
  /#user_id is not supported/,
);

// Local routing and timing flags must survive the same request builder.
for (const operation of ['validateInput', 'dryRun', 'execute']) {
  const routing = { isExpSharing: 0, layerType: 'local', bucketId: '#account_id' };
  const request = await captureDryRun(experimentSave, {
    ...timingOptions,
    req: { ...scheduledReq, ...routing },
  }, operation);
  assert.deepEqual(request.body.input, {
    project_id: 1,
    req: { ...expectedTimingInput.req, ...routing },
  });
  assert.equal(request.requestCount, 1);
}

const metricSaveRequest = await captureDryRun(metricSave, {
  projectId: 1,
  req: {
    metricId: 'login_users',
    metricDefinition: {
      type: 'event',
      event: 'login',
      aggregation: 'sum',
      property: 'amount',
    },
  },
});
assert.deepEqual(metricSaveRequest.body, {
  input: {
    project_id: 1,
    req: {
      metricId: 'login_users',
      metricDefinition: {
        type: 'event',
        event: 'login',
        aggregation: 'sum',
        property: 'amount',
      },
    },
  },
});

const metricCreateWithFormat = { ...metricSaveRequest.body.input.req, format: 'float2' };
const metricUpdateWithFormat = { metricId: 'login_users', update: true, format: 'integer' };
for (const req of [metricCreateWithFormat, metricUpdateWithFormat]) {
  const request = await captureDryRun(metricSave, { projectId: 1, req });
  assert.deepEqual(request.body.input.req, req);
}

const loginUsers = { type: 'event', event: 'login', aggregation: 'user_count' };
const paymentUsers = { type: 'event', event: 'payment', aggregation: 'user_count' };
const definitions = [
  { ...loginUsers, display_name: 'Login users' },
  {
    type: 'formula', expression: 'paid / logged_in', format: 'percent',
    dependencies: [{ ...paymentUsers, key: 'paid' }, { ...loginUsers, key: 'logged_in' }],
  },
  {
    type: 'retention', analysis_subject: '#user_id', initial_event: loginUsers, return_event: paymentUsers,
    time_granularity: 'day', retention_type: 'retention_rate',
    display_mode: { type: 'single_period', period: 1 },
  },
  {
    type: 'funnel', analysis_subject: '#user_id', steps: [{ event: 'login' }, { event: 'payment' }],
    relation_property: { enabled: false }, window: { value: 1, unit: 'day' },
  },
];
for (const metricDefinition of definitions) {
  for (const update of [false, true]) {
    const req = {
      metricId: 'login_users', metricName: 'Login users', goalDirection: 'up',
      metricPurpose: 'confidence_statistics', metricDesc: 'Test metric', update, metricDefinition,
    };
    for (const operation of ['validateInput', 'dryRun', 'execute']) {
      const request = await captureDryRun(metricSave, { projectId: 1, req }, operation);
      const expectedReq = !update && metricDefinition.type === 'event' ? { ...req, format: 'integer' } : req;
      assert.deepEqual(request.body.input, { project_id: 1, req: expectedReq });
      assert.equal(request.requestCount, 1);
    }
  }
}

const filteredBuyerRequest = {
  metricId: 'sample_buyers', metricName: 'Sample buyers', createType: 'event',
  goalDirection: 'up', metricDesc: 'Unique buyers for the selected sample and item',
  metricDefinition: {
    type: 'event', event: 'payment_success', aggregation: 'user_count',
    filters: { relation: 'and', items: [
      { field: 'sample_id', operator: 'eq', values: ['sample_1'] },
      { field: 'item_id', operator: 'eq', values: ['item_1'] },
    ] },
  },
};
for (const [req, expected] of [
  [filteredBuyerRequest, { ...filteredBuyerRequest, metricPurpose: 'confidence_statistics', format: 'integer' }],
  [{ ...filteredBuyerRequest, update: true }, { ...filteredBuyerRequest, update: true }],
  [{ ...filteredBuyerRequest, metricPurpose: 'observation', format: 'float2' },
    { ...filteredBuyerRequest, metricPurpose: 'observation', format: 'float2' }],
]) {
  const preflight = await captureDryRun(saveValidate, { projectId: 1, operationMode: 'save_metric', req });
  assert.deepEqual(preflight.body.input.req, expected);
  for (const operation of ['validateInput', 'dryRun', 'execute']) {
    const request = await captureDryRun(metricSave, { projectId: 1, req }, operation);
    assert.deepEqual(request.body.input.req, expected);
  }
}

assert.throws(
  () => validateMetricSaveRequest({
    metricId: 'payment_sum_with_invalid_filter',
    metricDefinition: {
      type: 'event', event: 'payment', aggregation: 'sum', property: 'gold',
      filters: { relation: 'and', items: [{ field: 'gold', values: [10] }] },
    },
  }),
  /filters\.items\[0\]\.operator is required/,
);

for (const aggregation of ['total_count', 'user_count', 'active_days']) {
  assert.doesNotThrow(() => validateMetricSaveRequest({
    metricId: `preset_${aggregation}`,
    metricDefinition: { type: 'event', event: 'login', aggregation },
  }));
}

assert.throws(() => validateMetricSaveRequest({
  metricId: 'unsupported_avg_per_user',
  metricDefinition: { type: 'event', event: 'login', aggregation: 'avg_per_user' },
}), /aggregation must be one of: total_count, user_count, active_days, sum, avg, max, distinct_count/);

const updateMetricsRequest = await captureDryRun(experimentUpdateMetrics, {
  projectId: 1,
  expId: 'exp_1',
  metrics: [
    { metricId: 'conversion', metricRole: 'primary' },
    { metricId: 'error_rate', metricRole: 'guardrail' },
  ],
});
assert.deepEqual(updateMetricsRequest.body, {
  input: {
    project_id: 1,
    req: {
      expId: 'exp_1',
      metrics: [
        { metricId: 'conversion', metricRole: 'primary' },
        { metricId: 'error_rate', metricRole: 'guardrail' },
      ],
    },
  },
});
assert.throws(() => experimentUpdateMetrics.validate(makeCtx({
  metrics: [{ metricId: 'watch_metric', metricRole: 'unknown' }],
})), /metricRole must be one of primary, secondary, guardrail/);

assert.doesNotThrow(() => experimentUpdateMetrics.validate(makeCtx({
  metrics: [{ metricId: 'watch_metric', metricRole: 'observation' }],
})));

const submittedEdit = { projectId: 1, expId: 'exp_1', status: 'running',
  metrics: [{ metricId: 'new', metricRole: 'primary' }, { metricId: 'old', metricRole: 'observation' }] };
for (const mode of ['preview', 'confirmed']) {
  const request = await captureDryRun(experimentUpdateMetrics, { ...submittedEdit, mode },
    mode === 'preview' ? 'dryRun' : 'execute');
  assert.deepEqual(request.body.input.req.expectedMetrics, [{ metricId: 'old', metricRole: 'primary' }]);
  assert.deepEqual(request.body.input.req.metrics, submittedEdit.metrics);
}
for (const operation of ['validateInput', 'dryRun', 'execute']) {
  const request = await captureDryRun(experimentSave, {
    ...sampleUpdate, mode: operation === 'execute' ? 'confirmed' : 'preview',
    req: { ...sampleUpdate.req, metrics: submittedEdit.metrics },
  }, operation, { result: true }, {
    ...savedExperiment, status: 'running', exp_cycle: legacyDuration,
    metrics: [{ metric_id: 'old', metric_role: 'primary' }],
  });
  assert.equal(request.requestCount, 2, 'one shared detail read and one save request');
  assert.deepEqual(request.body.input.req, {
    expId: 'draft_1', metrics: submittedEdit.metrics,
    expectedMetrics: [{ metricId: 'old', metricRole: 'primary' }],
    expCycle: { endConditions: { sample: { target: 5000 }, time: { type: 'day', dayNum: 7 } } },
  });
}
await assert.rejects(() => captureDryRun(experimentUpdateMetrics,
  { ...submittedEdit, status: 'ended' }), /cannot be edited/);
if (!process.stdin.isTTY) {
  await assert.rejects(() => captureDryRun(experimentUpdateMetrics, submittedEdit, 'execute'),
    (error) => error.code === 'CONFIRMATION_REQUIRED');
}

const externalExperimentRequest = await captureDryRun(externalExperimentSaveSubmit, {
  projectId: 1,
  expName: 'Partner onboarding test',
  bucketId: '#user_id',
  startTime: '2026-09-01T00:00:00+08:00',
  endTime: '2026-09-15T00:00:00+08:00',
  supposition: 'The new onboarding improves activation.',
  groups: [
    { expGroupName: 'control', isControl: 1, allocation: 30 },
    { expGroupName: 'variant', isControl: 0, allocation: 70 },
  ],
  metrics: [{ metricId: 'activation_rate', metricRole: 'primary' }],
});
assert.equal(externalExperimentRequest.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.experiment.save-submit/dry-run`);
assert.deepEqual(externalExperimentRequest.body, {
  input: {
    project_id: 1,
    req: {
      expType: 'external',
      expName: 'Partner onboarding test',
      bucketId: '#user_id',
      startTime: '2026-09-01T00:00:00+08:00',
      endTime: '2026-09-15T00:00:00+08:00',
      expSupposition: 'The new onboarding improves activation.',
      groups: [
        { expGroupName: 'control', isControl: 1, allocation: 30 },
        { expGroupName: 'variant', isControl: 0, allocation: 70 },
      ],
      metrics: [{ metricId: 'activation_rate', metricRole: 'primary' }],
    },
  },
});
const externalUpdateOptions = {
  projectId: 1, expId: 'ext_1', status: 'running', expName: 'External deadline update',
  bucketId: '#user_id', startTime: '2030-01-01T00:17:29.877+08:00',
  groups: [
    { expGroupId: 'g1', expGroupName: 'control', isControl: 1 },
    { expGroupId: 'g2', expGroupName: 'variant', isControl: 0 },
  ],
  metrics: [{ metricId: 'old', metricRole: 'primary' }],
};
for (const [control, variant] of [[undefined, undefined], [undefined, 50], [0, 100], [-1, 101], [0.5, 99.5], [40, 59], [60, 50]]) {
  const groups = externalUpdateOptions.groups.map((group, index) => ({
    ...group, allocation: index === 0 ? control : variant,
  }));
  for (const expId of ['', 'ext_1']) {
    await assert.rejects(() => captureDryRun(externalExperimentSaveSubmit, {
      ...externalUpdateOptions, expId, status: 'draft', groups,
    }), /allocation/);
  }
}
const legacyGroups = externalUpdateOptions.groups.map((group) => ({ ...group, allocation: 0 }));
const legacyRequest = await captureDryRun(externalExperimentSaveSubmit, {
  ...externalUpdateOptions, groups: legacyGroups,
});
assert.deepEqual(legacyRequest.body.input.req.groups, legacyGroups);
assert.equal(externalExperimentSaveSubmit.flags.find((flag) => flag.name === 'clear-end-time').type, 'boolean');
assert.equal(externalExperimentSaveSubmit.risk, 'write');
for (const options of [externalUpdateOptions, { ...externalUpdateOptions, clearEndTime: false }]) {
  const request = await captureDryRun(externalExperimentSaveSubmit, options);
  assert.equal(Object.hasOwn(request.body.input.req, 'endTime'), false);
  assert.equal(Object.hasOwn(request.body.input.req, 'clearEndTime'), false,
    'ordinary updates must not introduce an unsupported field on older servers');
  assert.equal(request.body.input.req.startTime, externalUpdateOptions.startTime);
}
const retainedDeadline = await captureDryRun(externalExperimentSaveSubmit, {
  ...externalUpdateOptions, endTime: '2030-02-01T00:00:00+08:00',
});
assert.equal(retainedDeadline.body.input.req.endTime, '2030-02-01T00:00:00+08:00');
assert.equal(Object.hasOwn(retainedDeadline.body.input.req, 'clearEndTime'), false);
for (const operation of ['validateInput', 'dryRun', 'execute']) {
  const request = await captureDryRun(externalExperimentSaveSubmit, {
    ...externalUpdateOptions, clearEndTime: true,
  }, operation);
  assert.equal(request.body.input.req.clearEndTime, true);
  assert.equal(request.body.input.req.startTime, externalUpdateOptions.startTime);
  assert.equal(Object.hasOwn(request.body.input.req, 'endTime'), false);
  assert.equal(request.requestCount, 2, 'cancellation must use one read and one save request');
  await assert.rejects(() => captureDryRun(externalExperimentSaveSubmit, {
    ...externalUpdateOptions, clearEndTime: true, endTime: '2030-02-01T00:00:00+08:00',
  }, operation), /--clear-end-time and --end-time cannot be combined/);
}
assert.throws(() => externalExperimentSaveSubmit.validate(makeCtx({
  ...externalUpdateOptions, expId: '', clearEndTime: true,
})), /--clear-end-time requires --exp-id/);
assert.throws(() => externalExperimentSaveSubmit.validate(makeCtx({
  groups: [{ expGroupName: 'control', isControl: 1 }, { expGroupName: 'variant', isControl: 1 }],
  metrics: [{ metricId: 'activation_rate', metricRole: 'primary' }],
})), /exactly one group with isControl=1/);
assert.throws(() => externalExperimentSaveSubmit.validate(makeCtx({
  groups: [{ expGroupName: 'control', isControl: 1 }, { expGroupName: 'variant', isControl: 0 }],
  metrics: [{ metricId: 'activation_rate', metricRole: 'secondary' }],
})), /at least one primary metric binding/);
assert.throws(() => externalExperimentSaveSubmit.validate(makeCtx({
  expId: 'ext_1',
  groups: [{ expGroupName: 'control', isControl: 1 }, { expGroupName: 'variant', isControl: 0 }],
  metrics: [{ metricId: 'activation_rate', metricRole: 'primary' }],
})), /expGroupId is required when --exp-id is provided/);

const whitelistSavePreview = await captureDryRun(featureWhitelistSave, {
  projectId: 1,
  featureKey: 'checkout_color',
  status: 'enable',
  whitelist: [{ bucket_id: '#user_id', rules: [{ ids: ['u1'], value: 'red' }] }],
});

const whitelistListPreview = await captureDryRun(featureWhitelistList, {
  projectId: 1,
  featureKey: 'checkout_color',
});
assert.equal(whitelistListPreview.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.feature_whitelist.list/dry-run`);
assert.deepEqual(whitelistListPreview.body.input,
  { project_id: 1, feature_key: 'checkout_color' });
assert.equal(whitelistSavePreview.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.feature_whitelist.save/dry-run`);
assert.deepEqual(whitelistSavePreview.body, {
  input: {
    project_id: 1,
    feature_key: 'checkout_color',
    status: 'enable',
    whitelist: [{ bucket_id: '#user_id', rules: [{ ids: ['u1'], value: 'red' }] }],
  },
});

assert.doesNotThrow(() => featureWhitelistSave.validate(makeCtx({
  whitelist: [
    { bucket_id: '#user_id', rules: [{ ids: ['same-id'], value: 'red' }] },
    { bucket_id: '#account_id', rules: [{ ids: ['same-id'], value: 'blue' }] },
  ],
})));
assert.throws(() => featureWhitelistSave.validate(makeCtx({
  whitelist: [{
    bucket_id: '#user_id',
    rules: [
      { ids: ['duplicate-id'], value: 'red' },
      { ids: ['duplicate-id'], value: 'blue' },
    ],
  }],
})), /bucket #user_id contains duplicate ID: duplicate-id/);

const whitelistModifyPreview = await captureDryRun(featureWhitelistSave, {
  projectId: 1,
  featureKey: 'checkout_color',
  ruleId: '0001',
  whitelist: [{ bucket_id: '#user_id', rules: [{ ids: ['u2'], value: '' }] }],
});
assert.equal(whitelistModifyPreview.body.input.rule_id, '0001');

const whitelistStatusPreview = await captureDryRun(featureWhitelistUpdateStatus, {
  projectId: 1, ruleId: '0001', status: 'disable',
});
assert.deepEqual(whitelistStatusPreview.body.input,
  { project_id: 1, rule_id: '0001', status: 'disable' });

const whitelistDeletePreview = await captureDryRun(featureWhitelistBatchDelete, {
  projectId: 1, ruleIds: ['0001'],
});
assert.deepEqual(whitelistDeletePreview.body.input, { project_id: 1, rule_ids: ['0001'] });
assert.equal(featureWhitelistBatchDelete.risk, 'high-risk-write');

const audienceTarget = { projectId: 1, featureKey: 'checkout_color' };
const audienceTargetInput = { project_id: 1, feature_key: 'checkout_color' };
const audienceList = await captureDryRun(featureAudienceList, audienceTarget, 'execute', { items: [], total: 0 });
assert.equal(audienceList.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.feature_audience.list/execute`);
assert.deepEqual(audienceList.body.input, audienceTargetInput);

const definitionRequest = { type: 'condition', conditions: { relation: 'and', items: [] } };
const envConfig = {
  relation: 1,
  filts: [{ columnName: 'plan', tableType: '11', calcuSymbol: 'C00', ftv: ['pro'] }],
};
const audienceSave = await captureDryRun(featureAudienceSave, {
  ...audienceTarget, ruleId: '0001', bucketId: '#account_id', value: 'false',
  definitionRequest, envConfig, realtime: false, clusterRefresh: 0.5,
});
assert.equal(audienceSave.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.feature_audience.save/dry-run`);
assert.deepEqual(audienceSave.body.input, {
  ...audienceTargetInput, rule_id: '0001', bucket_id: '#account_id', value: false,
  definition_request: definitionRequest, env_config: envConfig, realtime: false, cluster_refresh: 0.5,
});
assert.throws(() => featureAudienceSave.validate(makeCtx({
  ...audienceTarget, bucketId: '#user_id', value: '0',
})), /at least one/);
assert.throws(() => featureAudienceSave.validate(makeCtx({
  ...audienceTarget, bucketId: '#device_id', value: '0', envConfig,
})), /#device_id/);

const audienceDelete = await captureDryRun(featureAudienceBatchDelete, { ...audienceTarget, ruleIds: ['0001'] });
assert.equal(featureAudienceBatchDelete.risk, 'high-risk-write');
assert.deepEqual(audienceDelete.body.input, { ...audienceTargetInput, rule_ids: ['0001'] });

const featureRequest = await captureDryRun(featureGet, {
  projectId: 1,
  featureKey: 'checkout_color',
  version: 'v2',
});
assert.deepEqual(featureRequest.body, {
  input: { project_id: 1, feature_key: 'checkout_color', version: 'v2' },
});

const enumFeature = { projectId: 1, featureKey: 'checkout_color' };
const enumOptions = [
  { value: 'green', display_name: 'Forest' },
  { value: ' blue ', display_name: 'Ocean' },
];
const enumPreview = await captureDryRun(featureUpdateEnumValues, { ...enumFeature, enumOptions });
assert.equal(enumPreview.url,
  `${HOST}/api/cli/engage/v1/capabilities/experiment.feature.update_enum_values/dry-run`);
assert.deepEqual(enumPreview.body.input,
  { project_id: 1, feature_key: 'checkout_color', enum_options: enumOptions });
const clearEnums = await captureDryRun(featureUpdateEnumValues, { ...enumFeature, enumOptions: [] }, 'execute', { result: true });
assert.match(clearEnums.url, /update_enum_values\/execute$/);
assert.deepEqual(clearEnums.body.input.enum_options, []);
assert.equal(clearEnums.result.result, true);
assert.equal(featureUpdateEnumValues.risk, 'write');
assert.equal(featureUpdateEnumValues.flags.some(flag => flag.name === 'enum-values'), false);
for (const invalidOptions of [undefined, null, '[]', [true], [42], ['green'],
  [{ value: 'green' }], [{ value: 'green', display_name: ' ' }]]) {
  assert.throws(() => featureUpdateEnumValues.preflight(makeCtx({ ...enumFeature, enumOptions: invalidOptions })),
    /--enum-options/);
}
const enumDetail = await captureDryRun(featureGet, enumFeature, 'execute',
  { item: { feature_key: 'checkout_color', enum_options: enumOptions } });
assert.deepEqual(enumDetail.result.item.enum_options.map(option => ({ ...option })), enumOptions);

const enumDraft = {
  expName: 'Checkout colors',
  expType: 'feature',
  featureKeyList: ['checkout_color'],
  groups: [
    { expGroupName: 'control', isControl: 1, allocation: 50, expGroupValue: JSON.stringify(['green']) },
    { expGroupName: 'variant', isControl: 0, allocation: 50, expGroupValue: JSON.stringify([' blue ']) },
  ],
};
const enumExperiment = await captureDryRun(experimentSave, { projectId: 1, req: enumDraft }, 'execute');
assert.equal(enumExperiment.requestCount, 1);
assert.deepEqual(enumExperiment.body.input, { project_id: 1, req: enumDraft });

const deleteRequest = await captureDryRun(trafficLayerBatchDelete, {
  projectId: 1,
  layerIds: ['layer_1'],
});
assert.deepEqual(deleteRequest.body, {
  input: { project_id: 1, layer_ids: ['layer_1'] },
});

assert.equal(trafficLayerBatchDelete.risk, 'high-risk-write');
process.stdout.write('experiment capability command contract: OK\n');
