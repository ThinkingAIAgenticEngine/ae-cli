import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, truncateSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import workspaceCommands from '../src/commands/workspace/index.ts';
import { runCommand } from '../src/framework/runner.ts';
import { logger } from '../src/core/logger.ts';
import type { Command, GlobalOptions, RuntimeContext } from '../src/framework/types.ts';

const fixtureRoot = mkdtempSync(join(tmpdir(), 'ae-cli-workspace-errors-'));
const host = 'http://workspace-errors.invalid';
const options: GlobalOptions = { host, format: 'json', validate: false, dryRun: true, yes: true };
const previousRuntime = process.env.SANDBOX_RUNTIME_ROOT;
const previousSpace = process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID;
const previousConversation = process.env.TE_AGENT_CONVERSATION_ID;
const basePath = process.env.TE_CLAUDE_BASE_PATH;
const apiPrefix = process.env.AE_API_PREFIX;
const originalFetch = globalThis.fetch;
const missingFile = join(fixtureRoot, 'missing');
const existingFile = join(fixtureRoot, 'existing');
const largeFile = join(fixtureRoot, 'large');

before(() => {
  mkdirSync(join(fixtureRoot, '.ae-config'));
  writeFileSync(join(fixtureRoot, '.ae-config', 'cli-token.json'), JSON.stringify({ url: host, token: 'cli_test_fixture' }));
  writeFileSync(existingFile, 'fixture');
  writeFileSync(largeFile, '');
  truncateSync(largeFile, 50 * 1024 * 1024 + 1);
  process.env.SANDBOX_RUNTIME_ROOT = fixtureRoot;
  delete process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID;
  delete process.env.TE_AGENT_CONVERSATION_ID;
  delete process.env.TE_CLAUDE_BASE_PATH;
  delete process.env.AE_API_PREFIX;
  mock.method(logger, 'command', () => {});
  mock.method(logger, 'error', () => {});
  mock.method(logger, 'info', () => {});
});

