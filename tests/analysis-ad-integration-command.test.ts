import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import resourceCommands, * as adIntegration from '../src/commands/te-analysis/ad-integration/index.js';
import { analysisAdIntegrationDetail } from '../src/commands/te-analysis/ad-integration/detail.js';
import { analysisAdIntegrationHistory } from '../src/commands/te-analysis/ad-integration/history.js';
import { analysisAdIntegrationExport } from '../src/commands/te-analysis/ad-integration/export.js';
import { analysisAdIntegrationImport } from '../src/commands/te-analysis/ad-integration/import.js';
import { analysisAdIntegrationList } from '../src/commands/te-analysis/ad-integration/list.js';
import { analysisAdIntegrationPull } from '../src/commands/te-analysis/ad-integration/pull.js';
import { analysisAdIntegrationResult } from '../src/commands/te-analysis/ad-integration/result.js';
import commands from '../src/commands/te-analysis/index.js';
import { clearCliTokenCache } from '../src/core/cli-token.js';
import { parseJsonRequest, stringifyJsonRequest } from '../src/core/json-utils.js';
import { unwrapOutputData } from '../src/framework/output.js';
import { createRuntimeContext } from '../src/framework/runner.js';
import type { RuntimeContext } from '../src/framework/types.js';

const host = 'https://ad-integration.test.invalid';
const requestId = '53ea9d08-3382-42ff-8a31-d6fa872451b1';
const largeId = 9007199254740993n;
const flags = {
  'project-id': 1,
  id: 23,
  'start-date': '2026-12-01',
  'end-date': '2026-12-03',
  'request-id': requestId,
  'page-num': 2,
  'page-size': 20,
};

function context(overrides: Record<string, unknown> = {}): RuntimeContext {
  const values: Record<string, unknown> = { ...flags, ...overrides };
  return {
    host: () => host,
    service: () => 'analysis',
    num: (name) => Number(values[name]),
    int64: (name) => BigInt(String(values[name])),
    optionalNum: (name) => values[name] as number | undefined,
    str: (name) => String(values[name] ?? ''),
    json: (name) => values[name],
  } as RuntimeContext;
}

test('Each action is exported by its module and registered through the resource index', () => {
  assert.deepEqual(resourceCommands, [
    analysisAdIntegrationList,
    analysisAdIntegrationDetail,
    analysisAdIntegrationPull,
    analysisAdIntegrationResult,
    analysisAdIntegrationHistory,
    analysisAdIntegrationExport,
    analysisAdIntegrationImport,
  ]);
  assert.equal(adIntegration.analysisAdIntegrationList, analysisAdIntegrationList);
  assert.equal(adIntegration.analysisAdIntegrationDetail, analysisAdIntegrationDetail);
  assert.equal(adIntegration.analysisAdIntegrationPull, analysisAdIntegrationPull);
  assert.equal(adIntegration.analysisAdIntegrationResult, analysisAdIntegrationResult);
  assert.equal(adIntegration.analysisAdIntegrationHistory, analysisAdIntegrationHistory);
  for (const command of resourceCommands) {
    assert.ok(commands.includes(command));
  }
});

test('Pull rejects malformed dates and inverted ranges before dispatch', () => {
  assert.throws(() => analysisAdIntegrationPull.preflight?.(context({ 'start-date': '2026-02-30' })), /valid YYYY-MM-DD/);
  assert.throws(() => analysisAdIntegrationPull.preflight?.(context({ 'start-date': '2026-12-11' })), /on or before/);
});

test('History validates optional pagination against Gateway integer bounds', () => {
  for (const [flag, value] of [
    ['page-num', 0], ['page-num', 1.5], ['page-num', 2_147_483_648],
    ['page-size', 0], ['page-size', 1.5], ['page-size', 201],
  ] as const) {
    assert.throws(() => analysisAdIntegrationHistory.preflight?.(context({ [flag]: value })), new RegExp(`--${flag} must be an integer`));
  }
  assert.doesNotThrow(() => analysisAdIntegrationHistory.preflight?.(context({ 'page-num': undefined, 'page-size': undefined })));
  assert.doesNotThrow(() => analysisAdIntegrationHistory.preflight?.(context({ 'page-num': 2_147_483_647, 'page-size': 200 })));
});

