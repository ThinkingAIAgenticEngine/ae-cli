import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import commands, {
  approvalGet, approvalSubmit, approvalApprove, approvalReject, approvalWithdraw,
  approverList, approverAdd, approverDelete, approverGetConfig, approverUpdateConfig,
} from '../../src/commands/te-experiment/index.ts';

const HOST = 'http://localhost';
const configDir = mkdtempSync(join(tmpdir(), 'ae-experiment-approval-'));
const previousConfigDir = process.env.TE_AGENT_CLI_CONFIG_DIR;
writeFileSync(join(configDir, 'cli-token.json'), JSON.stringify({ url: HOST, token: 'cli_test_token' }));
process.env.TE_AGENT_CLI_CONFIG_DIR = configDir;
after(() => {
  rmSync(configDir, { recursive: true, force: true });
  if (previousConfigDir === undefined) delete process.env.TE_AGENT_CLI_CONFIG_DIR;
  else process.env.TE_AGENT_CLI_CONFIG_DIR = previousConfigDir;
});

const proposal = { approval_id: 42, state: 'pending_review', initial_submission: true,
  can_approve: true, can_reject: true, can_cancel: false,
  configuration: { exp_id: 'exp_1', allocation: 20 } };
const cases = [
  [approvalGet, { project_id: 1, exp_id: 'exp_1' }, { item: proposal }],
  [approvalSubmit, { project_id: 1, exp_id: 'exp_1' }, { result: 'exp_1' }],
  [approvalApprove, { project_id: 1, exp_id: 'exp_1', approval_id: 42 }, { result: true }],
  [approvalReject, { project_id: 1, exp_id: 'exp_1', approval_id: 42, reason: 'Reduce traffic' }, { result: true }],
  [approvalWithdraw, { project_id: 1, exp_id: 'exp_1', approval_id: 42 }, { result: true }],
  [approverList, { project_id: 1 }, { items: [{ approver: 'open_1', eligible: true }], total: 1 }],
  [approverAdd, { project_id: 1, approvers: ['open_1', 'open_2'] }, { result: true }],
  [approverDelete, { project_id: 1, approver: 'open_1' }, { result: true }],
  [approverGetConfig, { project_id: 1 }, { cross_approval_enabled: true }],
  [approverUpdateConfig, { project_id: 1, cross_approval_enabled: false }, { cross_approval_enabled: false }],
];

function context(input) {
  const value = (name) => input[name.replaceAll('-', '_')];
  return {
    str: (name) => String(value(name) ?? ''), num: (name) => Number(value(name) ?? 0),
    optionalBool: (name) => typeof value(name) === 'boolean' ? value(name) : undefined,
    json: value, host: () => HOST, service: () => 'experiment',
  };
}

function runCli(args, response = null, status = 200, expectedPath = null) {
  const hook = 'data:text/javascript,' + encodeURIComponent(`
    let calls = 0;
    let reads = 0;
    globalThis.fetch = async (url, init) => {
      if (new URL(url).pathname === '/v1/ta/cli/config') {
        return new Response(JSON.stringify({ data: { versions: {} } }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (${JSON.stringify(args.includes('ext_1') && args.includes('--metrics'))}
          && new URL(url).pathname.endsWith('/experiment.experiment.get/execute')) {
        if (++reads > 1) throw new Error('Unexpected repeated metric preflight');
        return Response.json({ ok: true, data: { item: { exp_id: 'ext_1', status: 'running',
          metrics: [{ metric_id: 'm1', metric_role: 'primary' }] } } });
      }
      if (${JSON.stringify(expectedPath)} && new URL(url).pathname !== ${JSON.stringify(expectedPath)}) {
        throw new Error('Unexpected gateway path');
      }
      if (++calls > 1) throw new Error('Unexpected retry or approval discovery');
      return new Response(JSON.stringify(${JSON.stringify(response)} ?? {
        ok: true, data: { url: String(url), input: JSON.parse(init.body).input }
      }), { status: ${status}, headers: { 'Content-Type': 'application/json' } });
    };
  `);
  return spawnSync(process.execPath, [
    '--import', 'tsx', '--import', hook, 'src/index.ts', '--no-update-check', ...args,
  ], { encoding: 'utf8', env: { ...process.env, CI: 'true' } });
}

