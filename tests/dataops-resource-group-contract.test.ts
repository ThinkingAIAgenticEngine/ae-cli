/**
 * DataOps resource-group table/regex management and cross-space / analytics-project
 * incremental authorization command contract tests.
 *
 * Run:
 *   npx tsx tests/dataops-resource-group-contract.test.ts
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { clearCliToken, setCliTokenManual } from '../src/core/cli-token.js';
import { CliValidationError } from '../src/core/errors.js';
import { runCommand } from '../src/framework/runner.js';
import type { Command, DryRunResult, RuntimeContext } from '../src/framework/types.js';
import repoCommands, {
  addResourceGroupRegexes,
  addResourceGroupTables,
  createResourceGroup,
  deleteResourceGroup,
  getResourceGroup,
  grantResourceGroup,
  listAuthSubjects,
  listAuthTables,
  listResourceGroups,
  listSpaces,
  previewResourceGroupRules,
  removeResourceGroupRegexes,
  removeResourceGroupTables,
  revokeResourceGroup,
  updateResourceGroup,
} from '../src/commands/te-dataops/repo/index.js';

const TEST_HOST = 'https://dataops-resource-group.test';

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
    host: () => TEST_HOST,
    mcpUrl: () => undefined,
    service: () => 'dataops_repo',
    out: async () => undefined,
  };
}

async function runLocalDryRun(command: Command, context: RuntimeContext): Promise<DryRunResult> {
  command.validate?.(context);
  const result = await command.dryRun?.(context);
  assert.ok(result, `${command.command} must implement dryRun`);
  return result as DryRunResult;
}

async function withMockFetch(
  responsePayload: unknown,
  fn: (calls: { url: URL; init?: RequestInit }[]) => Promise<void>,
  options: { returnCode?: number; returnMessage?: string; status?: number } = {},
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const calls: { url: URL; init?: RequestInit }[] = [];
  const status = options.status ?? 200;
  const returnCode = options.returnCode ?? 0;
  setCliTokenManual('test-dataops-repo-token', TEST_HOST);
  globalThis.fetch = (async (url, init) => {
    const parsedUrl = new URL(String(url));
    if (parsedUrl.pathname === '/v1/ta/cli/token/renew') {
      return new Response(JSON.stringify({ return_code: 0 }), { status: 200 });
    }
    calls.push({ url: parsedUrl, init });
    const body = status === 200
      ? {
          returnCode,
          ...(options.returnMessage ? { returnMessage: options.returnMessage } : {}),
          data: responsePayload,
        }
      : responsePayload;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;

  try {
    await fn(calls);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(TEST_HOST);
  }
}

async function executeRunner(
  command: Command,
  opts: Record<string, unknown>,
  runnerOpts: { dryRun?: boolean; yes?: boolean } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const originalExit = process.exit;
  const originalOut = process.stdout.write;
  const originalErr = process.stderr.write;
  const exitSentinel = new Error('captured process.exit');
  let code = 0;
  let stdout = '';
  let stderr = '';
  process.exit = ((value?: number) => {
    code = value ?? 0;
    throw exitSentinel;
  }) as typeof process.exit;
  process.stdout.write = ((chunk: unknown) => {
    stdout += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr += String(chunk);
    return true;
  }) as typeof process.stderr.write;

  try {
    const dryRun = runnerOpts.dryRun ?? false;
    const yes = runnerOpts.yes ?? !dryRun;
    await runCommand(command, opts, {
      host: TEST_HOST,
      format: 'json',
      validate: false,
      dryRun,
      yes,
    });
  } catch (err) {
    if (err !== exitSentinel) throw err;
  } finally {
    process.exit = originalExit;
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }

  return { code, stdout, stderr };
}

console.log('dataops resource group and authorization contract');

await test('registers all 15 dataops_repo commands with expected risk levels and flag metadata', () => {
  assert.equal(repoCommands.length, 15);
  assert.ok(repoCommands.every((cmd) => cmd.service === 'dataops_repo' && cmd.resource === undefined));
  assert.ok(repoCommands.every((cmd) => cmd.flags.every((flag) => Boolean(flag.desc?.trim()))));

  const byName = new Map(repoCommands.map((cmd) => [cmd.command, cmd]));
  const expected: Array<[string, Command, 'read' | 'write' | 'high-risk-write', boolean]> = [
    ['+list_spaces', listSpaces, 'read', false],
    ['+list_auth_tables', listAuthTables, 'read', true],
    ['+list_auth_subjects', listAuthSubjects, 'read', true],
    ['+list_resource_groups', listResourceGroups, 'read', true],
    ['+get_resource_group', getResourceGroup, 'read', true],
    ['+preview_resource_group_rules', previewResourceGroupRules, 'read', true],
    ['+create_resource_group', createResourceGroup, 'write', true],
    ['+update_resource_group', updateResourceGroup, 'write', true],
    ['+add_resource_group_tables', addResourceGroupTables, 'write', true],
    ['+remove_resource_group_tables', removeResourceGroupTables, 'high-risk-write', true],
    ['+add_resource_group_regexes', addResourceGroupRegexes, 'write', true],
    ['+remove_resource_group_regexes', removeResourceGroupRegexes, 'high-risk-write', true],
    ['+delete_resource_group', deleteResourceGroup, 'high-risk-write', true],
    ['+grant_resource_group', grantResourceGroup, 'write', true],
    ['+revoke_resource_group', revokeResourceGroup, 'high-risk-write', true],
  ];

  for (const [name, instance, risk, spaceRequired] of expected) {
    assert.equal(byName.get(name), instance, `${name} registered`);
    assert.equal(instance.risk, risk, `${name} risk`);
    if (spaceRequired) {
      const spaceFlag = instance.flags.find((flag) => flag.name === 'spaceCode');
      assert.equal(spaceFlag?.required, true, `${name} requires --spaceCode`);
    }
  }
});

await test('local dry-run requests match Gaia REST contract for all 10 read and ordinary write commands', async () => {
  const tablesDry = await runLocalDryRun(listAuthTables, ctx({
    spaceCode: 'fin',
    schemaType: 'product',
    keyword: 'orders',
    pageNum: 2,
    pageSize: 50,
  }));
  assert.equal(tablesDry.method, 'GET');
  assert.equal(
    tablesDry.url,
    `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/tables?spaceCode=fin&schemaType=PRODUCT&keyword=orders&pageNum=2&pageSize=50`,
  );

  const subjectsDry = await runLocalDryRun(listAuthSubjects, ctx({
    spaceCode: 'fin',
    subjectType: 'project',
    keyword: 'growth',
  }));
  assert.equal(subjectsDry.method, 'GET');
  assert.equal(
    subjectsDry.url,
    `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/subjects?spaceCode=fin&subjectType=PROJECT&keyword=growth`,
  );

  const groupsDry = await runLocalDryRun(listResourceGroups, ctx({
    spaceCode: 'fin',
    resourceType: 'custom',
    conditionType: 'in',
    targetSpaceCode: 'mkt',
    projectId: 101,
    pageNum: 1,
    pageSize: 20,
  }));
  assert.equal(groupsDry.method, 'GET');
  assert.equal(
    groupsDry.url,
    `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups?spaceCode=fin&resourceType=CUSTOM&conditionType=IN&targetSpaceCode=mkt&projectId=101&pageNum=1&pageSize=20`,
  );

  const detailDry = await runLocalDryRun(getResourceGroup, ctx({
    spaceCode: 'fin',
    resourceCode: 'rg_001',
  }));
  assert.equal(detailDry.method, 'GET');
  assert.equal(
    detailDry.url,
    `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/detail?spaceCode=fin&resourceCode=rg_001`,
  );

  const previewRegexDry = await runLocalDryRun(previewResourceGroupRules, ctx({
    spaceCode: 'fin',
    schemaType: 'IDE',
    regexes: ['[a-z]+_orders'],
  }));
  assert.equal(previewRegexDry.method, 'POST');
  assert.equal(previewRegexDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/preview-rules`);
  assert.deepEqual(previewRegexDry.body, {
    spaceCode: 'fin',
    schemaType: 'IDE',
    regexes: ['[a-z]+_orders'],
  });

  const createInDry = await runLocalDryRun(createResourceGroup, ctx({
    spaceCode: 'fin',
    resourceName: '  finance_mart  ',
    remark: 'Shared finance tables',
    tables: ['dws_fin_a, ads_fin_b', 'dws_fin_a'],
  }));
  assert.equal(createInDry.method, 'POST');
  assert.equal(createInDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups`);
  assert.deepEqual(createInDry.body, {
    spaceCode: 'fin',
    resourceName: 'finance_mart',
    remark: 'Shared finance tables',
    tables: ['dws_fin_a', 'ads_fin_b'],
  });

  const updateClearRemarkDry = await runLocalDryRun(updateResourceGroup, ctx({
    spaceCode: 'fin',
    resourceCode: 'rg_001',
    remark: '',
  }));
  assert.equal(updateClearRemarkDry.method, 'POST');
  assert.equal(updateClearRemarkDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/update`);
  assert.deepEqual(updateClearRemarkDry.body, {
    spaceCode: 'fin',
    resourceCode: 'rg_001',
    remark: '',
  });

  const addTablesJsonDry = await runLocalDryRun(addResourceGroupTables, ctx({
    spaceCode: 'fin',
    resourceCode: 'rg_001',
    schemaType: 'PRODUCT',
    tables: ['["ads_fin_c","ads_fin_d"]'],
  }));
  assert.equal(addTablesJsonDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/tables/add`);
  assert.deepEqual(addTablesJsonDry.body, {
    spaceCode: 'fin',
    resourceCode: 'rg_001',
    schemaType: 'PRODUCT',
    tables: ['ads_fin_c', 'ads_fin_d'],
  });

  const addRegexesJsonDry = await runLocalDryRun(addResourceGroupRegexes, ctx({
    spaceCode: 'fin',
    resourceCode: 'rg_regex_01',
    regexes: ['["ads_fin_.*","dws_fin_.*"]'],
  }));
  assert.equal(addRegexesJsonDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/regexes/add`);
  assert.deepEqual(addRegexesJsonDry.body, {
    spaceCode: 'fin',
    resourceCode: 'rg_regex_01',
    regexes: ['ads_fin_.*', 'dws_fin_.*'],
  });

  const grantDry = await runLocalDryRun(grantResourceGroup, ctx({
    spaceCode: 'fin',
    resourceCode: 'fin_product_all',
    targetSpaceCodes: ['mkt,growth', 'mkt'],
    projectIds: ['101, 202', '101'],
  }));
  assert.equal(grantDry.url, `${TEST_HOST}/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/grant`);
  assert.deepEqual(grantDry.body, {
    spaceCode: 'fin',
    resourceCode: 'fin_product_all',
    targetSpaceCodes: ['mkt', 'growth'],
    projectIds: [101, 202],
  });
});

await test('high-risk-write commands send semantic preview=true on --dry-run and execute cleanly with --yes', async () => {
  const cases: Array<{
    command: Command;
    path: string;
    opts: Record<string, unknown>;
    expectedBody: Record<string, unknown>;
  }> = [
    {
      command: removeResourceGroupTables,
      path: '/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/tables/remove',
      opts: { spaceCode: 'fin', resourceCode: 'rg_001', tables: ['dws_fin_a'] },
      expectedBody: { spaceCode: 'fin', resourceCode: 'rg_001', tables: ['dws_fin_a'] },
    },
    {
      command: removeResourceGroupRegexes,
      path: '/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/regexes/remove',
      opts: { spaceCode: 'fin', resourceCode: 'rg_regex_01', schemaType: 'IDE', regexes: ['ads_legacy_.*'] },
      expectedBody: { spaceCode: 'fin', resourceCode: 'rg_regex_01', schemaType: 'IDE', regexes: ['ads_legacy_.*'] },
    },
    {
      command: deleteResourceGroup,
      path: '/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/delete',
      opts: { spaceCode: 'fin', resourceCode: 'rg_001' },
      expectedBody: { spaceCode: 'fin', resourceCode: 'rg_001' },
    },
    {
      command: revokeResourceGroup,
      path: '/api/cli/dataops/v1/gaia/repo/data-auth/resource-groups/revoke',
      opts: { spaceCode: 'fin', resourceCode: 'rg_001', projectIds: ['101'] },
      expectedBody: { spaceCode: 'fin', resourceCode: 'rg_001', projectIds: [101] },
    },
  ];

  for (const { command, path, opts, expectedBody } of cases) {
    for (const preview of [true, false]) {
      const serverData = {
        status: 'SUCCESS',
        action: command.command,
        result: {
          success: true,
          outcome: preview ? 'PREVIEW' : 'CHANGED',
          resourceCode: 'rg_001',
          affectedProjects: [{ projectId: 101, appId: 'app_101', projectName: 'Analytics 101' }],
        },
      };
      await withMockFetch(serverData, async (calls) => {
        const res = await executeRunner(command, opts, { dryRun: preview, yes: !preview });
        assert.equal(res.code, 0, `${command.command} (preview=${preview}) stderr: ${res.stderr}`);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url.pathname, path);
        assert.equal(calls[0].init?.method, 'POST');
        assert.deepEqual(
          JSON.parse(String(calls[0].init?.body)),
          preview ? { ...expectedBody, preview: true } : expectedBody,
        );
        assert.deepEqual(JSON.parse(res.stdout).data, serverData);
      });
    }
  }
});

await test('commander CLI entrypoint handles omitted optional variadic flags cleanly in --dry-run', () => {
  const createDry = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/index.ts',
      '--no-update-check',
      'dataops_repo',
      '+create_resource_group',
      '--spaceCode',
      'fin',
      '--resourceName',
      'finance_mart',
      '--tables',
      'dws_fin_a,ads_fin_b',
      '--host',
      TEST_HOST,
      '--dry-run',
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  assert.equal(createDry.status, 0, createDry.stderr);
  const createBody = JSON.parse(createDry.stdout).data.body;
  assert.deepEqual(createBody, {
    spaceCode: 'fin',
    resourceName: 'finance_mart',
    tables: ['dws_fin_a', 'ads_fin_b'],
  });

  const grantDry = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/index.ts',
      '--no-update-check',
      'dataops_repo',
      '+grant_resource_group',
      '--spaceCode',
      'fin',
      '--resourceCode',
      'rg_001',
      '--projectIds',
      '101,102',
      '--host',
      TEST_HOST,
      '--dry-run',
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  assert.equal(grantDry.status, 0, grantDry.stderr);
  const grantBody = JSON.parse(grantDry.stdout).data.body;
  assert.deepEqual(grantBody, {
    spaceCode: 'fin',
    resourceCode: 'rg_001',
    projectIds: [101, 102],
  });
});

await test('non-interactive high-risk-write without --yes fails with CONFIRMATION_REQUIRED before network', () => {
  const child = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/index.ts',
      '--no-update-check',
      'dataops_repo',
      '+delete_resource_group',
      '--spaceCode',
      'fin',
      '--resourceCode',
      'rg_001',
      '--host',
      TEST_HOST,
    ],
    { input: 'n\n', encoding: 'utf8', timeout: 30_000 },
  );
  assert.equal(child.status, 1, child.stderr);
  const envelope = JSON.parse(child.stderr);
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.type, 'validation');
  assert.equal(envelope.error.code, 'CONFIRMATION_REQUIRED');
  assert.equal(child.stdout.trim(), '');
});

await test('structured FAILED mutation outcomes and -10 permission denials surface typed CLI errors', async () => {
  await withMockFetch(
    {
      status: 'FAILED',
      action: 'repo_remove_resource_group_tables',
      result: {
        success: false,
        outcome: 'FAILED',
        errorType: 'EMPTY_RESOURCE_GROUP_NOT_ALLOWED',
        message: 'Cannot remove all remaining tables from a custom resource group.',
        hint: 'Use +delete_resource_group if the resource group is no longer needed.',
      },
    },
    async (calls) => {
      const res = await executeRunner(removeResourceGroupTables, {
        spaceCode: 'fin',
        resourceCode: 'rg_001',
        tables: ['only_table'],
      });
      assert.equal(res.code, 1);
      assert.equal(calls.length, 1);
      const envelope = JSON.parse(res.stderr);
      assert.equal(envelope.error.type, 'api');
      assert.equal(envelope.error.code, 'EMPTY_RESOURCE_GROUP_NOT_ALLOWED');
      assert.match(envelope.error.hint, /\+delete_resource_group/);
    },
  );

  await withMockFetch(
    null,
    async (calls) => {
      const res = await executeRunner(grantResourceGroup, {
        spaceCode: 'fin',
        resourceCode: 'rg_001',
        projectIds: ['101'],
      });
      assert.equal(res.code, 1);
      assert.equal(calls.length, 1);
      const envelope = JSON.parse(res.stderr);
      assert.equal(envelope.error.type, 'permission');
      assert.equal(envelope.error.code, '-10');
    },
    { returnCode: -10, returnMessage: 'Missing dwDataAuthEdit permission' },
  );
});

await test('negative local validations reject DEV schema, invalid flags, limits, and self-grants before network', () => {
  // 1. DEV schema explicitly rejected with publish hint
  assert.throws(
    () => createResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceName: 'bad_dev',
      schemaType: 'DEV',
      tables: ['t1'],
    })),
    (err: unknown) => err instanceof CliValidationError && /publish the table to PRODUCT first/i.test(err.message),
  );

  // 2. Exclusive --tables vs --regexes
  assert.throws(
    () => createResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceName: 'both_rules',
      tables: ['t1'],
      regexes: ['t.*'],
    })),
    CliValidationError,
  );
  assert.throws(
    () => previewResourceGroupRules.validate?.(ctx({ spaceCode: 'fin' })),
    CliValidationError,
  );

  // 3. >50 tables and >10 regexes
  const fiftyOneTables = Array.from({ length: 51 }, (_, idx) => `tbl_${idx}`);
  assert.throws(
    () => addResourceGroupTables.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      tables: fiftyOneTables,
    })),
    (err: unknown) => err instanceof CliValidationError && /at most 50 tables/i.test(err.message),
  );

  const elevenRegexes = Array.from({ length: 11 }, (_, idx) => `ads_${idx}_.*`);
  assert.throws(
    () => addResourceGroupRegexes.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      regexes: elevenRegexes,
    })),
    (err: unknown) => err instanceof CliValidationError && /at most 10 patterns/i.test(err.message),
  );

  // 4. Invalid regex syntax and whitespace table name
  assert.throws(
    () => previewResourceGroupRules.validate?.(ctx({
      spaceCode: 'fin',
      regexes: ['[unclosed'],
    })),
    CliValidationError,
  );
  assert.throws(
    () => addResourceGroupTables.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      tables: ['bad table name'],
    })),
    CliValidationError,
  );

  // 5. Update with neither resourceName nor remark
  assert.throws(
    () => updateResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
    })),
    CliValidationError,
  );

  // 6. Self-space grant/filter and invalid projectIds
  assert.throws(
    () => grantResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      targetSpaceCodes: ['fin'],
    })),
    (err: unknown) => err instanceof CliValidationError && /cannot include the current space/i.test(err.message),
  );
  assert.throws(
    () => listResourceGroups.validate?.(ctx({
      spaceCode: 'fin',
      targetSpaceCode: 'fin',
    })),
    CliValidationError,
  );
  assert.throws(
    () => grantResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      projectIds: ['0'],
    })),
    CliValidationError,
  );
  assert.throws(
    () => grantResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
      projectIds: ['12.5'],
    })),
    CliValidationError,
  );
  assert.throws(
    () => revokeResourceGroup.validate?.(ctx({
      spaceCode: 'fin',
      resourceCode: 'rg_1',
    })),
    CliValidationError,
  );

  // 7. Invalid enum filters
  assert.throws(
    () => listAuthSubjects.validate?.(ctx({ spaceCode: 'fin', subjectType: 'USER' })),
    CliValidationError,
  );
  assert.throws(
    () => listResourceGroups.validate?.(ctx({ spaceCode: 'fin', resourceType: 'SYSTEM' })),
    CliValidationError,
  );
  assert.throws(
    () => listResourceGroups.validate?.(ctx({ spaceCode: 'fin', conditionType: 'LIKE' })),
    CliValidationError,
  );
});

await test('ae-dataops SKILL.md v2.4.0 and dataops-resource-group-auth.md reference stay aligned', async () => {
  const skillMd = await readFile(new URL('../skills/ae-dataops/SKILL.md', import.meta.url), 'utf8');
  const refMd = await readFile(
    new URL('../skills/ae-dataops/references/dataops-resource-group-auth.md', import.meta.url),
    'utf8',
  );

  assert.match(skillMd, /^version:\s*2\.4\.0$/m);
  assert.match(skillMd, /references\/dataops-resource-group-auth\.md/);
  assert.match(skillMd, /## 1\. Space Discovery and Resource-Group Authorization/);

  for (const cmd of repoCommands) {
    if (cmd.command === '+list_spaces') continue;
    assert.ok(refMd.includes(`ae-cli dataops_repo ${cmd.command}`), `reference documents ${cmd.command}`);
  }
  assert.match(refMd, /Transition status:\s*transitional/);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) {
  process.exit(1);
}