function setupGateway(t: TestContext) {
  const temp = mkdtempSync(join(tmpdir(), 'ad-integration-cli-'));
  const oldRoot = process.env.SANDBOX_RUNTIME_ROOT;
  const oldFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = oldFetch;
    if (oldRoot === undefined) delete process.env.SANDBOX_RUNTIME_ROOT;
    else process.env.SANDBOX_RUNTIME_ROOT = oldRoot;
    clearCliTokenCache();
    rmSync(temp, { recursive: true, force: true });
  });
  mkdirSync(join(temp, '.ae-config'));
  writeFileSync(join(temp, '.ae-config', 'cli-token.json'), JSON.stringify({ url: host, token: 'fixture-token' }));
  process.env.SANDBOX_RUNTIME_ROOT = temp;
  clearCliTokenCache();
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 17, 0, 15) });
  return temp;
}

function exportContext(outputFile: string, ids?: string) {
  return createRuntimeContext(analysisAdIntegrationExport, {
    projectId: '1', outputFile, ...(ids === undefined ? {} : { ids }),
  }, { host, format: 'json', validate: false, dryRun: false, yes: false });
}

test('Export rejects invalid raw plan IDs before dispatch and preserves exact integer IDs', async (t) => {
  const output = join(setupGateway(t), 'plans.json');
  const inputs: unknown[] = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/token/renew')) return new Response('{}', { status: 404 });
    inputs.push(JSON.parse(String(init?.body)).input);
    return Response.json({ ok: true, data: {} });
  };
  const preview = analysisAdIntegrationExport.dryRun!;
  for (const raw of [
    '[4503599627370496.5]', '[17.00000000000000001]', '[17.0]', '[1e2]', '[1E+2]',
    '[9007199254740993]', '["9223372036854775808"]', '[17,"17"]', '[0]', '[-1]',
    '', '[]', 'null', '[17,]', '["1.5"]',
  ]) {
    await assert.rejects(preview(exportContext(output, raw)), /--ids/, raw);
  }
  assert.deepEqual(inputs, []);
  await preview(exportContext(output, '[17, "42", 9007199254740991, "9007199254740993", "9223372036854775807"]'));
  assert.deepEqual(inputs, [{
    project_id: 1, ids: ['17', '42', '9007199254740991', '9007199254740993', '9223372036854775807'],
  }]);
});

test('Export selects exact IDs, writes a private file and never replaces it', async (t) => {
  const root = setupGateway(t);
  const output = join(root, 'plans.json');
  const ctx = exportContext(output, `[17,"${largeId}"]`);
  const file = '{"version":1,"configs":[{},{}]}';
  let total = 1;
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.includes('/token/renew')) return new Response('{}', { status: 404 });
    if (path.endsWith('.export/execute')) {
      assert.deepEqual(JSON.parse(String(init?.body)).input, { project_id: 1, ids: ['17', String(largeId)] });
      return Response.json({ ok: true, data: { total, run_id: 'run_example', artifact_id: 'artifact_example',
        run_status: 'SUCCEEDED', artifact_status: 'COMPLETED' } });
    }
    assert.match(path, /artifact_example/);
    return new Response(file);
  };
  await assert.rejects(analysisAdIntegrationExport.execute(ctx), /invalid|expected/i);
  assert.deepEqual(readdirSync(root), ['.ae-config']);
  total = 2;
  const result = unwrapOutputData(await analysisAdIntegrationExport.execute(ctx));
  assert.equal(result.total, 2);
  assert.equal(readFileSync(output, 'utf8'), file);
  assert.equal(statSync(output).mode & 0o777, 0o600);
  await assert.rejects(analysisAdIntegrationExport.execute(ctx), /already exists/);
});

test('Full export saves artifact bytes unchanged and cleans up interrupted downloads', async (t) => {
  const root = setupGateway(t);
  const output = join(root, 'all.json');
  const ctx = exportContext(output);
  const file = new Uint8Array([0xff, 0x00, 0x0a]);
  let download: BodyInit = new ReadableStream({
    pull(controller) { controller.error(new Error('Download interrupted')); },
  });
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.includes('/token/renew')) return new Response('{}', { status: 404 });
    if (path.endsWith('.export/execute')) {
      assert.deepEqual(JSON.parse(String(init?.body)).input, { project_id: 1 });
      return Response.json({ ok: true, data: { total: 1, run_id: 'run_example', artifact_id: 'artifact_example',
        run_status: 'SUCCEEDED', artifact_status: 'COMPLETED' } });
    }
    return new Response(download);
  };
  await assert.rejects(analysisAdIntegrationExport.execute(ctx), /interrupted/i);
  assert.deepEqual(readdirSync(root), ['.ae-config']);
  download = file;
  const result = unwrapOutputData(await analysisAdIntegrationExport.execute(ctx));
  assert.equal(result.bytes, file.length);
  assert.deepEqual(readFileSync(output), Buffer.from(file));
});