test('metric edits preview, require explicit confirmation, then submit the original bindings', () => {
  const args = ['experiment', 'experiment', 'update-metrics', '-p', '1', '--exp-id', 'ext_1',
    '--metrics', JSON.stringify([{ metricId: 'm2', metricRole: 'primary' }])];
  const preview = runCli([...args, '--dry-run']);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stderr, /affected history/);
  const refused = runCli(args, null, 200, '/no-write-expected');
  assert.equal(refused.status, 1);
  assert.equal(JSON.parse(refused.stderr).error.code, 'CONFIRMATION_REQUIRED');
  const confirmed = runCli([...args, '--yes']);
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.deepEqual(JSON.parse(confirmed.stdout).data.input.req.expectedMetrics,
    [{ metricId: 'm1', metricRole: 'primary' }]);
});

test('old external creation payload without allocations fails before a write', () => {
  const result = runCli(['experiment', 'external-experiment', 'save-submit', '-p', '1',
    '--exp-name', 'External', '--bucket-id', '#user_id', '--start-time', '2030-01-01T00:00:00+08:00',
    '--groups', JSON.stringify([{ expGroupName: 'control', isControl: 1 }, { expGroupName: 'variant', isControl: 0 }]),
    '--metrics', JSON.stringify([{ metricId: 'm1', metricRole: 'primary' }])], null, 200, '/no-write-expected');
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(JSON.parse(result.stderr).error.message, /--groups\[0\]\.allocation/);
});

test('real CLI expresses explicit external deadline cancellation and rejects conflicting times', () => {
  const args = ['experiment', 'external-experiment', 'save-submit', '-p', '1',
    '--exp-id', 'ext_1', '--exp-name', 'External deadline update', '--bucket-id', '#user_id',
    '--start-time', '2030-01-01T00:17:29.877+08:00',
    '--groups', JSON.stringify([
      { expGroupId: 'g1', expGroupName: 'control', isControl: 1 },
      { expGroupId: 'g2', expGroupName: 'variant', isControl: 0 },
    ]), '--metrics', JSON.stringify([{ metricId: 'm1', metricRole: 'primary' }])];
  const preview = runCli([...args, '--clear-end-time', 'true', '--dry-run']);
  assert.equal(preview.status, 0, preview.stderr);
  const request = JSON.parse(preview.stdout).data.input.req;
  assert.equal(request.clearEndTime, true);
  assert.equal(request.startTime, '2030-01-01T00:17:29.877+08:00');
  assert.equal(Object.hasOwn(request, 'endTime'), false);

  const unchanged = runCli([...args, '--clear-end-time', 'false', '--dry-run']);
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.equal(Object.hasOwn(JSON.parse(unchanged.stdout).data.input.req, 'clearEndTime'), false);

  const conflict = runCli([...args, '--clear-end-time', 'true',
    '--end-time', '2030-02-01T00:00:00+08:00', '--dry-run'], null, 200, '/no-write-expected');
  assert.equal(conflict.status, 1);
  assert.equal(conflict.stdout, '');
  assert.match(JSON.parse(conflict.stderr).error.message, /cannot be combined/);

  const unsupported = runCli([...args, '--clear-end-time', 'true'], {
    ok: false, error: { type: 'validation', code: 'INVALID_CAPABILITY_INPUT',
      message: 'Unknown field clearEndTime' },
  }, 400, '/api/cli/engage/v1/capabilities/experiment.experiment.save-submit/execute');
  assert.equal(unsupported.status, 1);
  assert.equal(JSON.parse(unsupported.stderr).error.code, 'INVALID_CAPABILITY_INPUT');
});