after(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries({
    SANDBOX_RUNTIME_ROOT: previousRuntime, TE_AGENT_CURRENT_AGENT_SPACE_ID: previousSpace,
    TE_AGENT_CONVERSATION_ID: previousConversation, TE_CLAUDE_BASE_PATH: basePath, AE_API_PREFIX: apiPrefix,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  mock.restoreAll();
  rmSync(fixtureRoot, { recursive: true, force: true });
});

function command(name: string): Command {
  const result = workspaceCommands.find((item) => [item.resource, item.command].filter(Boolean).join(' ') === name);
  assert.ok(result);
  return result;
}

async function runError(name: string, values: Record<string, unknown>, dryRun = true) {
  const stderr: string[] = [];
  const stdout: string[] = [];
  const exit = new Error('test-only process exit');
  const exitMock = mock.method(process, 'exit', (code?: number) => { assert.equal(code, 1); throw exit; });
  const errMock = mock.method(process.stderr, 'write', (chunk: unknown) => { stderr.push(String(chunk)); return true; });
  const outMock = mock.method(process.stdout, 'write', (chunk: unknown) => { stdout.push(String(chunk)); return true; });
  try {
    await assert.rejects(runCommand(command(name), values, { ...options, dryRun }), (error) => error === exit);
  } finally {
    exitMock.mock.restore();
    errMock.mock.restore();
    outMock.mock.restore();
  }
  assert.equal(stdout.join(''), '', 'failed commands must not emit success data');
  return JSON.parse(stderr.join(''));
}

test('local Workspace validation is classified before requests or mutations', async (t) => {
  let requests = 0;
  globalThis.fetch = async () => { requests++; throw new Error('unexpected network request'); };
  const capability = { workspaceId: 'space-1', version: 0, capabilityType: 'skill', selectedIds: [] };
  const cases: Array<[string, Record<string, unknown>]> = [
    ['list', { type: 'legacy' }],
    ['list', { status: 'INVALID' }],
    ['create', { name: 'Example', type: 'shared' }],
    ['create', { name: 'Example', type: 'shared', ownerId: 'owner' }],
    ['create', { name: 'Example', type: 'shared', ownerId: '  ', idempotencyKey: '80902e73-308e-431d-bb6f-7c3b33ec6280' }],
    ['create', { name: ' x ', type: 'shared', ownerId: 'owner', idempotencyKey: '80902e73-308e-431d-bb6f-7c3b33ec6280' }],
    ['create', { name: 'Example', type: 'personal', ownerId: 'owner' }],
    ['create', { name: 'Example', type: 'unknown' }],
    ['create', { name: 'Example', type: '' }],
    ['get', {}],
    ['capability set', { ...capability, version: -1 }],
    ['capability set', { ...capability, version: 0.5 }],
    ['capability set', { ...capability, capabilityType: 'invalid' }],
    ['capability set', { ...capability, selectedIds: {} }],
    ['capability set', { ...capability, selectedIds: Array(101).fill('id') }],
    ['capability set', { ...capability, selectedIds: [''] }],
    ['capability set', { ...capability, selectedIds: [1] }],
    ['member add', { workspaceId: 'space-1', userId: 'user-1', role: 'OWNER' }],
    ['member update', { workspaceId: 'space-1', userId: 'user-1', role: 'OWNER' }],
    ['asset upload', { workspaceId: 'space-1', file: missingFile }],
    ['asset upload', { workspaceId: 'space-1', file: largeFile }],
    ['asset download', { workspaceId: 'space-1', path: 'file.txt', output: existingFile }],
  ];
  for (const [index, [name, values]] of cases.entries()) {
    await t.test(`${index + 1}: ${name}`, async () => {
      const envelope = await runError(name, values);
      assert.equal(envelope.ok, false);
      assert.equal(envelope.error.type, 'validation');
      assert.match(envelope.error.message, /[a-z]/i);
      assert.doesNotMatch(envelope.error.message, /[\u4e00-\u9fff]/);
    });
  }
  assert.equal(requests, 0);
});

test('shared provisioning validates UUIDs and explicit resource IDs before dispatch', () => {
  for (const args of [
    ['create', '--name', 'Growth', '--type', 'shared', '--owner-id', 'owner', '--idempotency-key', 'bad'],
    ['create', '--name', 'Growth', '--type', 'shared', '--owner-id', 'owner', '--idempotency-key', '80902e73-308e-431d-7b6f-7c3b33ec6280'],
    ['create', '--name', 'Growth', '--type', 'shared', '--owner-id', 'owner', '--idempotency-key', '80902e73-308e-931d-bb6f-7c3b33ec6280'],
    ['provision', 'show'], ['provision', 'show', '--task-id', '../tasks'],
    ['provision', 'retry'], ['provision', 'retry', '--task-id', '../tasks'],
    ['ready'], ['ready', '--workspace-id', '../spaces'],
  ]) {
    const result = spawnSync(process.execPath, [
      '--import', 'tsx', 'src/index.ts', '--host', host, '--dry-run', 'workspace', ...args,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 1, args.join(' '));
    assert.equal(JSON.parse(result.stderr).error.type, 'validation');
    assert.equal(result.stdout, '');
  }
});

test('shared provisioning uses one authenticated request per explicit operation and returns server readiness', async () => {
  const request = { name: 'Growth', type: 'shared', ownerId: 'owner', idempotencyKey: '80902e73-308e-431d-bb6f-7c3b33ec6280' };
  const space = { id: 'space-1', status: 'ACTIVE' };
  const task = { id: 'task-1', status: 'SUCCEEDED' };
  const results = [
    { space, task, reused: false }, { space, task, reused: true },
    { space, task, ready: false, sandboxStatus: 'starting' },
    { space, task: null, ready: true, sandboxStatus: 'running' },
  ];
  const calls: unknown[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/cli/token/')) return Response.json({ return_code: 0 });
    assert.equal(new Headers(init?.headers).get('cli-token'), 'cli_test_fixture');
    assert.equal(init?.redirect, 'error');
    const data = results[calls.length];
    calls.push([init?.method, url.pathname, init?.body && JSON.parse(String(init.body))]);
    return Response.json({ ok: true, data }, { status: init?.method === 'POST' ? 202 : 200 });
  };
  const context = (values: Record<string, string>) => ({
    str: (key: string) => values[key] ?? '', host: () => host,
  }) as RuntimeContext;
  assert.deepEqual(await command('create').execute(context(request)), results[0]);
  assert.deepEqual(await command('create').execute(context(request)), results[1]);
  assert.deepEqual(await command('provision show').execute(context({ taskId: task.id })), results[2]);
  assert.deepEqual(await command('ready').execute(context({ workspaceId: space.id })), results[3]);
  const base = '/agent/api/cli/workspace/v1';
  assert.deepEqual(calls, [
    ['POST', base + '/agent-spaces', { ...request, operationSource: 'ae_cli' }],
    ['POST', base + '/agent-spaces', { ...request, operationSource: 'ae_cli' }],
    ['GET', base + '/provision/tasks/task-1', undefined],
    ['GET', base + '/agent-spaces/space-1/ready', undefined],
  ]);
});

test('provisioning errors preserve access and version failures without retrying or falling back to personal creation', async () => {
  const request = { name: 'Growth', type: 'shared', ownerId: 'owner', idempotencyKey: '80902e73-308e-431d-bb6f-7c3b33ec6280' };
  const cases = [
    ['create', request, 400, 'validation', 'WORKSPACE_CLI_INVALID_INPUT'],
    ['create', request, 403, 'permission', 'WORKSPACE_PROVISION_ADMIN_REQUIRED'],
    ['create', request, 409, 'validation', 'SHARED_SANDBOX_BUDGET_EXCEEDED'],
    ['provision show', { taskId: 'unknown' }, 404, 'not_found', 'SHARED_AGENT_SPACE_NOT_FOUND'],
    ['ready', { workspaceId: 'other' }, 403, 'permission', 'ACCESS_DENIED'],
  ] as const;
  let calls = 0;
  for (const [name, values, status, type, code] of cases) {
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ ok: false, error: { type, code, message: 'Denied' } }, { status });
    };
    const { error } = await runError(name, values, false);
    assert.equal(error.type, type);
    assert.equal(error.code, code);
  }
  assert.equal(calls, cases.length);
  globalThis.fetch = async () => Response.json({ ok: true, data: { item: { id: 'unexpected' } } });
  for (const [name, values] of cases) {
    assert.equal((await runError(name, values, false)).error.code, 'WORKSPACE_INVALID_RESPONSE');
  }
});