test('Export preserves unavailable and malformed plan IDs in Gateway metadata without downloading', async (t) => {
  const root = setupGateway(t);
  const ctx = exportContext(join(root, 'plans.json'), '["17","42"]');
  for (const [code, meta] of [
    ['PLAN_NOT_AVAILABLE', { ids: ['17', '42'] }],
    ['CONFIG_EXPORT_PARSE_ERROR', { id: '42' }],
  ] as const) {
    globalThis.fetch = async url => {
      if (String(url).includes('/token/renew')) return new Response('{}', { status: 404 });
      assert.match(String(url), /export\/execute$/);
      return Response.json({ ok: false, error: { type: 'api', code, message: 'Cannot export.' }, meta }, { status: 422 });
    };
    await assert.rejects(analysisAdIntegrationExport.execute(ctx), (error: any) => {
      assert.equal(error.code, code);
      assert.deepEqual(structuredClone(error.meta), meta);
      return true;
    });
    assert.deepEqual(readdirSync(root), ['.ae-config']);
  }
});

test('Import sends original bytes to the project, unwraps dry-run, and only returns receipt fields', async (t) => {
  const root = setupGateway(t);
  const path = join(root, 'plans.json');
  const file = '{"version":1, "configs":[{"authorization":{"id":"private"}}]}';
  writeFileSync(path, file);
  const ctx = context({ 'input-file': path });
  const id = 'ifile_' + 'a'.repeat(32);
  let uploads = 0;
  const item = { display_name: 'Plan(1)', original_display_name: 'Plan', config_disabled: true, requires_oauth: false };
  globalThis.fetch = async (url, init) => {
    const endpoint = new URL(String(url)).pathname;
    if (endpoint.includes('/token/renew')) return new Response('{}', { status: 404 });
    if (endpoint.endsWith('/input-files')) {
      const form = init?.body as FormData;
      assert.equal(form.get('project_id'), '1');
      assert.equal(form.get('purpose'), 'analysis.ad_integration.json');
      assert.equal(await (form.get('file') as Blob).text(), file);
      uploads++;
      return Response.json({ ok: true, data: { input_file_id: id } });
    }
    assert.deepEqual(JSON.parse(String(init?.body)).input, { project_id: 1, input_file_id: id });
    if (endpoint.endsWith('.import/dry-run')) {
      return Response.json({ ok: true, data: { normalized_input: { total: 1, items: [{ ...item, token: 'private' }] } } });
    }
    return Response.json({ ok: true, data: { total: 1, items: [{ ...item, id: '23', source: file }] } });
  };
  assert.deepEqual(unwrapOutputData(await analysisAdIntegrationImport.dryRun!(ctx)), { total: 1, items: [item] });
  assert.deepEqual(unwrapOutputData(await analysisAdIntegrationImport.execute(ctx)), { total: 1, items: [{ ...item, id: '23' }] });
  assert.equal(uploads, 2);
});