test('all approval commands register and use the authenticated engage gateway without extra calls', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [command, input, data] of cases) {
      assert.ok(commands.includes(command));
      assert.equal(command.risk, [approverDelete, approverUpdateConfig].includes(command) ? 'high-risk-write'
        : [approvalGet, approverList, approverGetConfig].includes(command) ? 'read' : 'write');
      for (const [operation, endpoint] of [
        ['validateInput', 'validate'], ['dryRun', 'dry-run'], ['execute', 'execute'],
      ]) {
        const requests = [];
        globalThis.fetch = async (url, init) => {
          requests.push({ url: String(url), method: init.method, headers: init.headers,
            input: JSON.parse(init.body).input });
          return new Response(JSON.stringify({ ok: true, data }), {
            headers: { 'Content-Type': 'application/json' },
          });
        };
        const result = await command[operation](context(input));
        assert.equal(requests.length, 1, `${command.capabilityId} must not substitute a newer approval`);
        assert.equal(requests[0].url,
          `${HOST}/api/cli/engage/v1/capabilities/${command.capabilityId}/${endpoint}`);
        assert.equal(requests[0].method, 'POST');
        assert.deepEqual(requests[0].input, input);
        assert.equal(requests[0].headers['cli-token'], 'cli_test_token');
        assert.equal(requests[0].headers.Authorization, undefined);
        assert.deepEqual(JSON.parse(JSON.stringify(result)), data);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('local validation rejects unsafe IDs, empty reasons, and invalid approver arrays', () => {
  for (const [command, input] of cases) {
    for (const project_id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1,
      '1.0000000000000001', '0.99999999999999999', '1e0', '0x1']) {
      assert.throws(() => command.validate(context({ ...input, project_id })),
        /--project-id must be a positive safe integer/);
    }
    if ('exp_id' in input) {
      assert.throws(() => command.validate(context({ ...input, exp_id: '  ' })), /--exp-id/);
    }
  }
  for (const command of [approvalApprove, approvalReject, approvalWithdraw]) {
    for (const approval_id of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => command.validate(context({ project_id: 1, exp_id: 'exp_1',
        approval_id, reason: 'Rejected' })), /--approval-id/);
    }
  }
  for (const reason of ['', '  ', 'x'.repeat(73), '😀'.repeat(37)]) {
    assert.throws(() => approvalReject.validate(context({ project_id: 1, exp_id: 'exp_1',
      approval_id: 42, reason })), /--reason/);
  }
  assert.doesNotThrow(() => approvalReject.validate(context({ project_id: 1, exp_id: 'exp_1',
    approval_id: 42, reason: ` ${'x'.repeat(72)} ` })));
  for (const approvers of [null, {}, [], [''], ['  '], [1], Array(11).fill('open_1')]) {
    assert.throws(() => approverAdd.validate(context({ project_id: 1, approvers })), /--approvers/);
  }
  assert.doesNotThrow(() => approverAdd.validate(context({ project_id: 1,
    approvers: Array.from({ length: 10 }, (_, i) => `open_${i}`) })));
  assert.throws(() => approverDelete.validate(context({ project_id: 1, approver: '  ' })), /--approver/);
});