test('provisioning rejects a mismatched task on show or retry and requires readiness for reads', async () => {
  for (const [name, data] of [
    ['provision show', { space: { id: 'shared' }, task: { id: 'other' }, ready: true }],
    ['provision show', { space: { id: 'shared' }, task: { id: 'task-1' } }],
    ['provision retry', { space: { id: 'shared' }, task: { id: 'other' } }],
  ] as const) {
    globalThis.fetch = async () => Response.json({ ok: true, data });
    const { error } = await runError(name, { taskId: 'task-1' }, false);
    assert.equal(error.code, 'WORKSPACE_INVALID_RESPONSE');
  }
});

test('shared provisioning reports localized service errors in English and keeps the error contract', async () => {
  const request = { name: 'Growth', type: 'shared', ownerId: 'owner', idempotencyKey: '80902e73-308e-431d-bb6f-7c3b33ec6280' };
  const cases = [
    ['create', request, 403, 'permission', 'WORKSPACE_PROVISION_ADMIN_REQUIRED', /administrator/i],
    ['create', request, 409, 'validation', 'SHARED_SANDBOX_BUDGET_EXCEEDED', /sandbox (quota|capacity)/i],
    ['create', request, 409, 'validation', 'SHARED_AGENT_SPACE_OPERATION_CONFLICT', /idempotency/i],
    ['provision show', { taskId: 'task-1' }, 404, 'not_found', 'SHARED_AGENT_SPACE_NOT_FOUND', /not found/i],
    ['ready', { workspaceId: 'space-1' }, 401, 'auth', 'SESSION_INVALID', /sandbox credential is invalid or expired/i],
    ['ready', { workspaceId: 'space-1' }, 200, 'permission', 'ACCESS_DENIED', /access/i],
  ] as const;
  for (const [name, values, status, type, code, expected] of cases) {
    globalThis.fetch = async () => Response.json({
      ok: false, error: { type, code, message: '\u8bf7\u6c42\u5931\u8d25', hint: '\u8bf7\u91cd\u8bd5' },
    }, { status });
    const { error } = await runError(name, values, false);
    assert.equal(error.type, type);
    assert.equal(error.code, code);
    assert.match(error.message, expected);
    assert.doesNotMatch(JSON.stringify(error), /\p{Script=Han}/u);
  }
});