test('Commands use the analysis Gateway, preserve plan and request IDs, and keep pending, empty, and zero-count results', async (t) => {
  setupGateway(t);
  const calls: { path: string; input: unknown }[] = [];
  const plans = [
    { id: 22, thirdparty_platform: 'adjust', thirdparty_interface_type: 'api' },
    { id: largeId.toString(), thirdparty_platform: 'google_ads', thirdparty_interface_type: 'api' },
    { id: 24, thirdparty_platform: 'branch', thirdparty_interface_type: 'callback', last_execution: null },
  ];
  const executions = [
    { request_id: requestId, job_id: null, status: 'pending', total_count: null },
    { request_id: requestId, job_id: 'MANUAL-10', status: 'success', total_count: 0 },
    null,
  ];
  const detailCall = { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.detail/execute',
    input: { project_id: 1, id: largeId } };
  const detail = { view_config: { regular: { limited_date_range: '0,90', max_pull_days: 31 } }, transfer: 'rules' };
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.includes('/token/renew')) return new Response('{}', { status: 404 });
    const { input } = parseJsonRequest(String(init?.body));
    calls.push({ path, input: { ...input } });
    if (path.endsWith('.list/execute')) {
      const data = plans.map((plan) => ({ ...plan, id: BigInt(plan.id) }));
      return new Response(stringifyJsonRequest({ ok: true, data }));
    }
    if (path.endsWith('.detail/execute')) return Response.json({ ok: true, data: detail });
    const data = path.endsWith('.result/execute') ? executions.shift() : { request_id: requestId, total_count: 0 };
    return new Response(JSON.stringify({ ok: true, data }));
  };
  const listed = unwrapOutputData(await analysisAdIntegrationList.execute(context())) as typeof plans;
  assert.deepEqual(listed.map((plan) => ({ ...plan })), plans);
  const googleAds = listed.find((plan) => plan.thirdparty_platform === 'google_ads');
  assert.ok(googleAds);
  const googleAdsContext = context({ id: googleAds.id });
  const resultDetail = unwrapOutputData(await analysisAdIntegrationDetail.execute(googleAdsContext));
  assert.equal(resultDetail.transfer, detail.transfer);
  assert.equal(resultDetail.view_config.regular.max_pull_days, 31);
  assert.equal(unwrapOutputData(await analysisAdIntegrationPull.execute(googleAdsContext)).request_id, requestId);
  for (const execution of [...executions]) {
    const result = unwrapOutputData(await analysisAdIntegrationResult.execute(googleAdsContext));
    assert.deepEqual(result == null ? result : { ...result }, execution);
  }
  await analysisAdIntegrationHistory.execute(googleAdsContext);
  await analysisAdIntegrationPull.dryRun?.(googleAdsContext);
  await analysisAdIntegrationPull.validateInput?.(googleAdsContext);
  assert.deepEqual(calls, [
    { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.list/execute', input: { project_id: 1 } },
    detailCall,
    detailCall,
    { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.pull/execute',
      input: { project_id: 1, id: largeId, start_date: '2026-12-01', end_date: '2026-12-03' } },
    ...Array.from({ length: 3 }, () => ({
      path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.result/execute',
      input: { project_id: 1, id: largeId, request_id: requestId },
    })),
    { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.history/execute',
      input: { project_id: 1, id: largeId, page_num: 2, page_size: 20 } },
    detailCall,
    { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.pull/dry-run',
      input: { project_id: 1, id: largeId, start_date: '2026-12-01', end_date: '2026-12-03' } },
    detailCall,
    { path: '/api/cli/analysis/v1/capabilities/analysis.ad_integration.pull/validate',
      input: { project_id: 1, id: largeId, start_date: '2026-12-01', end_date: '2026-12-03' } },
  ]);
});

test('Pull uses the same gateway override for detail and every pull phase', async (t) => {
  setupGateway(t);
  const key = 'AE_CLI_CAPABILITY_GATEWAY_DOMAIN_ANALYSIS';
  const previous = process.env[key];
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
  const paths: string[] = [];
  globalThis.fetch = async url => {
    const path = new URL(String(url)).pathname;
    if (path.includes('/token/renew')) return new Response('{}', { status: 404 });
    paths.push(path);
    return Response.json({ ok: true, data: { view_config: { regular: { limited_date_range: '0,90' } } } });
  };
  const pull = analysisAdIntegrationPull;
  for (const domain of ['', 'custom']) {
    process.env[key] = domain;
    const prefix = domain ? `/api/cli/${domain}/v1` : '/api/cli/v1';
    const base = `${prefix}/capabilities/analysis.ad_integration`;
    for (const [phase, run] of [['validate', pull.validateInput!], ['dry-run', pull.dryRun!], ['execute', pull.execute]] as const) {
      await run(context());
      assert.deepEqual(paths.splice(0), [`${base}.detail/execute`, `${base}.pull/${phase}`]);
    }
  }
});

