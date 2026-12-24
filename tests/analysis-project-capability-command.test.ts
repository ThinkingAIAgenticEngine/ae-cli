/**
 * analysis project capability command unit tests
 *
 * Run: npx tsx tests/analysis-project-capability-command.test.ts
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RuntimeContext } from '../src/framework/types.ts';
import {
  clearCapabilityGatewayRoutesForTest,
  registerCapabilityGatewayRoute,
} from '../src/core/capability-routing.ts';
import { clearCliToken, setCliTokenManual } from '../src/core/cli-token.ts';
import { CliValidationError } from '../src/core/errors.ts';
import { projectInfoGet } from '../src/commands/te-analysis/project/info/get.ts';
import { projectPermissionBindingList } from '../src/commands/te-analysis/project/permission-binding/list.ts';
import { projectRoleDelete } from '../src/commands/te-analysis/project/role/delete.ts';
import { projectRoleGet } from '../src/commands/te-analysis/project/role/get.ts';
import { projectRoleUpsert } from '../src/commands/te-analysis/project/role/upsert.ts';
import { projectRoleUserList } from '../src/commands/te-analysis/project/role-user/list.ts';
import { projectTimezoneUpdate } from '../src/commands/te-analysis/project/timezone/update.ts';
import projectCommands from '../src/commands/te-analysis/project/index.ts';

let pass = 0;
let fail = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    pass += 1;
    process.stdout.write(`  ✓ ${name}\n`);
  } catch (err) {
    fail += 1;
    process.stdout.write(`  ✗ ${name}\n`);
    process.stdout.write(`    ${err instanceof Error ? err.message : String(err)}\n`);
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
    bool(name: string): boolean {
      return Boolean(values[name]);
    },
    json(name: string): unknown {
      const value = values[name];
      return typeof value === 'string' ? JSON.parse(value) : value;
    },
    api: async () => ({}),
    querySql: async () => ({}),
    queryReportData: async () => ({}),
    token: async () => 'token',
    host: () => 'https://ta.example.com',
    mcpUrl: () => undefined,
    service: () => 'analysis',
    out: () => undefined,
  };
}

async function dryInput(
  command: { dryRun?: (ctx: RuntimeContext) => unknown },
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-project-contract-test-token', host);
  let body: any;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_request: any, init?: RequestInit) => {
    body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(JSON.stringify({ ok: true, data: { dry_run: true } }), { status: 200 });
  }) as typeof fetch;
  try {
    await command.dryRun!(ctx(input));
    return body.input;
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
}

process.stdout.write('\nanalysis project capability command tests\n');

await test('all project commands map their three-part capability ID directly to the CLI path', () => {
  for (const command of projectCommands) {
    const [, resource, action] = command.capabilityId!.split('.');
    assert.equal(command.service, 'project');
    assert.equal(command.resource, resource.replaceAll('_', '-'));
    assert.equal(command.command, action.replaceAll('_', '-'));
  }
});

const markerCommand = (id: string) => projectCommands.find(command => command.capabilityId === 'project.' + id)!;
const marker = { 'project-id': 1, 'mark-time-id': 42 };
const fullEdit = { 'marked-at': '2026-12-12 10:00', content: 'launch', 'is-visible': 0, 'zone-offset': 99 };

await test('marker create and existing full edit preserve the old payload when tags are absent', async () => {
  const input = { project_id: 1, marked_at: fullEdit['marked-at'], content: 'launch', is_visible: 0, zone_offset: 99 };
  assert.deepEqual(await dryInput(markerCommand('mark_time.create'), { 'project-id': 1, ...fullEdit }), input);
  assert.deepEqual(await dryInput(markerCommand('mark_time.update'), { ...marker, ...fullEdit }), { ...input, mark_time_id: 42 });
  assert.deepEqual(await dryInput(markerCommand('mark_time.create'), { 'project-id': 1, ...fullEdit, tags: '["sale"]' }),
    { ...input, tags: ['sale'] });
});

await test('full marker edits forward fields and tags together without forcing replacement', async () => {
  const update = markerCommand('mark_time.update');
  const input = { project_id: 1, mark_time_id: 42, marked_at: fullEdit['marked-at'], content: 'launch', is_visible: 0, zone_offset: 99 };
  assert.deepEqual(await dryInput(update, { ...marker, ...fullEdit, tags: '["KR"]' }),
    { ...input, tags: ['KR'] });
  assert.deepEqual(await dryInput(update, { ...marker, ...fullEdit, tags: '[]', 'tag-mode': 'replace' }),
    { ...input, tags: [], tag_mode: 'replace' });
});

await test('marker tag edits omit time, content, offset and visibility even on clear', async () => {
  const update = markerCommand('mark_time.update');
  assert.deepEqual(await dryInput(update, { ...marker, tags: '["KR"]' }), { project_id: 1, mark_time_id: 42, tags: ['KR'] });
  assert.deepEqual(await dryInput(update, { ...marker, tags: '[]', 'tag-mode': 'replace' }),
    { project_id: 1, mark_time_id: 42, tags: [], tag_mode: 'replace' });
});

await test('tag filters, usage pagination and explicit attachment use the gateway schema', async () => {
  assert.deepEqual(await dryInput(markerCommand('mark_time.list'), {
    'project-id': 1, fields: '["id","tags"]', 'tag-names': '["sale","KR"]', query: 'launch',
  }), { project_id: 1, fields: ['id', 'tags'], tag_names: ['sale', 'KR'], query: 'launch' });
  assert.deepEqual(await dryInput(markerCommand('mark_time_tag.list'), { 'project-id': 1, limit: 1, offset: 2 }),
    { project_id: 1, limit: 1, offset: 2 });
  assert.deepEqual(await dryInput(markerCommand('mark_time_tag.create'), { ...marker, name: 'sale' }),
    { project_id: 1, mark_time_id: 42, name: 'sale' });
});

await test('invalid tags and incomplete edits fail before the gateway call', async () => {
  for (const edit of [
    {}, { tags: '[]' }, { tags: '["__UNGROUPED__"]' }, { tags: '[" "]' }, { tags: '["a",1]' }, { tags: '"scalar"' }, { tags: '["a"]', content: 'partial' },
    { tags: '["a"]', 'is-visible': 1 }, { tags: '["a"]', 'tag-mode': 'clear' }, { 'tag-mode': 'replace', ...fullEdit },
    { tags: JSON.stringify(['😀'.repeat(13)]) }, { tags: '["a","b","c","d","e","f"]' },
  ]) {
    await assert.rejects(dryInput(markerCommand('mark_time.update'), { ...marker, ...edit }), CliValidationError);
  }
  await assert.rejects(dryInput(markerCommand('mark_time.list'), { 'project-id': 1, 'tag-names': '[]' }), CliValidationError);
});

await test('an older gateway rejecting tags never triggers a second untagged write', async () => {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-project-contract-test-token', host);
  const originalFetch = globalThis.fetch;
  const requests: unknown[] = [];
  globalThis.fetch = (async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)).input);
    return Response.json({ ok: false, error: {
      type: 'validation', code: 'UNSUPPORTED_INPUT_FIELDS', message: 'Unsupported input fields: tags',
    } });
  }) as typeof fetch;
  try {
    await assert.rejects(markerCommand('mark_time.create').execute(ctx({
      'project-id': 1, ...fullEdit, tags: '["KR"]',
    })), { code: 'UNSUPPORTED_INPUT_FIELDS', message: /tags/ });
    assert.deepEqual(requests, [{
      project_id: 1, marked_at: fullEdit['marked-at'], content: 'launch', is_visible: 0, zone_offset: 99, tags: ['KR'],
    }]);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

await test('project role get forwards project_id', async () => {
  assert.deepEqual(await dryInput(projectRoleGet, {
    'project-id': 1,
    'role-name': 'custom_role',
  }), {
    project_id: 1,
    role_name: 'custom_role',
  });
});

await test('project info exposes the current policy and still accepts older responses', async () => {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-project-contract-test-token', host);
  const responses = [
    { project_id: 1, project_semantic_kb_auto_discovery_enabled: true },
    { project_id: 2, project_semantic_kb_auto_discovery_enabled: false },
    { project_id: 1, project_semantic_kb_auto_discovery_enabled: false },
    { project_id: 1 },
  ];
  const requestedProjects: number[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (request: string, init?: RequestInit) => {
    assert.equal(new URL(request).pathname, '/api/cli/analysis/v1/capabilities/project.info.get/execute');
    const body = JSON.parse(String(init?.body));
    requestedProjects.push(body.input.project_id);
    assert.deepEqual(body.input, { project_id: body.input.project_id });
    return new Response(JSON.stringify({ ok: true, data: responses[requestedProjects.length - 1] }));
  }) as typeof fetch;
  try {
    for (const response of responses) {
      const output = await projectInfoGet.execute(ctx({ 'project-id': response.project_id }));
      assert.deepEqual(JSON.parse(JSON.stringify(output)), response);
    }
    assert.deepEqual(requestedProjects, [1, 2, 1, 1]);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

await test('project role upsert preserves the structured role function payload', async () => {
  const payload = {
    role_desc: 'Data analyst',
    role_func_list: [{ function_name: 'viewReport', has_power: 1 }],
  };
  assert.deepEqual(await dryInput(projectRoleUpsert, {
    'project-id': 196,
    payload,
  }), {
    project_id: 196,
    payload,
  });
  assert.match(projectRoleUpsert.helpText ?? '', /role_func_list is a non-empty array of objects/);
});

await test('project role delete forwards project_id', async () => {
  assert.deepEqual(await dryInput(projectRoleDelete, {
    'project-id': 1,
    'role-name': 'custom_role',
    'new-role-name': 'viewer',
  }), {
    project_id: 1,
    role_name: 'custom_role',
    new_role_name: 'viewer',
    yes: true,
  });
});

await test('project role-user list forwards project_id', async () => {
  assert.deepEqual(await dryInput(projectRoleUserList, {
    'project-id': 1,
    'role-name': 'custom_role',
  }), {
    project_id: 1,
    role_name: 'custom_role',
  });
});

await test('project permission-binding list forwards project_id', async () => {
  assert.deepEqual(await dryInput(projectPermissionBindingList, {
    'project-id': 1,
    'company-id': 1,
    'project-ids': '[1]',
  }), {
    project_id: 1,
    company_id: 1,
    project_ids: [1],
  });
});

await test('project timezone update forwards the item-specific toggle payload', async () => {
  assert.deepEqual(await dryInput(projectTimezoneUpdate, {
    'project-id': 606,
    item: 'timezone_toggle',
    payload: '{"toggle":true}',
  }), {
    project_id: 606,
    item: 'timezone_toggle',
    payload: { toggle: true },
  });
});

await test('project timezone update preserves mixed numeric offsets and rejects invalid values', async () => {
  const update = (payload: string) => dryInput(projectTimezoneUpdate, {
    'project-id': 606,
    item: 'project_timezone_display',
    payload,
  });
  assert.deepEqual(await update('{"display_timezones":[{"timezone":8.0,"is_default":true},{"timezone":5.5},{"timezone":0},{"timezone":99}]}'), {
    project_id: 606,
    item: 'project_timezone_display',
    payload: { display_timezones: [{ timezone: 8, is_default: true }, { timezone: 5.5 }, { timezone: 0 }, { timezone: 99 }] },
  });
  for (const timezone of ['8.0', null, false, -12.5, 14.5, 88]) {
    await assert.rejects(() => update(JSON.stringify({ display_timezones: [{ timezone }] })),
      (error: unknown) => error instanceof CliValidationError && error.code === 'INVALID_TIMEZONE_PAYLOAD');
  }
});

await test('project timezone update rejects response-only toggle fields before dispatch', async () => {
  await assert.rejects(
    () => dryInput(projectTimezoneUpdate, {
      'project-id': 606,
      item: 'timezone_toggle',
      payload: '{"time_zone_enabled":true}',
    }),
    (error: unknown) => error instanceof CliValidationError
      && error.code === 'INVALID_TIMEZONE_PAYLOAD'
      && /requires boolean field toggle/.test(error.message),
  );
});

const crossMappingCapability = 'project.cross_mapping.update';
const crossMappingHost = 'https://project-cross-mapping-test.invalid';
const crossMappingToken = 'cli_synthetic_project_cross_mapping_token';

function runCrossMapping(args: string[], { forbidden = false, projectId = '606' } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ae-project-cross-mapping-'));
  const requestFile = join(directory, 'requests.ndjson');
  const code = `
    import { appendFileSync } from 'node:fs';
    import { Command } from 'commander';
    import { registerCommands } from './src/framework/register.ts';
    import { baseCommands } from './src/commands/te-analysis/index.ts';
    globalThis.fetch = async (url, options = {}) => {
      if (String(url).endsWith('/v1/ta/cli/token/renew')) return new Response('{}', { status: 404 });
      const { input } = JSON.parse(String(options.body));
      const headers = new Headers(options.headers);
      appendFileSync(${JSON.stringify(requestFile)}, JSON.stringify({
        url: String(url), method: options.method, input,
        token: headers.get('cli-token'), authorization: headers.get('authorization'),
      }) + '\\n');
      if (${forbidden}) return Response.json({ ok: false, error: {
        code: 'CAPABILITY_PERMISSION_DENIED', message: 'Project administration permission required',
      }, meta: { invocation_id: 'denied-invocation' } }, { status: 403 });
      return Response.json({ ok: true, data: { project_id: input.project_id, configured: input.enabled } });
    };
    const program = new Command().option('--yes').option('--dry-run').option('--host <host>');
    registerCommands(program, baseCommands);
    await program.parseAsync(${JSON.stringify([
      'node', 'ae-cli', '--host', crossMappingHost, 'project', 'cross-mapping', 'update', '--project-id', projectId, ...args,
    ])});
  `;
  const env = { ...process.env, HOME: directory, USERPROFILE: directory, AE_CLI_TOKEN: crossMappingToken,
    AE_CLI_TOKEN_HOST: crossMappingHost, AE_CLI_NO_COMPAT_CHECK: '1', TA_CLI_CONTEXT_FILE: join(directory, 'absent.json') };
  try {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
      cwd: new URL('../', import.meta.url), env, encoding: 'utf8', input: '', timeout: 10_000,
    });
    assert.ifError(result.error);
    const requests = existsSync(requestFile)
      ? readFileSync(requestFile, 'utf8').trim().split('\n').map(line => JSON.parse(line))
      : [];
    return { ...result, requests };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function crossMappingRequest(operation: 'execute' | 'dry-run', enabled: boolean) {
  return {
    url: `${crossMappingHost}/api/cli/analysis/v1/capabilities/${crossMappingCapability}/${operation}`,
    method: 'POST', input: { project_id: 606, enabled, ...(operation === 'execute' ? { yes: true } : {}) },
    token: crossMappingToken, authorization: null,
  };
}

await test('project cross-mapping exposes one high-risk update with explicit boolean input', () => {
  const commands = projectCommands.filter(command => command.resource === 'cross-mapping');
  assert.deepEqual(commands.map(command => command.capabilityId), [crossMappingCapability]);
  assert.equal(commands[0].risk, 'high-risk-write');
  const enabled = commands[0].flags.find(flag => flag.name === 'enabled');
  assert.equal(enabled?.type, 'boolean');
  assert.equal(enabled?.required, true);
});

await test('project cross-mapping dry-run sends false to preview without executing or requiring --yes', () => {
  const result = runCrossMapping(['--enabled', 'false', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.requests, [crossMappingRequest('dry-run', false)]);
});

await test('project cross-mapping execute preserves true and false after outer confirmation', () => {
  for (const enabled of [true, false]) {
    const result = runCrossMapping(['--enabled', String(enabled), '--yes']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.requests, [crossMappingRequest('execute', enabled)]);
    const output = JSON.parse(result.stdout);
    assert.equal(output.ok, true);
    assert.deepEqual(output.data, { project_id: 606, configured: enabled });
  }
});

await test('project cross-mapping rejects missing confirmation and invalid input before any request', () => {
  const unconfirmed = runCrossMapping(['--enabled', 'false']);
  assert.equal(unconfirmed.status, 1);
  assert.equal(JSON.parse(unconfirmed.stderr).error.code, 'CONFIRMATION_REQUIRED');
  assert.deepEqual(unconfirmed.requests, []);

  const invalid = runCrossMapping(['--enabled', 'maybe', '--yes']);
  assert.equal(invalid.status, 1);
  assert.match(JSON.parse(invalid.stderr).error.message, /Invalid boolean for --enabled/);
  assert.deepEqual(invalid.requests, []);

  const invalidProject = runCrossMapping(['--enabled', 'false', '--dry-run'], { projectId: '2147483648' });
  assert.equal(invalidProject.status, 1);
  assert.equal(JSON.parse(invalidProject.stderr).error.code, 'INVALID_PROJECT_ID');
  assert.deepEqual(invalidProject.requests, []);
});

await test('project cross-mapping preserves a gateway permission error and does not retry', () => {
  const result = runCrossMapping(['--enabled', 'false', '--yes'], { forbidden: true });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.deepEqual(result.requests, [crossMappingRequest('execute', false)]);
  const output = JSON.parse(result.stderr);
  assert.equal(output.error.type, 'permission');
  assert.equal(output.error.code, 'CAPABILITY_PERMISSION_DENIED');
  assert.deepEqual(output.meta, { invocation_id: 'denied-invocation' });
});

if (fail > 0) {
  process.exitCode = 1;
}
