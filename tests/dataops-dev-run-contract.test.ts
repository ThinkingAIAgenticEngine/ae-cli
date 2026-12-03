/**
 * DataOps DEV workflow run command contract and --wait polling tests.
 *
 * Run:
 *   npx tsx tests/dataops-dev-run-contract.test.ts
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CliValidationError } from '../src/core/errors.js';
import type { Command, DryRunResult, RuntimeContext } from '../src/framework/types.js';
import flowCommands, {
  createPythonTask,
  getDevRun,
  getPythonTask,
  getSqlTask,
  listDevRunParams,
  listDevRuns,
  runDevFlow,
  stopDevRun,
  updatePythonTask,
} from '../src/commands/te-dataops/flow/index.js';
import { waitForDevRun } from '../src/commands/te-dataops/flow/dev-run-options.js';

let pass = 0;
let fail = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    pass += 1;
    process.stdout.write(`  ok - ${name}\n`);
  } catch (err) {
    fail += 1;
    process.stderr.write(`  FAIL - ${name}\n`);
    process.stderr.write(`        ${err instanceof Error ? err.message : String(err)}\n`);
  }
}

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    has: (name) => Object.prototype.hasOwnProperty.call(values, name),
    str: (name) => String(values[name] ?? ''),
    num: (name) => Number(values[name] ?? 0),
    optionalNum: (name) => values[name] === undefined || values[name] === '' ? undefined : Number(values[name]),
    int64: (name) => BigInt(String(values[name] ?? 0)),
    optionalInt64: (name) => values[name] === undefined || values[name] === '' ? undefined : BigInt(String(values[name])),
    bool: (name) => Boolean(values[name]),
    optionalBool: (name) => typeof values[name] === 'boolean' ? values[name] : undefined,
    json: (name) => {
      const raw = values[name];
      if (raw === undefined || raw === null) return undefined;
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    },
    list: (name) => {
      const raw = values[name];
      if (Array.isArray(raw)) return raw.map(String);
      if (raw === undefined || raw === null) return [];
      return [String(raw)];
    },
    communityReport: async () => undefined,
    localDataUpload: async () => undefined,
    host: () => 'http://ta1-60.example.test',
    mcpUrl: () => undefined,
    service: () => 'dataops_flow',
    out: async () => undefined,
  };
}

async function runDryRun(command: Command, context: RuntimeContext): Promise<DryRunResult> {
  command.validate?.(context);
  const result = await command.dryRun?.(context);
  assert.ok(result, `${command.command} must implement dryRun`);
  return result as DryRunResult;
}

console.log('dataops dev run contract');

await test('all five DEV run commands are registered with expected risk levels and spaceCode required', () => {
  const byName = new Map(flowCommands.map((cmd) => [cmd.command, cmd]));
  const expected: Array<[string, Command, 'read' | 'write' | 'high-risk-write']> = [
    ['+list_dev_run_params', listDevRunParams, 'read'],
    ['+run_dev_flow', runDevFlow, 'write'],
    ['+list_dev_runs', listDevRuns, 'read'],
    ['+get_dev_run', getDevRun, 'read'],
    ['+stop_dev_run', stopDevRun, 'high-risk-write'],
  ];

  for (const [name, instance, risk] of expected) {
    assert.equal(byName.get(name), instance, `${name} registration`);
    assert.equal(instance.risk, risk, `${name} risk`);
    const spaceFlag = instance.flags.find((flag) => flag.name === 'spaceCode');
    assert.equal(spaceFlag?.required, true, `${name} spaceCode required`);
  }

  assert.ok(!runDevFlow.flags.some((flag) => flag.name === 'dependType'));
  assert.ok(!listDevRunParams.flags.some((flag) => flag.name === 'dependType'));
});

await test('dry-run requests match Gaia REST contract for all five DEV run commands', async () => {
  const paramsSingle = await runDryRun(listDevRunParams, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    taskCode: 2001,
  }));
  assert.equal(paramsSingle.method, 'GET');
  assert.match(paramsSingle.url, /\/workflow\/dev-run-params\?spaceCode=cli&flowCode=1001&taskCode=2001$/);

  const paramsWhole = await runDryRun(listDevRunParams, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
  }));
  assert.match(paramsWhole.url, /\/workflow\/dev-run-params\?spaceCode=cli&flowCode=1001$/);

  const runSingle = await runDryRun(runDevFlow, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    taskCode: 2001,
    baseDate: '2026-11-22',
    params: { upstream_val: 'mock_1' },
    failureStrategy: 'end',
    wait: true,
    timeout: 90,
  }));
  assert.equal(runSingle.method, 'POST');
  assert.equal(runSingle.url, 'http://ta1-60.example.test/api/cli/dataops/v1/gaia/workflow/dev-runs');
  assert.deepEqual(runSingle.body, {
    spaceCode: 'cli',
    flowCode: 1001,
    taskCode: 2001,
    baseDate: '2026-11-22',
    params: { upstream_val: 'mock_1' },
    failureStrategy: 'END',
  });

  const list = await runDryRun(listDevRuns, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    limit: 15,
  }));
  assert.equal(list.method, 'GET');
  assert.match(list.url, /\/workflow\/dev-runs\?spaceCode=cli&flowCode=1001&limit=15$/);

  const detail = await runDryRun(getDevRun, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    executeId: 501,
    taskCode: 2001,
    includeLog: true,
    tailLines: 150,
    maxRows: 30,
    rawAnsi: false,
  }));
  assert.equal(detail.method, 'GET');
  assert.equal(detail.params?.executeId, 501);
  assert.equal(detail.params?.taskCode, 2001);
  assert.equal(detail.params?.includeLog, true);
  assert.equal(detail.params?.tailLines, 150);
  assert.equal(detail.params?.maxRows, 30);
  assert.equal(detail.params?.rawAnsi, false);

  const stop = await runDryRun(stopDevRun, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    executeId: 501,
  }));
  assert.equal(stop.method, 'POST');
  assert.equal(stop.url, 'http://ta1-60.example.test/api/cli/dataops/v1/gaia/workflow/dev-runs/stop');
  assert.deepEqual(stop.body, {
    spaceCode: 'cli',
    flowCode: 1001,
    executeId: 501,
  });
});

await test('validation rejects invalid dates, params, conflicts, and out-of-range bounds', () => {
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, baseDate: '2026/11/22' })),
    (err) => err instanceof CliValidationError && /yyyy-MM-dd/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, params: ['a'] })),
    (err) => err instanceof CliValidationError && /JSON object/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, params: { k: 123 } })),
    (err) => err instanceof CliValidationError && /must be a string/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({
      spaceCode: 'cli',
      flowCode: 1001,
      baseDate: '2026-11-22',
      params: { bd: '2026-11-20' },
    })),
    (err) => err instanceof CliValidationError && /baseDate/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, timeout: 60 })),
    (err) => err instanceof CliValidationError && /--wait/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, wait: true, timeout: 5 })),
    (err) => err instanceof CliValidationError && /10 and 600/.test(err.message),
  );

  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, failureStrategy: 'RETRY' })),
    (err) => err instanceof CliValidationError && /CONTINUE or END/.test(err.message),
  );

  assert.throws(
    () => listDevRuns.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, limit: 51 })),
    (err) => err instanceof CliValidationError && /1 and 50/.test(err.message),
  );

  assert.throws(
    () => getDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: 5, tailLines: 1001 })),
    (err) => err instanceof CliValidationError && /1 and 1000/.test(err.message),
  );

  assert.throws(
    () => getDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: 5, maxRows: 201 })),
    (err) => err instanceof CliValidationError && /1 and 200/.test(err.message),
  );
});

await test('waitForDevRun polls with backoff until terminal status and returns timedOut=true cleanly on expiry', async () => {
  let clock = 0;
  const sleeps: number[] = [];
  let calls = 0;
  const done = await waitForDevRun({
    timeoutSeconds: 30,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    fetchRun: async () => {
      calls += 1;
      if (calls < 3) {
        return { executeId: 501, status: 'RUNNING', isTerminal: false };
      }
      return {
        executeId: 501,
        status: 'SUCCESS',
        isTerminal: true,
        taskDetail: { taskCode: 2001, log: { text: 'ok' } },
      };
    },
  });
  assert.equal(done.status, 'SUCCESS');
  assert.equal(done.timedOut, false);
  assert.deepEqual(sleeps, [2000, 3000]);

  clock = 0;
  const timedOut = await waitForDevRun({
    timeoutSeconds: 10,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    fetchRun: async () => ({ executeId: 502, status: 'RUNNING', isTerminal: false }),
  });
  assert.equal(timedOut.status, 'RUNNING');
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.executeId, 502);
  assert.equal(timedOut.waitTimeoutSeconds, 10);
});

await test('skill and reference document DEV run two-mode contract, high-risk stop, and transitional metadata', async () => {
  const [skill, devRunRef, flowPythonRef] = await Promise.all([
    readFile(new URL('../skills/ae-dataops/SKILL.md', import.meta.url), 'utf8'),
    readFile(new URL('../skills/ae-dataops/references/dataops-flow-dev-run.md', import.meta.url), 'utf8'),
    readFile(new URL('../skills/ae-dataops/references/dataops-flow-python.md', import.meta.url), 'utf8'),
  ]);

  assert.match(skill, /references\/dataops-flow-dev-run\.md/);
  assert.match(skill, /\+run_dev_flow/);
  assert.match(skill, /\+stop_dev_run/);
  assert.match(flowPythonRef, /dataops-flow-dev-run\.md/);
  assert.match(devRunRef, /TASK_ONLY/);
  assert.match(devRunRef, /--wait/);
  assert.match(devRunRef, /`ae-cli dataops_flow \+stop_dev_run` \|[^|]+\| high-risk-write \|/);
  assert.match(devRunRef, /flow_list_dev_run_params/);
  assert.match(devRunRef, /flow_stop_dev_run/);
  assert.match(devRunRef, /Review after: 2026-12-22/);
});

await test('impact and compatibility: existing PROD +execute_flow and workflow commands remain untouched', async () => {
  const byName = new Map(flowCommands.map((cmd) => [cmd.command, cmd]));
  const executeFlowCmd = byName.get('+execute_flow');
  assert.ok(executeFlowCmd, '+execute_flow must remain registered');
  assert.ok(byName.get('+create_sql_task'), '+create_sql_task must remain registered');
  assert.equal(byName.get('+get_sql_task'), getSqlTask);
  assert.equal(byName.get('+create_python_task'), createPythonTask);
  assert.equal(byName.get('+get_python_task'), getPythonTask);
  assert.equal(byName.get('+update_python_task'), updatePythonTask);
  assert.ok(byName.get('+preview_release_flow'), '+preview_release_flow must remain registered');
  assert.ok(byName.get('+release_flow'), '+release_flow must remain registered');

  assert.equal(executeFlowCmd.risk, 'write');
  assert.deepEqual(executeFlowCmd.flags.map((f) => f.name), ['spaceCode', 'flowCode', 'baseDate']);
  const prodDryRun = await runDryRun(executeFlowCmd, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    baseDate: '2026-11-22',
  }));
  assert.equal(prodDryRun.method, 'POST');
  assert.equal(prodDryRun.url, 'http://ta1-60.example.test/api/cli/dataops/v1/gaia/workflow/flow-execution');
  assert.deepEqual(prodDryRun.body, {
    spaceCode: 'cli',
    flowCode: 1001,
    baseDate: '2026-11-22',
  });

  // Matching --baseDate and --params.bd is accepted
  const matchedDryRun = await runDryRun(runDevFlow, ctx({
    spaceCode: 'cli',
    flowCode: 1001,
    baseDate: '2026-11-22',
    params: { bd: '2026-11-22' },
  }));
  assert.deepEqual(matchedDryRun.body, {
    spaceCode: 'cli',
    flowCode: 1001,
    baseDate: '2026-11-22',
    params: { bd: '2026-11-22' },
  });
});

await test('negative logic: impossible dates, blank/null params, non-positive IDs, and lower/upper bounds are rejected', () => {
  for (const badDate of ['2026-02-30', '2026-13-01', '2026-04-31']) {
    assert.throws(
      () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, baseDate: badDate })),
      (err) => err instanceof CliValidationError && /calendar date/.test(err.message),
      `expected rejection for ${badDate}`,
    );
  }
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, params: { '  ': 'v' } })),
    (err) => err instanceof CliValidationError && /non-empty/.test(err.message),
  );
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, params: { k: null } })),
    (err) => err instanceof CliValidationError && /must be a string/.test(err.message),
  );
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 0 })),
    (err) => err instanceof CliValidationError && /positive/.test(err.message),
  );
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, taskCode: -5 })),
    (err) => err instanceof CliValidationError && /positive/.test(err.message),
  );
  assert.throws(
    () => runDevFlow.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, wait: true, timeout: 601 })),
    (err) => err instanceof CliValidationError && /10 and 600/.test(err.message),
  );
  assert.throws(
    () => listDevRuns.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, limit: 0 })),
    (err) => err instanceof CliValidationError && /1 and 50/.test(err.message),
  );
  assert.throws(
    () => getDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: 0 })),
    (err) => err instanceof CliValidationError && /positive/.test(err.message),
  );
  assert.throws(
    () => getDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: 5, tailLines: 0 })),
    (err) => err instanceof CliValidationError && /1 and 1000/.test(err.message),
  );
  assert.throws(
    () => getDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: 5, maxRows: 0 })),
    (err) => err instanceof CliValidationError && /1 and 200/.test(err.message),
  );
  assert.throws(
    () => stopDevRun.validate?.(ctx({ spaceCode: 'cli', flowCode: 1001, executeId: -1 })),
    (err) => err instanceof CliValidationError && /positive/.test(err.message),
  );
});

await test('waitForDevRun stops immediately on FAILED/KILLED/PAUSED and propagates fetch errors', async () => {
  for (const status of ['FAILED', 'KILLED', 'PAUSED']) {
    let sleeps = 0;
    const res = await waitForDevRun({
      timeoutSeconds: 30,
      sleep: async () => { sleeps += 1; },
      fetchRun: async () => ({ executeId: 601, status, isTerminal: true }),
    });
    assert.equal(res.status, status);
    assert.equal(res.timedOut, false);
    assert.equal(sleeps, 0);
  }

  await assert.rejects(
    () => waitForDevRun({
      timeoutSeconds: 30,
      sleep: async () => {},
      fetchRun: async () => { throw new Error('network boom'); },
    }),
    /network boom/,
  );
});

process.stdout.write(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