test('Workspace transport preserves typed errors through the runner', async (t) => {
  const cases = [
    { status: 400, type: 'validation', expected: 'validation' },
    { status: 404, type: 'not_found', expected: 'not_found' },
    { status: 409, type: 'validation', expected: 'validation' },
    { status: 413, type: 'validation', expected: 'validation' },
    { status: 403, type: 'validation', expected: 'permission' },
    { status: 500, type: 'api', expected: 'api' },
    { status: 200, type: 'not_found', expected: 'not_found' },
    { status: 200, type: 'validation', expected: 'validation' },
    { status: 200, type: 'permission', expected: 'permission' },
    { status: 200, type: 'auth', expected: 'auth' },
    { status: 400, type: 'unknown', expected: 'validation' },
    { status: 404, type: undefined, expected: 'not_found' },
    { status: 422, type: undefined, expected: 'validation' },
    { status: 409, type: undefined, expected: 'api' },
    { status: 500, type: 'unknown', expected: 'api' },
  ];
  for (const { status, type, expected } of cases) {
    await t.test(`${status} ${type ?? 'untyped'} -> ${expected}`, async () => {
      const error = {
        type, code: 'WORKSPACE_TEST_ERROR', message: 'The requested Workspace operation failed.',
        hint: 'Check the target and parameters.',
        details: { fieldErrors: { path: ['A safe relative path is required.'] } },
      };
      globalThis.fetch = async (input) => {
        if (String(input).includes('/v1/ta/cli/token/')) return Response.json({ return_code: 0 });
        return Response.json({ ok: false, error }, { status });
      };
      const result = await runError('list', {}, false);
      assert.equal(result.error.type, expected);
      assert.equal(result.error.code, error.code);
      assert.equal(result.error.message, error.message);
      assert.equal(result.error.hint, error.hint);
      if (type && type !== 'unknown') assert.deepEqual(result.error.details, error.details);
    });
  }
});

test('malformed ok:false envelopes fail without echoing untrusted response data', async () => {
  for (const error of [
    { message: 'private response data' },
    { type: 'config', code: 'BAD_TYPE', message: 'private response data' },
    { type: 'validation', code: '', message: 'private response data' },
  ]) {
    globalThis.fetch = async (input) => String(input).includes('/v1/ta/cli/token/')
      ? Response.json({ return_code: 0 })
      : Response.json({ ok: false, error });
    const result = await runError('list', {}, false);
    assert.equal(result.error.type, 'api');
    assert.equal(result.error.code, 'WORKSPACE_INVALID_RESPONSE');
    assert.doesNotMatch(JSON.stringify(result), /private response data/);
  }
});

test('asset download uses the same structured error classification', async () => {
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/v1/ta/cli/token/')) return Response.json({ return_code: 0 });
    if (url.includes('/target?')) return Response.json({
      ok: true, data: { agentSpaceId: 'space-1', spaceType: 'personal', role: 'OWNER' },
    });
    return Response.json({
      ok: false, error: { type: 'validation', code: 'INVALID_PATH', message: 'The asset path is invalid.' },
    }, { status: 400 });
  };
  const result = await runError('asset download', { workspaceId: 'space-1', path: '../secret', output: missingFile }, false);
  assert.equal(result.error.type, 'validation');
  assert.equal(result.error.code, 'INVALID_PATH');
});

test('secret commands preserve stdin bytes, expose only metadata and redact echoed write errors', async () => {
  const key = 'A2UI_CALLBACK_TOKEN';
  const value = 'fixture-only\n';
  const metadata = { key, description: 'Callback', updatedBy: 'admin', updatedAt: '2026-11-24' };
  const stdin = mock.getter(process, 'stdin', () => Readable.from([Buffer.from(value)]) as typeof process.stdin);
  let deny = false;
  const methods: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/cli/token/')) return Response.json({ return_code: 0 });
    if (url.pathname.endsWith('/target')) return Response.json({ ok: true, data: { agentSpaceId: 'resolved' } });
    assert.ok(url.pathname.endsWith('/agent-spaces/resolved/secrets'));
    methods.push(init!.method!);
    let data: unknown;
    if (init?.method === 'PUT') {
      assert.deepEqual(JSON.parse(String(init.body)), { key, value, description: 'Callback' });
      if (deny) return Response.json({ ok: false, error: { type: 'permission', code: 'SECRET_FORBIDDEN', message: value } }, { status: 403 });
      data = { secret: { ...metadata, value } };
    } else if (init?.method === 'DELETE') {
      assert.equal(url.searchParams.get('key'), key);
      data = { key, deleted: true, value };
    } else {
      data = { items: [{ ...metadata, cipherText: value }] };
    }
    return Response.json({ ok: true, data });
  };
  const args = { workspaceId: 'resolved', key, description: 'Callback' };
  try {
    const context = (values: Record<string, string>) => ({
      host: () => host, str: (name: string) => values[name] ?? '',
      has: (name: string) => Object.hasOwn(values, name),
    }) as RuntimeContext;
    for (const [name, flags, expected] of [
      ['secret set', args, { secret: metadata }],
      ['secret list', { workspaceId: 'resolved' }, { items: [metadata] }],
      ['secret delete', { workspaceId: 'resolved', key }, { key, deleted: true }],
    ] as const) {
      assert.deepEqual(await command(name).execute(context(flags)), expected);
    }
    deny = true;
    await assert.rejects(command('secret set').execute(context(args)), {
      code: 'SECRET_FORBIDDEN', name: 'PermissionError',
      message: 'Workspace secret was not saved. Owner or admin access is required.', details: undefined,
    });
    assert.deepEqual(methods, ['PUT', 'GET', 'DELETE', 'PUT']);
  } finally {
    stdin.mock.restore();
  }
});