test('raw approval ID validation rejects rounding before transport and preserves exact integer boundaries', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body).input);
    return new Response(JSON.stringify({ ok: true, data: { result: true } }), {
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    for (const command of [approvalApprove, approvalReject, approvalWithdraw]) {
      for (const operation of ['validateInput', 'dryRun', 'execute']) {
        for (const approval_id of ['41.9999999999999999', '42.0000000000000001',
          '42.0', '4.2e1', '0x2a', '+42', '9007199254740993']) {
          await assert.rejects(command[operation](context({
            project_id: '1', exp_id: 'exp_1', approval_id, reason: 'Review fixture',
          })), /--approval-id must be a positive safe integer/);
        }
      }
    }
    assert.equal(requests.length, 0, 'invalid IDs must not reach the gateway');
    for (const command of [approvalApprove, approvalReject, approvalWithdraw]) {
      for (const [approval_id, expected] of [
        ['1', 1], ['42', 42], ['00042', 42],
        [` ${Number.MAX_SAFE_INTEGER} `, Number.MAX_SAFE_INTEGER],
      ]) {
        await command.dryRun(context({ project_id: '1', exp_id: 'exp_1',
          approval_id, reason: 'Review fixture' }));
        assert.equal(requests.at(-1).approval_id, expected);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('real CLI rejects fractional IDs before validation, preview, execution, and confirmation gates', () => {
  for (const action of ['approve', 'reject', 'withdraw']) {
    for (const mode of [[], ['--validate'], ['--dry-run']]) {
      const rawId = mode.length ? '42.0000000000000001' : '41.9999999999999999';
      const result = runCli(['experiment', 'approval', action, '-p', '1', '--exp-id', 'exp_1',
        '--approval-id', rawId, ...(action === 'reject' ? ['--reason', 'Review fixture'] : []),
        ...mode], null, 200, '/no-capability-request-expected');
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.equal(JSON.parse(result.stderr).error.type, 'validation');
      assert.match(JSON.parse(result.stderr).error.message, /--approval-id must be a positive safe integer/);
    }
  }
  const invalidProject = runCli(['experiment', 'approver', 'delete', '-p', '1.0000000000000001',
    '--approver', 'open_1'], null, 200, '/no-capability-request-expected');
  assert.equal(invalidProject.status, 1);
  assert.equal(invalidProject.stdout, '');
  const error = JSON.parse(invalidProject.stderr).error;
  assert.equal(error.type, 'validation');
  assert.match(error.message, /--project-id must be a positive safe integer/);
  assert.notEqual(error.code, 'CONFIRMATION_REQUIRED');

  const valid = runCli(['experiment', 'approval', 'approve', '-p', '1', '--exp-id', 'exp_1',
    '--approval-id', String(Number.MAX_SAFE_INTEGER), '--dry-run']);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(JSON.parse(valid.stdout).data.input.approval_id, Number.MAX_SAFE_INTEGER);
});

test('real CLI maps flags, preserves round IDs, and requires confirmation for high-risk settings changes', () => {
  for (const [command, input] of cases) {
    const flags = Object.entries(input).flatMap(([key, value]) => [
      key === 'project_id' ? '-p' : `--${key.replaceAll('_', '-')}`,
      typeof value === 'object' ? JSON.stringify(value) : String(value),
    ]);
    const args = ['experiment', command.resource, command.command, ...flags];
    const preview = runCli([...args, '--dry-run']);
    assert.equal(preview.status, 0, preview.stderr);
    const output = JSON.parse(preview.stdout);
    assert.equal(output.ok, true);
    assert.deepEqual(output.data.input, input);
    assert.equal(output.data.url,
      `${HOST}/api/cli/engage/v1/capabilities/${command.capabilityId}/dry-run`);
    const execution = runCli(command.risk === 'high-risk-write' ? [...args, '--yes'] : args);
    assert.equal(execution.status, 0, execution.stderr);
    assert.deepEqual(JSON.parse(execution.stdout).data.input, input);
    assert.equal(JSON.parse(execution.stdout).data.url,
      `${HOST}/api/cli/engage/v1/capabilities/${command.capabilityId}/execute`);
  }
  for (const [action, ...flags] of [
    ['delete', '--approver', 'open_1'],
    ['update-config', '--cross-approval-enabled', 'true'],
    ['update-config', '--cross-approval-enabled', 'false'],
  ]) {
    const blocked = runCli(['experiment', 'approver', action, '-p', '1', ...flags], null, 200, '/no-write-expected');
    assert.equal(blocked.status, 1);
    assert.equal(blocked.stdout, '');
    assert.equal(JSON.parse(blocked.stderr).error.code, 'CONFIRMATION_REQUIRED');
  }
  for (const action of ['approve', 'reject', 'withdraw']) {
    const missing = runCli(['experiment', 'approval', action, '-p', '1', '--exp-id', 'exp_1',
      ...(action === 'reject' ? ['--reason', 'Rejected'] : [])]);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, '');
    assert.equal(JSON.parse(missing.stderr).error.type, 'validation');
    assert.match(JSON.parse(missing.stderr).error.message, /--approval-id/);
  }
  const invalid = runCli(['experiment', 'approval', 'approve', '-p', '1', '--exp-id', 'exp_1',
    '--approval-id', '9007199254740993', '--dry-run']);
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stderr).error.type, 'validation');
});

test('approval reads preserve null, proposal, and independent runtime status', () => {
  const restricted = { ...proposal, can_approve: false, can_reject: false, review_restriction: 'self_review' };
  for (const item of [null, proposal, restricted]) {
    const result = runCli(['experiment', 'approval', 'get', '-p', '1', '--exp-id', 'exp_1'],
      { ok: true, data: { item } });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).data, { item });
  }
  const items = [
    { exp_id: 'exp_1', exp_type: 'feature', status: 'running', approval: proposal,
      mapping_status: 'pending_review', allocation: 10 },
    { exp_id: 'exp_2', exp_type: 'feature', status: 'pending', approval: null, allocation: 20 },
    { exp_id: 'exp_3', exp_type: 'external', status: 'running', approval: null },
    { exp_id: 'legacy_ext', exp_type: 'external', status: 'draft',
      mapping_status: 'pending_review', approval: proposal },
    { exp_id: 'exp_4', exp_type: 'feature', status: 'paused', allocation: 20,
      start_time: '2026-11-01T12:00:00+08:00',
      approval: { ...proposal, state: 'withdrawn', can_approve: false, can_reject: false } },
  ];
  for (const item of items) {
    const detail = runCli(['experiment', 'experiment', 'get', '-p', '1', '--exp-id', item.exp_id],
      { ok: true, data: { item } });
    assert.equal(detail.status, 0, detail.stderr);
    assert.deepEqual(JSON.parse(detail.stdout).data, { item });
  }
  const list = runCli(['experiment', 'experiment', 'list', '-p', '1'],
    { ok: true, data: { items, total: items.length } });
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(JSON.parse(list.stdout).data, { items, total: items.length });
});