test('Pull checks local calendar bounds and counts both endpoints before any pull request', async (t) => {
  setupGateway(t);
  const calls: string[] = [];
  const regular = { limited_date_range: '0,90', max_pull_days: 31 as number | undefined };
  const detail = { config_disabled: false, view_config: { regular } };
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname;
    if (path.includes('/token/renew')) return new Response('{}', { status: 404 });
    calls.push(path.split('ad_integration.')[1]);
    return Response.json({ ok: true, data: path.endsWith('.detail/execute') ? detail : { request_id: requestId } });
  };
  const pull = analysisAdIntegrationPull;
  const dates = (start: string, end: string) => context({ 'start-date': start, 'end-date': end });
  await assert.rejects(pull.execute(dates('2026-12-18', '2026-12-17')), /on or before/);
  assert.deepEqual(calls, []);
  for (const run of [pull.validateInput!, pull.dryRun!, pull.execute]) {
    await assert.rejects(run(dates('2026-10-01', '2026-11-30')), /61 days.*31 days/);
    await assert.rejects(run(dates('2026-09-17', '2026-09-18')), /2026-09-18.*2026-12-17/);
    await assert.rejects(run(dates('2026-12-17', '2026-12-18')), /2026-09-18.*2026-12-17/);
    assert.deepEqual(calls.splice(0), Array(3).fill('detail/execute'));
  }
  await pull.execute(dates('2026-09-18', '2026-10-18'));
  await pull.execute(dates('2026-12-17', '2026-12-17'));
  regular.limited_date_range = '1,90';
  regular.max_pull_days = undefined;
  await pull.execute(dates('2026-09-18', '2026-12-16'));
  assert.deepEqual(calls.splice(0), Array(3).fill(['detail/execute', 'pull/execute']).flat());
  await assert.rejects(pull.execute(dates('2026-12-16', '2026-12-17')), /2026-12-16/);
  regular.limited_date_range = 'bad';
  await assert.rejects(pull.execute(context()), /no valid manual pull/);
  detail.config_disabled = true;
  await assert.rejects(pull.execute(context()), /disabled/);
  assert.deepEqual(calls, Array(3).fill('detail/execute'));
});

test('Import checks the local file and preserves Gateway metadata for preview and execution', async (t) => {
  const path = join(setupGateway(t), 'plans.json');
  const ctx = context({ 'input-file': path });
  const errors = [
    { index: 0, display_name: 'A', code: 'INVALID_CONFIG_FILE', field: 'authorization.app_id',
      message: 'authorization.app_id must be a string, but got a number.' },
    { index: 1, display_name: 'B', code: 'TEMPLATE_NOT_FOUND', message: 'Missing template.' },
  ];
  const meta = { invocation_id: 'import-1', total: 2, error_count: 2, errors };
  let successStatus = false;
  let calls = 0;
  globalThis.fetch = async url => {
    if (String(url).includes('/token/renew')) return new Response('{}', { status: 404 });
    calls++;
    if (String(url).endsWith('/input-files')) return Response.json({ ok: true, data: { input_file_id: 'ifile_' + 'b'.repeat(32) } });
    const preview = String(url).endsWith('/dry-run');
    return Response.json({ ok: false, error: { code: 'IMPORT_VALIDATION_FAILED',
      type: preview ? 'validation' : 'api', message: 'Invalid plans.' }, meta },
    { status: successStatus ? 200 : preview ? 400 : 422 });
  };
  for (const file of ['{}', '{"version":2,"configs":[{}]}', '{"version":1,"configs":[]}', ' '.repeat(10485761)]) {
    writeFileSync(path, file);
    await assert.rejects(analysisAdIntegrationImport.execute(ctx), /10 MiB|version 1/);
  }
  assert.equal(calls, 0);
  writeFileSync(path, '{"version":1,"configs":[{},{}]}'.padEnd(10 * 1024 * 1024));
  for (successStatus of [false, true]) {
    for (const run of [analysisAdIntegrationImport.dryRun!, analysisAdIntegrationImport.execute]) {
      await assert.rejects(run(ctx), (error: any) => {
        assert.equal(error.code, 'IMPORT_VALIDATION_FAILED');
        assert.equal(error.type, run === analysisAdIntegrationImport.dryRun ? 'validation' : 'api');
        assert.deepEqual(structuredClone(error.meta), meta);
        assert.equal(error.details, undefined);
        return true;
      });
    }
  }
  assert.equal(calls, 8);
});