test('secret set preserves sanitized TeAgentApiError message and hint while scrubbing reflected secret values and clearing body', async () => {
  const key = 'A2UI_CALLBACK_TOKEN';
  const value = 'top-secret-fixture-value\n';
  const context = (values: Record<string, string>) => ({
    host: () => host,
    str: (name: string) => values[name] ?? '',
    has: (name: string) => Object.hasOwn(values, name),
  }) as RuntimeContext;

  let serverError = {
    type: 'validation',
    code: 'SECRET_QUOTA_EXCEEDED',
    message: 'Maximum of 20 secrets per workspace reached.',
    hint: 'Delete an unused secret key before creating a new one.',
  };

  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/cli/token/')) return Response.json({ return_code: 0 });
    if (url.pathname.endsWith('/target')) return Response.json({ ok: true, data: { agentSpaceId: 'resolved' } });
    return Response.json({ ok: false, error: serverError }, { status: 409 });
  };

  const stdin1 = mock.getter(process, 'stdin', () => Readable.from([Buffer.from(value)]) as typeof process.stdin);
  try {
    await assert.rejects(command('secret set').execute(context({ workspaceId: 'resolved', key })), (error: any) => {
      assert.equal(error.code, 'SECRET_QUOTA_EXCEEDED');
      assert.equal(error.message, 'Maximum of 20 secrets per workspace reached.');
      assert.equal(error.hint, 'Delete an unused secret key before creating a new one.');
      assert.equal(error.body, undefined);
      return true;
    });
  } finally {
    stdin1.mock.restore();
  }

  serverError = {
    type: 'validation',
    code: 'SECRET_ECHOED',
    message: `Rejected value ${value.trim()}`,
    hint: `Do not reuse ${value.trim()}`,
  };
  const stdin2 = mock.getter(process, 'stdin', () => Readable.from([Buffer.from(value)]) as typeof process.stdin);
  try {
    await assert.rejects(command('secret set').execute(context({ workspaceId: 'resolved', key })), (error: any) => {
      assert.equal(error.code, 'SECRET_ECHOED');
      assert.equal(error.message, 'Workspace secret was not saved.');
      assert.equal(error.hint, undefined);
      assert.equal(error.body, undefined);
      assert.doesNotMatch(JSON.stringify(error), /top-secret-fixture-value/);
      return true;
    });
  } finally {
    stdin2.mock.restore();
  }
});

test('secret set rejects empty, malformed and oversized input before sending a request', async () => {
  globalThis.fetch = async () => { assert.fail('invalid secret must not trigger a request'); };
  for (const [bytes, message] of [
    [Buffer.alloc(0), /empty/],
    [Buffer.from([0xff]), /UTF-8/],
    [Buffer.alloc(16385, 97), /16384-byte/],
    [Buffer.alloc(8200, 10), /JSON-encoded/],
  ] as const) {
    const stdin = mock.getter(process, 'stdin', () => Readable.from([bytes]) as typeof process.stdin);
    try {
      await assert.rejects(command('secret set').execute({} as RuntimeContext), message);
    } finally {
      stdin.mock.restore();
    }
  }
});

test('task calls keep signed tokens on the selected host and refresh once only on 401', async () => {
  for (const status of [401, 403, 409]) {
    let attempts = 0;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('/v1/ta/cli/token/')) return Response.json({ return_code: 0 });
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('cli-token'), 'cli_test_fixture');
      attempts++;
      return Response.json({ ok: false, error: {
        type: status === 409 ? 'validation' : 'auth', code: 'WORKSPACE_COPY_PLAN_CHANGED', message: '\u8bf7\u91cd\u65b0\u9884\u68c0',
      } }, { status });
    };
    const result = await runError('provision show', { taskId: 'task1' }, false);
    assert.equal(attempts, status === 401 ? 2 : 1);
    assert.equal(result.error.type, status === 401 ? 'auth' : status === 403 ? 'permission' : 'validation');
    assert.equal(result.error.code, 'WORKSPACE_COPY_PLAN_CHANGED');
    if (status === 401) {
      assert.match(result.error.message, /sandbox credential is invalid or expired/);
      assert.match(result.error.hint, /Reconnect the AE Agent sandbox/);
    } else {
      assert.match(result.error.message, /review it again/);
    }
  }
});