test('cross-approval update rejects a missing switch value before contacting the gateway', () => {
  const update = ['experiment', 'approver', 'update-config', '-p', '1'];
  for (const flags of [
    ['--cross-approval-enabled', '--yes'],
    ['--yes', '--cross-approval-enabled'],
    ['--cross-approval-enabled', '--dry-run'],
    ['--cross-approval-enabled', '--validate'],
    ['--cross-approval-enabled=', '--yes'],
  ]) {
    const invalid = runCli([...update, ...flags], null, 200, '/no-write-expected');
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    const { error } = JSON.parse(invalid.stderr);
    assert.equal(error.type, 'validation');
    assert.match(error.message, /--cross-approval-enabled/);
  }
});

test('cross-approval settings keep strict values and do not fall back to another endpoint', () => {
  const update = ['experiment', 'approver', 'update-config', '-p', '1'];
  const invalidValues = ['invalid', '0', '1', 'on', 'off', 'yes', 'no', 'TRUE', 'FALSE'];
  for (const flags of [[], ...invalidValues.map((value) => ['--cross-approval-enabled', value])]) {
    const invalid = runCli([...update, ...flags, '--dry-run'], null, 200, '/no-write-expected');
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    const { error } = JSON.parse(invalid.stderr);
    assert.equal(error.type, 'validation');
    assert.match(error.message, /--cross-approval-enabled/);
  }
  const path = '/api/cli/engage/v1/capabilities/experiment.approver.update_config/execute';
  const args = [...update, '--cross-approval-enabled', 'true', '--yes'];
  const updated = runCli(args, null, 200, path);
  assert.equal(updated.status, 0, updated.stderr);
  assert.deepEqual(JSON.parse(updated.stdout).data.input, { project_id: 1, cross_approval_enabled: true });
  const disabled = runCli([...update, '--cross-approval-enabled=false', '--yes'], null, 200, path);
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.deepEqual(JSON.parse(disabled.stdout).data.input, { project_id: 1, cross_approval_enabled: false });
  for (const [status, type, code] of [
    [404, 'api', 'CAPABILITY_NOT_FOUND'],
    [400, 'validation', 'EXPERIMENT_APPROVAL_APPROVERS_MINIMUM'],
  ]) {
    const envelope = { ok: false, error: { type, code, message: 'Cross-approval settings could not be updated.',
      hint: status === 404 ? 'Use a server that exposes cross-approval settings.' : 'Configure eligible experiment approvers.' } };
    const failed = runCli(args, envelope, status, path);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.deepEqual(JSON.parse(failed.stderr), envelope);
  }
});