test('Commands preserve Gateway permission and transfer errors on stderr', async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'ad-integration-cli-forbidden-'));
  const token = 'cli_ad_integration_fixture';
  const today = new Date().toLocaleDateString('sv-SE');
  const pullArgs = ['--id', '23', '--start-date', today, '--end-date', today];
  const file = join(temp, 'input.json');
  writeFileSync(file, '{"version":1,"configs":[{}]}');
  const forbidden = {
    status: 403,
    error: { type: 'permission', code: 'CAPABILITY_PERMISSION_DENIED', message: 'Project permission required' },
    meta: { invocation_id: 'ad-integration-denied' },
  };
  const invalid = {
    status: 422,
    error: { type: 'api', code: 'IMPORT_VALIDATION_FAILED', message: 'Invalid plans.' },
    meta: { invocation_id: 'import-1', total: 1, error_count: 1,
      errors: [{ index: 0, code: 'INVALID_CONFIG_FILE', field: 'fixed_hour', message: 'Invalid hour.' }] },
  };
  const cases = [
    ['import', ['--input-file', file], 'import', invalid],
    ['export', ['--ids', '[17,"9223372036854775807"]', '--output-file', join(temp, 'output.json')]],
    ['import', ['--input-file', file]],
    ['list', []],
    ['detail', ['--id', '23']],
    ['pull', pullArgs, 'detail'],
    ['pull', pullArgs, 'pull'],
    ['result', ['--id', '23', '--request-id', requestId]],
    ['history', ['--id', '23']],
  ] as const;
  try {
    for (const [action, args, denied = action, failure = forbidden] of cases) {
      await t.test(`${action} receives ${failure.status} from ${denied}`, () => {
        const argv = ['node', 'ae-cli', '--host', host, 'analysis', 'ad-integration', action, '--project-id', '1', ...args];
        const capabilityUrl = `${host}/api/cli/analysis/v1/capabilities/analysis.ad_integration.${denied}/execute`;
        const code = `
          import assert from 'node:assert/strict';
          import { Command } from 'commander';
          import { registerCommands } from './src/framework/register.ts';
          import { baseCommands } from './src/commands/te-analysis/index.ts';

          let dispatched = false;
          globalThis.fetch = async (url, options = {}) => {
            if (new URL(String(url)).pathname === '/v1/ta/cli/token/renew') return new Response('{}', { status: 404 });
            assert.equal(dispatched, false, 'error must not retry the capability');
            if (String(url).endsWith('/input-files')) {
              return Response.json({ ok: true, data: { input_file_id: 'ifile_' + 'a'.repeat(32) } });
            }
            if (${denied === 'pull'} && String(url).endsWith('.detail/execute')) {
              return Response.json({ ok: true, data: { view_config: { regular: { limited_date_range: '0,90' } } } });
            }
            assert.equal(String(url), ${JSON.stringify(capabilityUrl)});
            assert.equal(options.method, 'POST');
            if (${action === 'export'}) {
              assert.deepEqual(JSON.parse(options.body).input, { project_id: 1, ids: ['17', '9223372036854775807'] });
            }
            assert.equal(new Headers(options.headers).get('cli-token'), process.env.AE_CLI_TOKEN);
            dispatched = true;
            const { status, error, meta } = ${JSON.stringify(failure)};
            return Response.json({ ok: false, error, meta }, { status });
          };
          const program = new Command().option('--host <host>').option('--dry-run').option('--yes');
          registerCommands(program, baseCommands);
          await program.parseAsync(${JSON.stringify(argv)});
        `;
        const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
          cwd: new URL('../', import.meta.url),
          env: {
            ...process.env,
            SANDBOX_RUNTIME_ROOT: temp,
            AE_CLI_TOKEN: token,
            AE_CLI_TOKEN_HOST: host,
            AE_CLI_NO_COMPAT_CHECK: '1',
          },
          encoding: 'utf8',
          input: '',
          timeout: 10_000,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 1, result.stderr);
        assert.equal(result.stdout, '');
        const errorStart = result.stderr.indexOf('{');
        assert.ok(errorStart >= 0, result.stderr);
        const output = JSON.parse(result.stderr.slice(errorStart));
        assert.equal(output.ok, false);
        assert.equal(output.error.type, failure.error.type, result.stderr);
        assert.equal(output.error.code, failure.error.code);
        assert.equal(output.error.message, failure.error.message);
        assert.equal(output.error.details, undefined);
        assert.deepEqual(output.meta, failure.meta);
      });
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
