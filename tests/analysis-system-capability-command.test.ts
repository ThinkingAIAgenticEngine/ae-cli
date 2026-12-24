/**
 * System-management capability command contract tests.
 *
 * Run: npx tsx tests/analysis-system-capability-command.test.ts
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPublicKey, publicEncrypt } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Command, RuntimeContext } from '../src/framework/types.ts';
import { formatOutput, unwrapOutputData } from '../src/framework/output.ts';
import {
  clearCapabilityGatewayRoutesForTest,
  registerCapabilityGatewayRoute,
} from '../src/core/capability-routing.ts';
import { clearCliToken, setCliTokenManual } from '../src/core/cli-token.ts';
import systemCommands from '../src/commands/te-analysis/system/index.ts';
import { projectInfoCreate } from '../src/commands/te-analysis/project/info/create.ts';
import { projectInfoDelete } from '../src/commands/te-analysis/project/info/delete.ts';

const expectedSystemIds = [
  'system.admin.list',
  'system.admin.remove',
  'system.admin.upsert',
  'system.admin_function.list',
  'system.admin_function.update',
  'system.cli_access.batch_update',
  'system.cli_access.get_default',
  'system.cli_access.set_default',
  'system.cli_query_quota.batch_set',
  'system.cli_query_quota.get',
  'system.cli_token.batch_generate',
  'system.cli_token.get',
  'system.external_access.list',
  'system.external_token.batch_expire',
  'system.external_token.batch_set_expiry',
  'system.external_token.expire',
  'system.external_token.set_expiry',
  'system.function.list',
  'system.ip_whitelist.get',
  'system.ip_whitelist.update',
  'system.member.list',
  'system.member.add',
  'system.member.delete',
  'system.member_password.reset',
  'system.member.update',
  'system.member_candidate.list',
  'system.member_mfa.unbind',
  'system.member_project.batch_update',
  'system.member_status.update',
  'system.mfa.get',
  'system.mfa.update',
  'system.node_monitor.list',
  'system.oauth2.update',
  'system.openapi_scope.get',
  'system.openapi_scope.update',
  'system.openapi_token.batch_generate',
  'system.openapi_token.get',
  'system.ops_alert_contact.delete',
  'system.ops_alert_contact.list',
  'system.ops_alert_contact.test',
  'system.ops_alert_contact.upsert',
  'system.preference.get',
  'system.preference.update',
  'system.project_usage.list',
  'system.query_alert_rule.list',
  'system.query_alert_rule.update',
  'system.query_monitor.overview',
  'system.query_task.cancel',
  'system.query_task.cancel_batch',
  'system.query_task.export',
  'system.query_task.get',
  'system.query_task.list',
  'system.query_task.options',
  'system.query_task.realtime_list',
  'system.receiver_address.delete',
  'system.receiver_address.overview',
  'system.receiver_address.project_list',
  'system.receiver_address.promote',
  'system.receiver_address.upsert',
  'system.receiver_detection.get',
  'system.receiver_detection.run',
  'system.receiver_detection.update',
  'system.role.delete',
  'system.role.get',
  'system.role.list',
  'system.role.upsert',
  'system.role_function.list',
  'system.role_user.list',
  'system.seat.list',
  'system.seat.update',
  'system.smtp.delete',
  'system.smtp.get',
  'system.smtp.test',
  'system.smtp.upsert',
  'system.third_party_login.disable',
  'system.third_party_login.list',
  'system.third_party_login.upsert',
  'system.usage.overview',
  'system.usage_trend.export',
  'system.usage_trend.query',
].sort();

let pass = 0;
let fail = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    pass += 1;
    process.stdout.write(`  ✓ ${name}\n`);
  } catch (error) {
    fail += 1;
    process.stdout.write(`  ✗ ${name}\n`);
    process.stdout.write(`    ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    str(name: string): string {
      const value = values[name];
      return value === undefined || value === null ? '' : String(value);
    },
    num(name: string): number {
      return Number(values[name]);
    },
    optionalNum(name: string): number | undefined {
      const value = values[name];
      return value === undefined || value === null || value === '' ? undefined : Number(value);
    },
    bool(name: string): boolean {
      const value = values[name];
      if (typeof value === 'string') return ['true', '1', 'yes', 'y', 'on'].includes(value.toLowerCase());
      return Boolean(value);
    },
    json(name: string): unknown {
      const value = values[name];
      return typeof value === 'string' ? JSON.parse(value) : value;
    },
    api: async () => ({}),
    communityReport: async () => ({}),
    querySql: async () => ({}),
    queryReportData: async () => ({}),
    token: async () => 'token',
    host: () => 'https://ta.example.com',
    mcpUrl: () => undefined,
    service: () => 'analysis',
    out: async () => undefined,
  };
}

function byId(capabilityId: string): Command {
  const command = [...systemCommands, projectInfoCreate, projectInfoDelete]
    .find((item) => item.capabilityId === capabilityId);
  assert.ok(command, `missing command ${capabilityId}`);
  return command;
}

async function dryInput(
  command: Command,
  values: Record<string, unknown>,
  allowedInputFields?: readonly string[],
  stage: 'validate' | 'dry-run' = 'dry-run',
): Promise<Record<string, unknown>> {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-system-contract-test-token', host);
  let body: any;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (request: any, init?: RequestInit) => {
    const url = typeof request === 'string' ? request : request.url;
    assert.match(url, /\/api\/cli\/analysis\/v1\/capabilities\//);
    assert.ok(url.endsWith(`/${stage}`));
    body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (allowedInputFields) {
      const unsupported = Object.keys(body.input).filter((field) => !allowedInputFields.includes(field));
      if (unsupported.length > 0) {
        return new Response(JSON.stringify({ ok: false, error: {
          code: 'UNSUPPORTED_INPUT_FIELDS',
          message: `Fields are not accepted by the capability schema: ${unsupported.join(', ')}`,
        } }), { status: 400 });
      }
    }
    return new Response(JSON.stringify({ ok: true, data: { dry_run: true } }), { status: 200 });
  }) as typeof fetch;
  try {
    if (stage === 'validate') await command.validateInput!(ctx(values));
    else await command.dryRun!(ctx(values));
    return body.input;
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
}

function protectedSecretFile(value: string): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), 'ae-cli-system-secret-'));
  const file = join(dir, 'secret');
  writeFileSync(file, `${value}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return { dir, file };
}

process.stdout.write('\nanalysis system capability command tests\n');

await test('registers exactly the admitted system commands and project commands', () => {
  assert.equal(systemCommands.length, expectedSystemIds.length);
  assert.equal(new Set(systemCommands.map((item) => item.capabilityId)).size, expectedSystemIds.length);
  assert.deepEqual(systemCommands.map((item) => item.capabilityId).sort(), expectedSystemIds);
  assert.equal(projectInfoCreate.capabilityId, 'project.info.create');
  assert.equal(projectInfoDelete.capabilityId, 'project.info.delete');
});

await test('all system commands map their three-part capability ID directly to the CLI path', () => {
  for (const command of systemCommands) {
    const [, resource, action] = command.capabilityId!.split('.');
    assert.equal(command.service, 'system');
    assert.equal(command.resource, resource.replaceAll('_', '-'));
    assert.equal(command.command, action.replaceAll('_', '-'));
    assert.equal(command.flags.some((flag) => flag.name === 'company-id' && flag.required),
      command.capabilityId !== 'system.openapi_token.get');
    assert.equal(command.flags.some((flag) => flag.name === 'payload'), false);
  }
});

await test('high-risk system commands rely on the global confirmation gate', () => {
  const expected = new Set([
    'system.member_status.update',
    'system.member_project.batch_update',
    'system.member_password.reset',
    'system.member.delete',
    'system.admin.remove',
    'system.admin.upsert',
    'system.admin_function.update',
    'system.role.upsert',
    'system.role.delete',
    'system.mfa.update',
    'system.member_mfa.unbind',
    'system.query_task.cancel',
    'system.query_task.cancel_batch',
    'system.query_alert_rule.update',
    'system.ops_alert_contact.delete',
    'system.smtp.delete',
    'system.receiver_address.delete',
    'system.third_party_login.disable',
    'system.third_party_login.upsert',
    'system.oauth2.update',
    'system.openapi_token.batch_generate',
    'system.cli_token.batch_generate',
    'system.external_token.expire',
    'system.external_token.set_expiry',
    'system.external_token.batch_expire',
    'system.external_token.batch_set_expiry',
    'system.cli_access.set_default',
    'system.cli_access.batch_update',
    'system.cli_query_quota.batch_set',
    'system.ip_whitelist.update',
    'system.openapi_scope.update',
    'system.seat.update',
  ]);
  assert.deepEqual(
    new Set(systemCommands.filter((item) => item.risk === 'high-risk-write').map((item) => item.capabilityId)),
    expected,
  );
  for (const command of systemCommands.filter((item) => item.risk === 'high-risk-write')) {
    assert.equal(command.flags.some((flag) => flag.name === 'yes'), false);
  }
});

await test('task cancel-batch validates selected IDs and sends explicit confirmation', async () => {
  const command = byId('system.query_task.cancel_batch');
  assert.deepEqual(await dryInput(command, { 'company-id': 7, 'task-ids': ['a', 'b'] },
    ['company_id', 'task_ids', 'yes']), { company_id: 7, task_ids: ['a', 'b'], yes: true });
  for (const ids of [[], [' '], [1], ['a'.repeat(129)], Array(101).fill('a')]) {
    assert.throws(() => command.validate?.(ctx({ 'company-id': 7, 'task-ids': JSON.stringify(ids) })),
      /1 to 100 non-blank task IDs/);
  }
});

await test('OAuth2 changes retain high-risk confirmation without adding an unsupported wire field', async () => {
  const command = byId('system.oauth2.update');
  assert.equal(command.risk, 'high-risk-write');
  for (const enabled of [true, false]) {
    assert.deepEqual(await dryInput(command, { 'company-id': 7, 'enable-oauth2': enabled },
      ['company_id', 'enable_oauth2']), { company_id: 7, enable_oauth2: enabled });
  }
});

await test('global yes dispatches security changes against their strict server input contracts', () => {
  const secret = protectedSecretFile('synthetic-login-secret');
  const folder = mkdtempSync(join(tmpdir(), 'ae-cli-system-wire-'));
  const host = 'https://system-wire-contract.example.invalid';
  const cases = [
    { capabilityId: 'system.oauth2.update', args: ['system', 'oauth2', 'update', '--company-id', '7', '--enable-oauth2', 'true'],
      expected: { company_id: 7, enable_oauth2: true } },
    { capabilityId: 'system.oauth2.update', args: ['system', 'oauth2', 'update', '--company-id', '7', '--enable-oauth2', 'false'],
      expected: { company_id: 7, enable_oauth2: false } },
    { capabilityId: 'system.third_party_login.upsert', args: ['system', 'third-party-login', 'upsert', '--company-id', '7',
      '--login-type', 'feishu', '--app-id', 'synthetic-app', '--app-secret-file', secret.file],
      expected: { company_id: 7, login_type: 'feishu', app_id: 'synthetic-app', app_secret: 'synthetic-login-secret' } },
    { capabilityId: 'system.smtp.delete', args: ['system', 'smtp', 'delete', '--company-id', '7'],
      expected: { company_id: 7, yes: true } },
    { capabilityId: 'system.cli_access.set_default', args: ['system', 'cli-access', 'set-default', '--company-id', '7',
      '--enabled', 'false'], expected: { company_id: 7, enabled: false, yes: true } },
    { capabilityId: 'system.ip_whitelist.update', args: ['system', 'ip-whitelist', 'update', '--company-id', '7',
      '--enabled', 'true', '--revision', '0', '--entries', '["192.0.2.7","2001:db8::/64"]'],
      expected: { company_id: 7, enabled: true, revision: 0, entries: ['192.0.2.7', '2001:db8::/64'], yes: true } },
    { capabilityId: 'system.cli_query_quota.batch_set', args: ['system', 'cli-query-quota', 'batch-set', '--company-id', '7',
      '--open-ids', '["ou_a"]', '--unlimited'], expected: { company_id: 7, open_ids: ['ou_a'], daily_limit: null, yes: true } },
    { capabilityId: 'system.openapi_token.batch_generate', args: ['system', 'openapi-token', 'batch-generate', '--company-id', '7',
      '--open-ids', '["ou_a","ou_b","ou_a"]', '--expires-at', '2027-02-01T09:30:00+08:00'],
      expected: { company_id: 7, open_ids: ['ou_a', 'ou_b'], expires_at: '2027-02-01T09:30:00+08:00', yes: true },
      response: { items: [{ open_id: 'ou_a', status: 'generated', token: 'synthetic-openapi-secret' },
        { open_id: 'ou_b', status: 'skipped' }], generated_count: 1, skipped_count: 1, failed_count: 0 },
      expectedData: { items: [{ open_id: 'ou_a', status: 'generated' }, { open_id: 'ou_b', status: 'skipped' }],
        generated_count: 1, skipped_count: 1, failed_count: 0 } },
  ];
  try {
    for (const scenario of cases) {
      const code = `
        const { Command } = await import('commander');
        const { registerCommands } = await import('./src/framework/register.ts');
        const { default: commands } = await import('./src/commands/te-analysis/system/index.ts');
        const { registerCapabilityGatewayRoute } = await import('./src/core/capability-routing.ts');
        const { logger } = await import('./src/core/logger.ts');
        logger.command = () => {}; logger.info = () => {}; logger.error = () => {}; logger.warn = () => {};
        const command = commands.find(item => item.capabilityId === ${JSON.stringify(scenario.capabilityId)});
        const expected = ${JSON.stringify(scenario.expected)};
        const confirmed = process.env.AE_TEST_EXTERNAL_ACCESS_CONFIRM !== 'false';
        registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
        let executions = 0;
        globalThis.fetch = async (url, init = {}) => {
          if (!confirmed) throw new Error('Unexpected request without CLI confirmation');
          if (!String(url).endsWith('/execute')) throw new Error('Unexpected request in strict contract test');
          executions += 1;
          const input = JSON.parse(String(init.body)).input;
          const invalid = Object.keys(input).some(key => !Object.hasOwn(expected, key))
            || Object.keys(expected).some(key => JSON.stringify(input[key]) !== JSON.stringify(expected[key]));
          if (invalid) return new Response(JSON.stringify({ ok: false, error: {
            code: 'UNSUPPORTED_INPUT_FIELDS', message: 'Request does not match the strict capability contract',
          } }), { status: 400 });
          return new Response(JSON.stringify({ ok: true, data: ${JSON.stringify(scenario.response ?? { accepted: true })} }), { status: 200 });
        };
        const program = new Command(); program.option('--yes').option('--host <host>').option('--format <format>');
        registerCommands(program, [command]);
        await program.parseAsync(['node', 'test', '--host', ${JSON.stringify(host)}, ...(confirmed ? ['--yes'] : []), ...${JSON.stringify(scenario.args)}]);
        if (executions !== 1) throw new Error('Expected exactly one authorized execute request');
      `;
      const env = { ...Object.fromEntries(Object.entries(process.env)
        .filter(([key]) => key !== 'TE_AGENT_CLI_CONFIG_DIR' && !key.startsWith('AE_CLI_TOKEN'))),
      TE_AGENT_CLI_CONFIG_DIR: folder, TA_CLI_CONTEXT_FILE: join(folder, 'absent-context.json'),
      AE_CLI_TOKEN: 'cli_synthetic_system_wire_token', AE_CLI_TOKEN_HOST: host, AE_CLI_NO_COMPAT_CHECK: '1',
      AE_TEST_EXTERNAL_ACCESS_CONFIRM: 'true' };
      const child = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code],
        { env, encoding: 'utf8', input: '', timeout: 10_000 });
      assert.equal(child.status, 0, `${scenario.capabilityId}: ${child.stderr}`);
      assert.deepEqual(JSON.parse(child.stdout).data, scenario.expectedData ?? { accepted: true });
      if (['system.cli_access.set_default', 'system.ip_whitelist.update'].includes(scenario.capabilityId)) {
        const denied = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code],
          { env: { ...env, AE_TEST_EXTERNAL_ACCESS_CONFIRM: 'false' }, encoding: 'utf8', input: '', timeout: 10_000 });
        assert.equal(denied.status, 1, denied.stderr);
        assert.equal(JSON.parse(denied.stderr).error.code, 'CONFIRMATION_REQUIRED');
        assert.equal(denied.stdout, '');
      }
    }
  } finally {
    rmSync(secret.dir, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  }
});

await test('usage trend query forwards typed snake_case input', async () => {
  assert.deepEqual(await dryInput(byId('system.usage_trend.query'), {
    'company-id': 7,
    metric: 'total_event_volume',
    'start-time': '2026-07-01',
    'end-time': '2026-07-24',
    'time-granularity': 'day',
    scope: 'project',
    'project-ids': '[11,12]',
    'data-type': 'event',
  }), {
    company_id: 7,
    start_time: '2026-07-01',
    end_time: '2026-07-24',
    metric: 'total_event_volume',
    time_granularity: 'day',
    scope: 'project',
    project_ids: [11, 12],
    data_type: 'event',
  });
});

await test('usage trend export forwards the cancellable run lifecycle input', async () => {
  const command = byId('system.usage_trend.export');
  assert.equal(command.risk, 'read');
  assert.ok(command.flags.some((flag) => flag.name === 'request-id'));
  assert.ok(command.flags.some((flag) => flag.name === 'timeout-seconds' && flag.max === 21600));
  assert.equal(command.flags.some((flag) => flag.name === 'artifact-format'), false);
  assert.deepEqual(await dryInput(command, {
    'company-id': 7,
    metric: 'cu',
    'start-time': '2026-07-01',
    'end-time': '2026-07-24',
    'time-granularity': 'day',
    'request-id': 'cli_0123456789abcdef0123456789abcdef',
    'timeout-seconds': 3600,
  }), {
    company_id: 7,
    start_time: '2026-07-01',
    end_time: '2026-07-24',
    metric: 'cu',
    time_granularity: 'day',
    request_id: 'cli_0123456789abcdef0123456789abcdef',
    timeout_seconds: 3600,
  });
  const reference = readFileSync(
    new URL('../skills/ae-analysis/references/system_usage_trend_export.md', import.meta.url),
    'utf8',
  );
  assert.match(reference, /analysis run wait --run-id/);
  assert.match(reference, /analysis run wait --run-id <run_id> --output <file>/);
  assert.match(reference, /jsonl\.gz/);
  assert.match(reference, /analysis query cancel --run-id/);
});

await test('member project batch update forwards arrays and confirmation', async () => {
  assert.deepEqual(await dryInput(byId('system.member_project.batch_update'), {
    'company-id': 7,
    'target-open-id': 'ou_target',
    'project-updates': '[{"project_id":11,"role_names":["viewer"]}]',
    'project-removals': '[{"project_id":12,"handover_type":"FORCE"}]',
  }), {
    company_id: 7,
    target_open_id: 'ou_target',
    project_updates: [{ project_id: 11, role_names: ['viewer'] }],
    project_removals: [{ project_id: 12, handover_type: 'FORCE' }],
    yes: true,
  });
});

await test('member add forwards a non-empty validated member batch', async () => {
  assert.deepEqual(await dryInput(byId('system.member.add'), {
    'company-id': 7,
    members: '[{"login_name":"first@example.com","user_name":"First"},{"login_name":"second@example.com","user_name":"Second"}]',
  }), {
    company_id: 7,
    members: [
      { login_name: 'first@example.com', user_name: 'First' },
      { login_name: 'second@example.com', user_name: 'Second' },
    ],
  });
});

await test('member add rejects empty or incomplete member batches locally', () => {
  assert.throws(
    () => byId('system.member.add').preflight!(ctx({
      'company-id': 7,
      members: '[]',
    })),
    /non-empty --members/,
  );
  assert.throws(
    () => byId('system.member.add').preflight!(ctx({
      'company-id': 7,
      members: '[{"login_name":"first@example.com"}]',
    })),
    /missing user_name/,
  );
});

await test('external access capabilities send typed inputs and confirm writes only during execute', async () => {
  const expiresAt = '2027-02-01T09:30:00+08:00';
  const token = 'synthetic-external-secret';
  const absent = { status: 'not_generated' };
  const active = { status: 'active', expires_at: '2027-02-01T01:30:00Z' };
  const member = {
    open_id: 'ou_a', login_name: 'a', user_name: 'A', cli_enabled: false, cli_source: 'default',
    cli_token: active, openapi_token: absent, mcp_token: absent,
  };
  const list = { items: [member], total: 1, page: 2, page_size: 20 };
  const issuance = {
    items: [{ open_id: 'ou_a', status: 'generated', expires_at: active.expires_at },
      { open_id: 'ou_b', status: 'failed', code: 'NOT_FOUND' }],
    generated_count: 1, skipped_count: 0, failed_count: 1,
  };
  const cases: Array<{
    id: string;
    flags: Record<string, unknown>;
    input: Record<string, unknown>;
    response?: unknown;
    expectedData?: unknown;
  }> = [
    {
      id: 'external_access.list',
      flags: { query: 'a', page: 2, 'page-size': 20, 'cli-status': 'active', 'openapi-status': 'not_generated',
        'mcp-status': 'expired' },
      input: { query: 'a', page: 2, page_size: 20, cli_status: 'active', openapi_status: 'not_generated',
        mcp_status: 'expired' },
      response: {
        ...list, token, items: [{ ...member, token, cli_token: { ...active, token }, mcp_token: { ...absent, expires_at: { token } } }],
      },
      expectedData: list,
    },
    {
      id: 'cli_token.batch_generate',
      flags: { 'open-ids': ['ou_a', ' ou_b ', 'ou_a'], 'expires-at': expiresAt },
      input: { open_ids: ['ou_a', 'ou_b'], expires_at: expiresAt },
      response: { ...issuance, token, items: [{ ...issuance.items[0], token }, { ...issuance.items[1], details: { token } }] },
      expectedData: issuance,
    },
    { id: 'external_token.expire', flags: { 'open-id': ' ou_a ', type: 'mcp' }, input: { open_id: 'ou_a', type: 'mcp' } },
    { id: 'external_token.set_expiry', flags: { 'open-id': 'ou_a', type: 'openapi', 'expires-at': expiresAt },
      input: { open_id: 'ou_a', type: 'openapi', expires_at: expiresAt } },
    { id: 'external_token.batch_expire', flags: { 'open-ids': ['ou_a'], types: ['cli', 'openapi'] },
      input: { open_ids: ['ou_a'], types: ['cli', 'openapi'] } },
    { id: 'external_token.batch_set_expiry', flags: { 'open-ids': ['ou_a'], types: ['cli', 'mcp'], 'expires-at': expiresAt },
      input: { open_ids: ['ou_a'], types: ['cli', 'mcp'], expires_at: expiresAt } },
    { id: 'cli_access.get_default', flags: {}, input: {} },
    { id: 'cli_access.set_default', flags: { enabled: false }, input: { enabled: false } },
    { id: 'cli_access.batch_update', flags: { 'open-ids': ['ou_a'], enabled: false },
      input: { open_ids: ['ou_a'], enabled: false } },
    { id: 'cli_query_quota.get', flags: { 'open-id': 'ou_a' }, input: { open_id: 'ou_a' } },
    { id: 'cli_query_quota.batch_set', flags: { 'open-ids': ['ou_a', 'ou_b'], unlimited: true },
      input: { open_ids: ['ou_a', 'ou_b'], daily_limit: null } },
    { id: 'cli_query_quota.batch_set', flags: { 'open-ids': ['ou_a', ' ou_a '], 'daily-limit': 0 },
      input: { open_ids: ['ou_a'], daily_limit: 0 } },
    { id: 'cli_query_quota.batch_set', flags: { 'open-ids': ['ou_a', 'ou_b'], 'daily-limit': 10 },
      input: { open_ids: ['ou_a', 'ou_b'], daily_limit: 10 } },
    { id: 'ip_whitelist.get', flags: {}, input: {},
      response: { enabled: false, entries: [], revision: 0, current_ip: '192.0.2.7' },
      expectedData: { enabled: false, entries: [], revision: 0, current_ip: '192.0.2.7' } },
    { id: 'ip_whitelist.update', flags: { enabled: true, revision: 0, entries: [' 192.0.2.7 ', '2001:db8::/64'] },
      input: { enabled: true, revision: 0, entries: ['192.0.2.7', '2001:db8::/64'] } },
    { id: 'ip_whitelist.update', flags: { enabled: false, revision: 3 },
      input: { enabled: false, revision: 3 } },
    { id: 'openapi_scope.get', flags: {}, input: {} },
    { id: 'openapi_scope.update', flags: { paths: [] }, input: { paths: [] } },
  ];
  const host = 'https://ta.example.com';
  const originalFetch = globalThis.fetch;
  setCliTokenManual('cli_synthetic_external_access_auth', host);
  try {
    for (const scenario of cases) {
      const id = 'system.' + scenario.id;
      const command = byId(id);
      const values = ctx({ 'company-id': 7, ...scenario.flags });
      const requests: string[] = [];
      globalThis.fetch = async (request, init) => {
        const { pathname } = new URL(String(request));
        if (pathname.endsWith('/token/renew')) return new Response('{"return_code":0}');
        const stage = pathname.split('/').at(-1)!;
        assert.equal(pathname, '/api/cli/analysis/v1/capabilities/' + id + '/' + stage);
        requests.push(stage);
        assert.deepEqual(JSON.parse(String(init?.body)).input, {
          company_id: 7,
          ...scenario.input,
          ...(stage === 'execute' && command.risk === 'high-risk-write' ? { yes: true } : {}),
        });
        const data = stage === 'execute' ? scenario.response ?? { accepted: true } : {};
        return new Response(JSON.stringify({ ok: true, data, meta: { invocation_id: 'external-access-test' } }));
      };
      await command.validateInput!(values);
      await command.dryRun!(values);
      const result = await command.execute(values);
      assert.deepEqual(requests, ['validate', 'dry-run', 'execute']);
      const output = JSON.parse(await formatOutput(result, 'json'));
      assert.deepEqual(output.data, scenario.expectedData ?? { accepted: true });
      assert.doesNotMatch(await formatOutput(result, 'json', '.. | strings'), /synthetic-external-secret/);
      assert.equal(output.meta.invocation_id, 'external-access-test');
    }
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

await test('IP allowlist commands preserve role and network denials without retries or fallback', async () => {
  const host = 'https://ta.example.com';
  const originalFetch = globalThis.fetch;
  setCliTokenManual('cli_synthetic_policy_test', host);
  try {
    for (const action of ['get', 'update']) {
      const command = byId('system.ip_whitelist.' + action);
      for (const code of ['PROJECT_PERMISSION_DENIED', 'EXTERNAL_ACCESS_IP_DENIED']) {
        const requests: string[] = [];
        globalThis.fetch = async request => {
          const { pathname } = new URL(String(request));
          if (pathname.endsWith('/token/renew') && requests.length === 0) {
            return new Response('{"return_code":0}');
          }
          requests.push(pathname);
          return new Response(JSON.stringify({ ok: false, error: { code, message: 'Access denied' } }), { status: 403 });
        };
        const values = ctx({ 'company-id': 7, enabled: false, revision: 2 });
        await assert.rejects(async () => command.execute(values), { name: 'PermissionError', code });
        assert.deepEqual(requests, ['/api/cli/analysis/v1/capabilities/system.ip_whitelist.' + action + '/execute']);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

await test('IP allowlist updates require a revision and replace entries only when enabled', async () => {
  const command = byId('system.ip_whitelist.update');
  const valid = { 'company-id': 7, enabled: true, revision: 1, entries: ['192.0.2.1'] };
  for (const revision of [undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(dryInput(command, { ...valid, revision }), /--revision/);
  }
  for (const entries of [undefined, [], [null], ['  '], Array(1001).fill('192.0.2.1')]) {
    await assert.rejects(dryInput(command, { ...valid, entries }), /--entries/);
  }
  await assert.rejects(dryInput(command, { ...valid, enabled: false }), /--entries/);
});

await test('external access preflight validates filters, types, quotas, and scope locally', async () => {
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ['external_access.list', { 'openapi-status': 'enabled' }, /--openapi-status must be one of/],
    ['external_access.list', { page: 1.5 }, /--page must be an integer/],
    ['external_access.list', { 'page-size': 201 }, /--page-size must be an integer/],
    ['external_token.expire', { 'open-id': ' ', type: 'cli' }, /nonblank member open ID/],
    ['external_token.set_expiry', { 'open-id': 'ou_a', type: 'mcp', 'expires-at': '2027-02-01T00:00:00Z' },
      /--type must be one of cli, openapi/],
    ['external_token.batch_expire', { 'open-ids': ['ou_a'], types: ['cli', 'cli'] }, /distinct token types/],
    ['external_token.batch_expire', { 'open-ids': ['ou_a'], types: [] }, /nonempty JSON array/],
    ['external_token.batch_expire', { 'open-ids': ['ou_a'], types: '"cli"' }, /nonempty JSON array/],
    ['external_token.batch_set_expiry', { 'open-ids': ['ou_a'], types: ['mcp'], 'expires-at': '2027-02-01' },
      /explicit timezone/],
    ['cli_query_quota.batch_set', { 'open-ids': ['ou_a'], 'daily-limit': 1, unlimited: true }, /exactly one/],
    ['cli_query_quota.batch_set', { 'open-ids': ['ou_a'] }, /exactly one/],
    ['cli_query_quota.batch_set', { 'open-ids': ['ou_a'], unlimited: false }, /exactly one/],
    ['cli_query_quota.batch_set', { 'open-ids': ['ou_a', 'ou_b'], 'daily-limit': 0 }, /single member/],
    ['cli_query_quota.batch_set', { 'open-ids': ['ou_a'], 'daily-limit': 1.5 }, /--daily-limit must be an integer/],
    ['openapi_scope.update', { paths: ['/path', '/path'] }, /distinct nonblank OpenAPI paths/],
    ['openapi_scope.update', { paths: [' '] }, /distinct nonblank OpenAPI paths/],
  ];
  for (const [id, values, error] of cases) {
    const command = byId('system.' + id);
    const localContext = ctx({ 'company-id': 7, ...values });
    assert.throws(() => command.preflight!(localContext), error);
    await assert.rejects(command.validateInput!(localContext), error);
  }
});

await test('OpenAPI token batch previews normalized members without sending confirmation', async () => {
  const command = byId('system.openapi_token.batch_generate');
  const input = {
    'company-id': 7,
    'open-ids': '["ou_a"," ou_b ","ou_a"]',
    'expires-at': '2027-02-01T09:30:00+08:00',
  };
  for (const stage of ['dry-run', 'validate'] as const) {
    assert.deepEqual(await dryInput(command, input, ['company_id', 'open_ids', 'expires_at'], stage), {
      company_id: 7,
      open_ids: ['ou_a', 'ou_b'],
      expires_at: '2027-02-01T09:30:00+08:00',
    });
  }
  for (const badIds of [[], [' '], [null], Array.from({ length: 201 }, (_, index) => `ou_${index}`)]) {
    assert.throws(() => command.preflight!(ctx({ ...input, 'open-ids': badIds })), /1 to 200 nonblank/);
  }
  for (const badExpiry of ['2027-02-01', '2027-02-01T09:30:00', '2027-02-31T09:30:00Z']) {
    assert.throws(() => command.preflight!(ctx({ ...input, 'expires-at': badExpiry })), /explicit timezone/);
  }
  assert.throws(() => command.preflight!(ctx({ ...input, 'company-id': 7.5 })), /positive company ID/);
});

await test('OpenAPI token get keeps preflights and normal output free of credentials', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ae-cli-openapi-token-'));
  const output = join(directory, 'token');
  const command = byId('system.openapi_token.get');
  const host = 'https://ta.example.com';
  const requests: Array<{ stage: string; input: Record<string, unknown> }> = [];
  const token = 'synthetic-openapi-token%2F';
  const expiresAt = '2027-02-01T01:30:00Z';
  const metadata = { status: 'active', expires_at: expiresAt };
  let responseData: Record<string, unknown> = { ...metadata, token, unexpected: { token } };
  const originalFetch = globalThis.fetch;
  setCliTokenManual('cli_synthetic_openapi_test_auth', host);
  globalThis.fetch = async (request, init) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith('/token/renew')) return new Response('{"return_code":0}');
    assert.match(url.pathname, /\/api\/cli\/analysis\/v1\/capabilities\/system\.openapi_token\.get\//);
    const stage = url.pathname.split('/').at(-1)!;
    const { input } = JSON.parse(String(init?.body));
    requests.push({ stage, input });
    const data = stage === 'execute' ? responseData : { input };
    return new Response(JSON.stringify({ ok: true, data, meta: { invocation_id: 'openapi-test' } }));
  };
  try {
    await command.validateInput!(ctx({ output }));
    await command.dryRun!(ctx({ output }));
    assert.equal(existsSync(output), false);
    assert.deepEqual(unwrapOutputData(await command.execute(ctx({}))), metadata);
    const result = await command.execute(ctx({ output }));
    assert.deepEqual(unwrapOutputData(result), { ...metadata, output_file: output });
    assert.equal(JSON.parse(await formatOutput(result, 'json')).meta.invocation_id, 'openapi-test');
    assert.equal(JSON.parse(await formatOutput(result, 'json', '.token')).data, null);
    assert.doesNotMatch(await formatOutput(result, 'json', '.. | strings'), /synthetic-openapi-token/);
    assert.equal(readFileSync(output, 'utf8'), `${token}\n`);
    if (process.platform !== 'win32') assert.equal(statSync(output).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(directory), ['token']);
    await assert.rejects(command.execute(ctx({ output })), /already exists/);
    assert.equal(readFileSync(output, 'utf8'), `${token}\n`);
    assert.deepEqual(requests, [
      { stage: 'validate', input: {} },
      { stage: 'dry-run', input: {} },
      { stage: 'execute', input: {} },
      { stage: 'execute', input: { reveal: true } },
    ]);
    const unavailableOutput = join(directory, 'unavailable-token');
    for (const status of ['not_generated', 'expired', 'disabled']) {
      responseData = { status, expires_at: { token }, token };
      assert.deepEqual(unwrapOutputData(await command.execute(ctx({ output: unavailableOutput }))), { status });
      assert.equal(existsSync(unavailableOutput), false);
    }
    responseData = metadata;
    await assert.rejects(command.execute(ctx({ output: unavailableOutput })), /Invalid OpenAPI token response/);
    assert.equal(existsSync(unavailableOutput), false);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('member CLI token get restricts reveal to an active matching private output', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ae-cli-member-'));
  const output = join(directory, 'credential.json');
  const command = byId('system.cli_token.get');
  const host = 'https://ta.example.com';
  const token = 'cli_synthetic_member';
  const flags = { 'company-id': 17, 'open-id': 'member' };
  const active = { company_id: 17, open_id: 'member', status: 'active', expires_at: '2027-02-01T01:30:00Z' };
  let data: Record<string, unknown> = active;
  let previousDelivery: string | undefined;
  const requests: Record<string, unknown>[] = [];
  const original = globalThis.fetch;
  setCliTokenManual('cli_synthetic_operator', host);
  globalThis.fetch = async (request, init) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith('/token/renew')) return new Response('{"return_code":0}');
    assert.match(url.pathname, /\/analysis\/v1\/capabilities\/system\.cli_token\.get\//);
    const { input } = JSON.parse(String(init?.body));
    requests.push(input);
    if (input.delivery_public_key && data === active) {
      const key = createPublicKey({ key: Buffer.from(input.delivery_public_key, 'base64'), format: 'der', type: 'spki' });
      previousDelivery = publicEncrypt({ key, oaepHash: 'sha256' }, Buffer.from(token)).toString('base64');
      return new Response(JSON.stringify({ ok: true, data: { ...active, encrypted_credential: previousDelivery } }));
    }
    return new Response(JSON.stringify({ ok: true, data: url.pathname.endsWith('/execute') ? data : { input } }));
  };
  try {
    await assert.rejects(command.execute(ctx({ 'company-id': 17 })), /exactly one/);
    await assert.rejects(command.execute(ctx({ ...flags, 'login-name': 'alice' })), /exactly one/);
    await command.validateInput!(ctx({ ...flags, output }));
    await command.dryRun!(ctx({ ...flags, output }));
    assert.equal(existsSync(output), false);
    assert.deepEqual(unwrapOutputData(await command.execute(ctx(flags))), active);
    assert.deepEqual(requests, Array(3).fill({ company_id: 17, open_id: 'member' }));
    const result = await command.execute(ctx({ 'company-id': 17, 'login-name': 'alice', output }));
    const { delivery_public_key, ...lookup } = requests.at(-1)!;
    assert.equal(typeof delivery_public_key, 'string');
    assert.deepEqual(lookup, { company_id: 17, login_name: 'alice', reveal: true });
    assert.deepEqual(unwrapOutputData(result), { ...active, output_file: output });
    assert.equal((await formatOutput(result, 'json')).includes(token), false);
    assert.equal(statSync(output).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), { url: host, token });
    await assert.rejects(command.execute(ctx({ ...flags, output })), /already exists/);
    const other = ctx({ ...flags, output: join(directory, 'missing') });
    data = { ...active, token };
    await assert.rejects(command.execute(other), /Invalid member/);
    assert.notEqual(requests.at(-1)?.delivery_public_key, delivery_public_key);
    data = { ...active, encrypted_credential: previousDelivery };
    await assert.rejects(command.execute(other), /Invalid member/);
    data = { ...active, open_id: 'unexpected', token };
    await assert.rejects(command.execute(other), /Invalid member/);
    for (const status of ['expired', 'not_generated']) {
      const expected = { company_id: 17, open_id: 'member', status, suggested_expires_at: '2027-03-01T10:00:00Z' };
      data = { ...expected, token };
      assert.deepEqual(unwrapOutputData(await command.execute(other)), expected);
    }
    assert.deepEqual(readdirSync(directory), ['credential.json']);
  } finally {
    globalThis.fetch = original;
    clearCliToken(host);
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('OpenAPI token output preserves a concurrent destination and leaves no partial file', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ae-cli-openapi-token-race-'));
  const output = join(directory, 'token');
  const command = byId('system.openapi_token.get');
  const host = 'https://ta.example.com';
  const originalFetch = globalThis.fetch;
  setCliTokenManual('cli_synthetic_openapi_test_auth', host);
  globalThis.fetch = async (request, init) => {
    if (new URL(String(request)).pathname.endsWith('/token/renew')) return new Response('{"return_code":0}');
    assert.deepEqual(JSON.parse(String(init?.body)).input, { reveal: true });
    writeFileSync(output, 'concurrent destination', { flag: 'wx', mode: 0o600 });
    return new Response(JSON.stringify({
      ok: true, data: { status: 'active', token: 'synthetic-openapi-token%2F' },
    }));
  };
  try {
    await assert.rejects(command.execute(ctx({ output })), /already exists/);
    assert.equal(readFileSync(output, 'utf8'), 'concurrent destination');
    assert.deepEqual(readdirSync(directory), ['token']);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('identity protection commands forward typed targets and confirmation', async () => {
  assert.deepEqual(await dryInput(byId('system.member.delete'), {
    'company-id': 7,
    'target-user-id': 101,
  }), {
    company_id: 7,
    target_user_id: 101,
    yes: true,
  });
  assert.deepEqual(await dryInput(byId('system.admin.remove'), {
    'company-id': 7,
    'target-open-id': 'ou_admin',
  }), {
    company_id: 7,
    target_open_id: 'ou_admin',
    yes: true,
  });
  assert.deepEqual(await dryInput(byId('system.seat.update'), {
    'company-id': 7,
    'seat-type': 'empty',
    'open-ids': '["ou_a","ou_b"]',
  }), {
    company_id: 7,
    seat_type: 'empty',
    open_ids: ['ou_a', 'ou_b'],
    yes: true,
  });
});

await test('member password reset encrypts a protected local secret and never accepts plaintext on argv', async () => {
  const password = protectedSecretFile('Cli-reset-password-2026');
  try {
    const command = byId('system.member_password.reset');
    assert.equal(command.risk, 'high-risk-write');
    assert.equal(command.flags.some((flag) => flag.name === 'password'), false);
    assert.ok(command.flags.some((flag) => flag.name === 'password-stdin' && flag.sensitive));
    assert.ok(command.flags.some((flag) => flag.name === 'password-file'));

    const input = await dryInput(command, {
      'company-id': 7,
      'target-user-id': 101,
      'password-file': password.file,
    });

    assert.deepEqual(
      {
        company_id: input.company_id,
        target_user_id: input.target_user_id,
        yes: input.yes,
      },
      {
        company_id: 7,
        target_user_id: 101,
        yes: true,
      },
    );
    assert.equal(typeof input.encrypted_password, 'string');
    assert.equal(Buffer.from(String(input.encrypted_password), 'base64').length, 128);
    assert.notEqual(input.encrypted_password, 'Cli-reset-password-2026');
  } finally {
    rmSync(password.dir, { recursive: true, force: true });
  }
});

await test('query alert update validates typed rule arrays and forwards confirmation', async () => {
  assert.deepEqual(await dryInput(byId('system.query_alert_rule.update'), {
    'company-id': 7,
    upserts: '[{"metric_content":1,"wheel_minutes":5,"wheel_interval":2,"threshold":80}]',
    'delete-ids': '[9]',
  }), {
    company_id: 7,
    upserts: [{ metric_content: 1, wheel_minutes: 5, wheel_interval: 2, threshold: 80 }],
    delete_ids: [9],
    yes: true,
  });
});

await test('query-task list/export document completion-time bounds without changing the wire format', async () => {
  for (const id of ['system.query_task.list', 'system.query_task.export']) {
    const command = byId(id);
    assert.match(command.flags.find((flag) => flag.name === 'start-time')!.desc!, /completion-time/);
    assert.match(command.flags.find((flag) => flag.name === 'end-time')!.desc!, /entire second/);
    const input = await dryInput(command, {
      'company-id': 7,
      'start-time': '2026-10-10 11:29:00',
      'end-time': '2026-10-10 11:59:22',
      'project-ids': '[11]',
      'status-codes': '[4]',
      'content-codes': '[1]',
      'task-type-codes': '[2]',
    });
    assert.equal(input.start_time, '2026-10-10 11:29:00');
    assert.equal(input.end_time, '2026-10-10 11:59:22');
    const reference = readFileSync(new URL(
      `../skills/ae-analysis/references/system_query_task_${command.command}.md`, import.meta.url,
    ), 'utf8');
    assert.match(reference, /completion.time/);
    assert.match(reference, /initiation time/);
  }
});

await test('query-task export forwards standard run/artifact filters', async () => {
  const command = byId('system.query_task.export');
  assert.equal(command.risk, 'read');
  assert.equal(command.flags.some((flag) => flag.name === 'artifact-format'), false);
  assert.deepEqual(await dryInput(command, {
    'company-id': 7,
    'start-time': '2026-07-24 00:00:00',
    'end-time': '2026-07-24 23:59:59',
    'status-codes': '[1,3]',
    'project-ids': '[11]',
    'content-codes': '[1]',
    'task-type-codes': '[2]',
    'download-columns': '["query_id","query_status"]',
    'request-id': 'cli_0123456789abcdef0123456789abcdef',
    'timeout-seconds': 3600,
  }), {
    company_id: 7,
    start_time: '2026-07-24 00:00:00',
    end_time: '2026-07-24 23:59:59',
    project_ids: [11],
    status_codes: [1, 3],
    content_codes: [1],
    task_type_codes: [2],
    download_columns: ['query_id', 'query_status'],
    request_id: 'cli_0123456789abcdef0123456789abcdef',
    timeout_seconds: 3600,
  });
  const reference = readFileSync(
    new URL('../skills/ae-analysis/references/system_query_task_export.md', import.meta.url),
    'utf8',
  );
  assert.match(reference, /analysis run wait --run-id/);
  assert.match(reference, /analysis run wait --run-id <run_id> --output <file>/);
  assert.match(reference, /analysis query cancel --run-id/);
});

await test('query-task options is the discoverable source for list and export filters', async () => {
  const command = byId('system.query_task.options');
  assert.equal(command.risk, 'read');
  assert.deepEqual(await dryInput(command, { 'company-id': 7 }), { company_id: 7 });
  const reference = readFileSync(
    new URL('../skills/ae-analysis/references/system_query_task_options.md', import.meta.url),
    'utf8',
  );
  assert.match(reference, /status.*code/i);
  assert.match(reference, /content.*code/i);
  assert.match(reference, /task.*type.*code/i);
  assert.match(reference, /cluster/i);
});

await test('realtime query-task snapshot uses typed bounded filters without changing historical list', async () => {
  const command = byId('system.query_task.realtime_list');
  assert.equal(command.risk, 'read');
  assert.deepEqual(await dryInput(command, {
    'company-id': 7,
    'project-ids': '[11]',
    'cluster-names': '["cluster-a"]',
    'duration-minutes': 10,
    'status-codes': '[3]',
    limit: 20,
  }), {
    company_id: 7,
    duration_minutes: 10,
    project_ids: [11],
    cluster_names: ['cluster-a'],
    status_codes: [3],
    limit: 20,
  });
  assert.throws(() => command.validate!(ctx({
    'company-id': 7,
    'project-ids': '[11]',
    'cluster-names': '[]',
  })), /--cluster-names/);
  assert.equal(byId('system.query_task.list').command, 'list');
});

await test('role and admin function replacement reject empty function arrays locally', async () => {
  for (const capabilityId of ['system.role.upsert', 'system.admin_function.update']) {
    const command = byId(capabilityId);
    const values = capabilityId === 'system.role.upsert'
      ? { 'company-id': 7, 'role-desc': 'Analyst', 'function-names': '[]' }
      : { 'company-id': 7, 'target-open-id': 'TG-user', 'function-names': '[]' };
    await assert.rejects(
      () => dryInput(command, values),
      /--function-names must contain at least one function/,
    );
  }
});

await test('contact test reads its target from a protected source as an ordinary write', async () => {
  const target = protectedSecretFile('https://open.feishu.cn/open-apis/bot/v2/hook/example');
  try {
    const command = byId('system.ops_alert_contact.test');
    assert.equal(command.risk, 'write');
    assert.equal(command.flags.some((flag) => flag.name === 'target'), false);
    assert.deepEqual(await dryInput(command, {
      'company-id': 7,
      channel: 'feishu',
      'target-file': target.file,
    }), {
      company_id: 7,
      channel: 'feishu',
      target: 'https://open.feishu.cn/open-apis/bot/v2/hook/example',
    });
  } finally {
    rmSync(target.dir, { recursive: true, force: true });
  }
});

await test('SMTP password is read from a protected file and never accepted directly', async () => {
  const { dir, file } = protectedSecretFile('smtp-secret');
  try {
    const command = byId('system.smtp.upsert');
    assert.equal(command.flags.some((flag) => flag.name === 'password'), false);
    assert.ok(command.flags.some((flag) => flag.name === 'password-file'));
    assert.deepEqual(await dryInput(command, {
      'company-id': 7,
      'server-host': 'smtp.example.com',
      'server-port': 465,
      'sender-address': 'ops@example.com',
      'sender-name': 'Ops',
      'password-file': file,
    }), {
      company_id: 7,
      server_host: 'smtp.example.com',
      server_port: 465,
      sender_address: 'ops@example.com',
      sender_name: 'Ops',
      password: 'smtp-secret',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('secret files with group or other access are rejected locally', () => {
  const { dir, file } = protectedSecretFile('unsafe-secret');
  try {
    chmodSync(file, 0o644);
    assert.throws(
      () => byId('system.smtp.upsert').preflight!(ctx({
        'company-id': 7,
        'server-host': 'smtp.example.com',
        'server-port': 465,
        'sender-address': 'ops@example.com',
        'sender-name': 'Ops',
        'password-file': file,
      })),
      /must not be readable or writable by group\/others/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('third-party login secrets are read only from protected sources', async () => {
  const app = protectedSecretFile('app-secret-value');
  const scan = protectedSecretFile('scan-secret-value');
  try {
    const command = byId('system.third_party_login.upsert');
    assert.equal(command.risk, 'high-risk-write');
    assert.equal(command.flags.some((flag) => flag.name === 'app-secret'), false);
    assert.equal(command.flags.some((flag) => flag.name === 'dd-scan-app-secret'), false);
    assert.deepEqual(await dryInput(command, {
      'company-id': 7,
      'login-type': 'dingtalk',
      'app-id': 'app-id',
      'corp-id': 'corp-id',
      'agent-id': 'agent-id',
      'dd-scan-app-id': 'scan-app-id',
      'app-secret-file': app.file,
      'dd-scan-app-secret-file': scan.file,
    }, ['company_id', 'login_type', 'app_id', 'corp_id', 'agent_id', 'dd_scan_app_id',
      'app_secret', 'dd_scan_app_secret']), {
      company_id: 7,
      login_type: 'dingtalk',
      app_id: 'app-id',
      corp_id: 'corp-id',
      agent_id: 'agent-id',
      dd_scan_app_id: 'scan-app-id',
      app_secret: 'app-secret-value',
      dd_scan_app_secret: 'scan-secret-value',
    });
  } finally {
    rmSync(app.dir, { recursive: true, force: true });
    rmSync(scan.dir, { recursive: true, force: true });
  }
});

await test('project create and delete preserve their distinct safety contracts', async () => {
  assert.deepEqual(await dryInput(projectInfoCreate, {
    'company-id': 7,
    'project-name': 'New project',
  }), {
    company_id: 7,
    project_name: 'New project',
    load_history: false,
  });
  assert.deepEqual(await dryInput(projectInfoDelete, {
    'project-id': 11,
  }), {
    project_id: 11,
    yes: true,
  });
});

await test('conditional validators reject unsafe or ambiguous input', () => {
  assert.throws(
    () => byId('system.usage_trend.query').validate!(ctx({
      'company-id': 7,
      metric: 'apollo_token',
      'start-time': '2026-07-01',
      'end-time': '2026-07-24',
      'time-granularity': 'day',
    })),
    /apollo_token is not implemented/,
  );
  assert.throws(
    () => byId('system.query_monitor.overview').validate!(ctx({
      'company-id': 7,
      'cluster-names': '["cluster-a"]',
    })),
    /project-ids or --space-codes/,
  );
  assert.doesNotThrow(
    () => byId('system.query_monitor.overview').validate!(ctx({
      'company-id': 7,
      'project-ids': '[11]',
      'cluster-names': '["cluster-a"]',
    })),
  );
  for (const capabilityId of ['system.query_task.list', 'system.query_task.export']) {
    assert.throws(
      () => byId(capabilityId).validate!(ctx({
        'company-id': 7,
        'start-time': '2026-07-24 00:00:00',
        'end-time': '2026-07-24 23:59:59',
        'project-ids': '[11]',
        'status-codes': '[]',
        'content-codes': '[1]',
        'task-type-codes': '[2]',
      })),
      /--status-codes must be a non-empty JSON array/,
    );
  }
  assert.throws(
    () => byId('system.third_party_login.upsert').validate!(ctx({
      'company-id': 7,
      'login-type': 'wecom',
      'app-id': 'app-id',
      'app-secret-file': '/tmp/not-read-during-validation',
    })),
    /corp-id is required/,
  );
});

if (fail > 0) process.exitCode = 1;