test('compatible draft submission retains the legacy request on older and approval-enabled backends', () => {
  const managePath = '/api/cli/engage/v1/capabilities/experiment.experiment.manage/execute';
  const detailPath = '/api/cli/engage/v1/capabilities/experiment.experiment.get/execute';
  for (const item of [
    { exp_id: 'exp_1', status: 'pending' },
    { exp_id: 'exp_1', status: 'pending', approval: null },
    { exp_id: 'exp_1', status: 'draft', approval: proposal, mapping_status: 'pending_review' },
  ]) {
    const submission = runCli(['experiment', 'experiment', 'manage', '-p', '1',
      '--exp-id', 'exp_1', '--target-status', 'pending'], null, 200, managePath);
    assert.equal(submission.status, 0, submission.stderr);
    assert.deepEqual(JSON.parse(submission.stdout).data.input,
      { project_id: 1, exp_id: 'exp_1', target_status: 'pending' });
    const detail = runCli(['experiment', 'experiment', 'get', '-p', '1', '--exp-id', 'exp_1'],
      { ok: true, data: { item } }, 200, detailPath);
    assert.equal(detail.status, 0, detail.stderr);
    assert.deepEqual(JSON.parse(detail.stdout).data, { item });
  }
});

test('submission receipts preserve server results without synthesizing approval or starting experiments', () => {
  for (const [args, capability, result] of [
    [['approval', 'submit', '--exp-id', 'exp_1'], 'experiment.approval.submit', 'exp_1'],
    [['experiment', 'manage', '--exp-id', 'exp_1', '--target-status', 'pending'],
      'experiment.experiment.manage', true],
    [['external-experiment', 'save-submit', '--exp-name', 'External experiment', '--bucket-id', '#user_id',
      '--start-time', '2030-01-01T00:00:00+08:00',
      '--groups', JSON.stringify([{ expGroupName: 'control', isControl: 1, allocation: 50 },
        { expGroupName: 'variant', isControl: 0, allocation: 50 }]),
      '--metrics', JSON.stringify([{ metricId: 'm1', metricRole: 'primary' }])],
      'experiment.experiment.save-submit', 'ext_1'],
  ]) {
    const envelope = { ok: true, data: { result }, meta: { invocation_id: 'submission-receipt' } };
    const submitted = runCli(['experiment', ...args, '-p', '1'], envelope, 200,
      `/api/cli/engage/v1/capabilities/${capability}/execute`);
    assert.equal(submitted.status, 0, submitted.stderr);
    assert.deepEqual(JSON.parse(submitted.stdout), envelope);
  }
});

test('roster reads preserve empty and ineligible membership without treating either as an approval decision', () => {
  for (const items of [[], [{ approver: 'open_1', eligible: false }]]) {
    const envelope = { ok: true, data: { items, total: items.length } };
    const result = runCli(['experiment', 'approver', 'list', '-p', '1'], envelope, 200,
      '/api/cli/engage/v1/capabilities/experiment.approver.list/execute');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), envelope);
  }
});

test('a preserved pending review blocks resubmission without automatic withdrawal or bypass', () => {
  const envelope = { ok: false, error: { type: 'validation', code: 'EXPERIMENT_APPROVAL_PENDING',
    message: 'Experiment approval request failed: pending.',
    hint: 'Read experiment.approval.get for the latest state and approval_id; withdraw and resubmit changed proposals.',
    details: { field: 'exp_id', reason: 'atlas.approval.pending' } } };
  const blocked = runCli(['experiment', 'approval', 'submit', '-p', '1', '--exp-id', 'exp_1'],
    envelope, 400, '/api/cli/engage/v1/capabilities/experiment.approval.submit/execute');
  assert.equal(blocked.status, 1);
  assert.equal(blocked.stdout, '');
  assert.deepEqual(JSON.parse(blocked.stderr), envelope);
});

test('missing approval capabilities surface without retrying through the legacy write path', () => {
  for (const action of ['submit', 'get']) {
    const path = `/api/cli/engage/v1/capabilities/experiment.approval.${action}/execute`;
    const envelope = { ok: false, error: { type: 'api', code: 'CAPABILITY_NOT_FOUND',
      message: 'Capability is not registered on this server.',
      hint: 'Inspect server capabilities before selecting an experiment workflow.' },
      meta: { invocation_id: 'older-backend-test' } };
    const result = runCli(['experiment', 'approval', action, '-p', '1', '--exp-id', 'exp_1'],
      envelope, 404, path);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.deepEqual(JSON.parse(result.stderr), envelope);
  }
});

test('stale rounds, changed baselines, and permission errors remain actionable without retry', () => {
  for (const [status, type, code] of [
    [200, 'validation', 'EXPERIMENT_APPROVAL_STALE'],
    [400, 'validation', 'EXPERIMENT_APPROVAL_BASELINE_CHANGED'],
    [403, 'permission', 'ATLAS_PERMISSION_DENIED'],
    [403, 'permission', 'EXPERIMENT_APPROVAL_SELF_REVIEW_FORBIDDEN'],
  ]) {
    const envelope = { ok: false, error: { type, code,
      message: 'Experiment approval request failed.',
      hint: 'Read experiment.approval.get before another action.',
      ...(status === 403 ? {} : { details: { field: 'approval_id' } }) },
      meta: { invocation_id: 'approval-test' } };
    const result = runCli(['experiment', 'approval', 'approve', '-p', '1', '--exp-id', 'exp_1',
      '--approval-id', '42'], envelope, status);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.deepEqual(JSON.parse(result.stderr), envelope);
  }
});

test('approval input uses the same trimming as Hermes', () => {
  const request = runCli(['experiment', 'approval', 'reject', '-p', '1', '--exp-id', ' exp_1 ',
    '--approval-id', '42', '--reason', ' Reduce traffic ', '--validate']);
  assert.equal(request.status, 0, request.stderr);
  assert.deepEqual(JSON.parse(request.stdout).data.input,
    { project_id: 1, exp_id: 'exp_1', approval_id: 42, reason: 'Reduce traffic' });
  const add = runCli(['experiment', 'approver', 'add', '-p', '1', '--approvers', '[" open_1 "]', '--dry-run']);
  assert.equal(add.status, 0, add.stderr);
  assert.deepEqual(JSON.parse(add.stdout).data.input, { project_id: 1, approvers: ['open_1'] });
});
