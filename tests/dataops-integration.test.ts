/**
 * DataOps integration command tests.
 *
 * Run:
 *   npx tsx tests/dataops-integration.test.ts
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Command, RuntimeContext } from '../src/framework/types.js';
import { callDataopsApi, downloadDataopsApi } from '../src/commands/te-dataops/shared.js';
import { addDatasource } from '../src/commands/te-dataops/integration/add-datasource.js';
import { modifyDatasource } from '../src/commands/te-dataops/integration/modify-datasource.js';
import { getDatasourceDetail } from '../src/commands/te-dataops/integration/get-datasource-detail.js';
import { addSyncSolution } from '../src/commands/te-dataops/integration/add-sync-solution.js';
import { saveSyncSolution } from '../src/commands/te-dataops/integration/save-sync-solution.js';
import { getTableStructure } from '../src/commands/te-dataops/integration/get-table-structure.js';
import { listDatasourceTables } from '../src/commands/te-dataops/integration/list-datasource-tables.js';
import { getSqlQueryStatus } from '../src/commands/te-dataops/ide/get-sql-query-status.js';
import { getTaskInstanceDetail } from '../src/commands/te-dataops/operations/get-task-instance-detail.js';
import { clearCliToken, setCliTokenManual } from '../src/core/cli-token.js';
import { PermissionError } from '../src/core/errors.js';
import { loadCliToken, SecureStoreAuthError } from '../src/core/secure-store.js';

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

function sourceConfigDescription(command: Command): string {
  return command.flags.find((flag) => flag.name === 'sourceConfig')?.desc ?? '';
}

function sinkConfigDescription(command: Command): string {
  return command.flags.find((flag) => flag.name === 'sinkConfig')?.desc ?? '';
}

function ctx(
  values: Record<string, string>,
  hostUrl = 'http://example.test',
  token: () => Promise<string> = async () => '',
): RuntimeContext {
  return {
    str: (name) => values[name] ?? '',
    num: (name) => Number(values[name] ?? 0),
    optionalNum: (name) => values[name] === undefined || values[name] === '' ? undefined : Number(values[name]),
    bool: () => false,
    json: () => undefined,
    api: async () => undefined,
    querySql: async () => undefined,
    queryReportData: async () => undefined,
    token,
    host: () => hostUrl,
    mcpUrl: () => undefined,
    service: () => 'dataops_integration',
    out: () => undefined,
  };
}

type FetchHandler = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

function withSuccessfulCliTokenRenew(handler: FetchHandler): typeof fetch {
  return (async (url, init) => {
    if (String(url).includes('/v1/ta/cli/token/renew')) {
      return new Response(JSON.stringify({ return_code: 0 }), { status: 200 });
    }
    return handler(url, init);
  }) as typeof fetch;
}

console.log('dataops integration');

await test('datasource help uses production first on create, edit and detail', () => {
  for (const command of [addDatasource, modifyDatasource, getDatasourceDetail]) {
    assert.ok(command.description.includes('[PROD, DEV]'), command.command);
  }
  for (const command of [addDatasource, modifyDatasource]) {
    for (const name of ['envJsonList', 'sharedConfig']) {
      const flag = command.flags.find((item) => item.name === name);
      assert.ok(flag?.desc.includes('[PROD, DEV]'), `${command.command} --${name}`);
    }
  }
});

await test('ae-dataops documents the same environment order for both writes and masked detail', async () => {
  const skill = await readFile(new URL('../skills/ae-dataops/SKILL.md', import.meta.url), 'utf8');
  const reference = await readFile(new URL('../skills/ae-dataops/references/dataops-integration.md', import.meta.url), 'utf8');
  assert.ok(skill.split('\n').some((line) => line.includes('envJsonList') && line.includes('[PROD, DEV]')));
  for (const command of [addDatasource, modifyDatasource, getDatasourceDetail]) {
    assert.ok(reference.split('\n').some((line) => line.includes(command.command) && line.includes('[PROD, DEV]')),
      command.command);
  }
  assert.ok(!reference.includes('(DEV, PROD)'));
});

await test('datasource dry runs preserve independent, shared and legacy inputs without guessing the order', async () => {
  const prod = { database: 'prod_db' };
  const dev = { database: 'dev_db' };
  for (const items of [[prod, dev], [dev, prod], [prod]]) {
    const envJsonList = JSON.stringify(items);
    const sharedConfig = items.length === 1;
    const input = ctx({ spaceCode: 'demo', componentName: 'MySQL', dataSourceName: 'demo', envJsonList });
    const add = await addDatasource.dryRun?.({ ...input, bool: () => sharedConfig });
    assert.equal(add?.body?.sharedConfig, sharedConfig);
    assert.equal(add?.body?.envJsonList, envJsonList);
    const edit = spawnSync(process.execPath, [
      '--import', 'tsx', 'src/index.ts', '--no-update-check', '--dry-run',
      'dataops_integration', '+modify_datasource', '--host', 'https://example.test',
      '--spaceCode', 'demo', '--dataSourceName', 'demo', '--sharedConfig', String(sharedConfig), '--envJsonList', envJsonList,
    ], { encoding: 'utf8' });
    assert.equal(edit.status, 0, edit.stderr);
    const body = JSON.parse(edit.stdout).data.body;
    assert.equal(body.sharedConfig, sharedConfig);
    assert.equal(body.envJsonList, envJsonList);
  }
});

await test('remark-only edit omits connection fields and detail keeps the existing flag spelling', async () => {
  const input = { spaceCode: 'demo', dataSourceName: 'demo', dataSourceRemark: 'updated' };
  const edit = await modifyDatasource.dryRun?.(ctx(input));
  assert.deepEqual(edit?.body, input);
  const detail = await getDatasourceDetail.dryRun?.(ctx({ spaceCode: 'demo', datasourceName: 'demo' }));
  assert.deepEqual(detail?.params, { spaceCode: 'demo', dataSourceName: 'demo' });
});

for (const database of [undefined, '']) {
  await test(`list_datasource_tables sends no database when the flag is ${database === undefined ? 'absent' : 'empty'}`, () => {
    const result = spawnSync(process.execPath, [
      '--import', 'tsx', 'src/index.ts', '--no-update-check', '--dry-run',
      'dataops_integration', '+list_datasource_tables', '--host', 'https://example.test',
      '--spaceCode', 'demo', '--datasourceId', 'ds1',
      ...(database === undefined ? [] : ['--database', database]),
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const { data } = JSON.parse(result.stdout);
    assert.equal(data.method, 'GET');
    assert.deepEqual(data.params, { spaceCode: 'demo', datasourceId: 'ds1' });
    assert.equal(new URL(data.url).searchParams.has('database'), false);
  });
}

await test('list_datasource_tables preserves database, catalog, env and required identifiers', () => {
  const values = { spaceCode: 'demo', datasourceId: 'ds1', database: 'sales db', catalog: 'main', env: 'PROD' };
  const request = listDatasourceTables.dryRun?.(ctx(values));
  assert.deepEqual(request?.params, values);
  const required = listDatasourceTables.flags.filter((flag) => flag.required).map((flag) => flag.name);
  assert.deepEqual(required, ['spaceCode', 'datasourceId']);
});

await test('get_table_structure exposes catalog flag', () => {
  assert.ok(getTableStructure.flags.some((flag) => flag.name === 'catalog'));
});

await test('add_sync_solution does not expose confirmed flag', () => {
  assert.ok(!addSyncSolution.flags.some((flag) => flag.name === 'confirmed'));
});

await test('save_sync_solution allows omitted syncName', () => {
  const syncName = saveSyncSolution.flags.find((flag) => flag.name === 'syncName');

  assert.equal(syncName?.required, false);
  assert.equal(syncName?.desc, 'Ignored on update; the current name is preserved');
});

await test('dataops integration skill allows omitted syncName on save', async () => {
  const [skill, reference] = await Promise.all([
    readFile(new URL('../skills/ae-dataops/SKILL.md', import.meta.url), 'utf8'),
    readFile(new URL('../skills/ae-dataops/references/dataops-integration.md', import.meta.url), 'utf8'),
  ]);

  assert.match(skill, /save_sync_solution.*syncName.*accepted for compatibility but ignored/s);
  assert.match(reference, /save_sync_solution.*--syncId` `--sourceConfig` `--sinkConfig` `\[--syncName\]`/s);
  assert.match(reference, /syncName.*accepted for compatibility but ignored/);
});

await test('dataops integration skill distinguishes MySQL splitColumn from shardingKey', async () => {
  const [skill, reference] = await Promise.all([
    readFile(new URL('../skills/ae-dataops/SKILL.md', import.meta.url), 'utf8'),
    readFile(new URL('../skills/ae-dataops/references/dataops-integration.md', import.meta.url), 'utf8'),
  ]);

  for (const document of [skill, reference]) {
    assert.match(document, /`sourceConfig\.splitColumn`/);
    assert.match(document, /`fieldsMapping\.shardingKey` is column metadata and must not be used for it/);
  }
});

await test('save_sync_solution dry-run omits optional syncName', () => {
  const dryRun = saveSyncSolution.dryRun?.(ctx({
    spaceCode: 'default',
    syncId: 'sync-1',
    sourceConfig: '{"component":"MySQL"}',
    sinkConfig: '{"component":"te_etl"}',
  }));

  assert.ok(!('syncName' in (dryRun?.body ?? {})));
});

await test('sync solution commands keep source config descriptions concise', () => {
  assert.equal(
    sourceConfigDescription(addSyncSolution),
    'Source configuration JSON. Include component and follow the source-specific template in the ae-dataops integration skill',
  );
  assert.equal(
    sourceConfigDescription(saveSyncSolution),
    'Complete source configuration JSON. Include component and follow the source-specific template in the ae-dataops integration skill',
  );
});

await test('sync solution commands keep sink config descriptions concise', () => {
  assert.equal(
    sinkConfigDescription(addSyncSolution),
    'Sink configuration JSON. Include component and follow the sink-specific template in the ae-dataops integration skill',
  );
  assert.equal(
    sinkConfigDescription(saveSyncSolution),
    'Complete sink configuration JSON. Include component and follow the sink-specific template in the ae-dataops integration skill',
  );
});

await test('dataops integration reference contains all MySQL source templates', async () => {
  const reference = await readFile(
    new URL('../skills/ae-dataops/references/dataops-integration.md', import.meta.url),
    'utf8',
  );
  const template = (title: string): string => {
    const start = reference.indexOf(`### ${title}`);
    const end = reference.indexOf('### ', start + 1);
    return reference.slice(start, end === -1 ? reference.length : end);
  };
  const assertCommonFields = (source: string): void => {
    assert.match(source, /"component": "MySQL"/);
    assert.match(source, /"datasourceId": "ds-id"/);
    assert.match(source, /"batchSize": 1000/);
  };
  const tableWithoutFilter = template('MySQL table source without filter');
  const tableWithSplitColumn = template('MySQL table source with splitColumn');
  const tableWithWhereCondition = template('MySQL table source with whereCondition');
  const customQuery = template('MySQL custom query source');

  for (const tableTemplate of [tableWithoutFilter, tableWithSplitColumn, tableWithWhereCondition]) {
    assertCommonFields(tableTemplate);
    assert.match(tableTemplate, /"database": "demo"/);
    assert.match(tableTemplate, /"tablePath": "orders"/);
    assert.doesNotMatch(tableTemplate, /"query"/);
  }
  assert.doesNotMatch(tableWithoutFilter, /"whereCondition"/);
  assert.match(tableWithSplitColumn, /"splitColumn": "id"/);
  assert.match(tableWithWhereCondition, /"whereCondition": "WHERE created_at >= '2026-07-01'"/);
  assertCommonFields(customQuery);
  assert.match(customQuery, /"query": "SELECT id, amount FROM orders"/);
  assert.doesNotMatch(customQuery, /"database"|"tablePath"|"splitColumn"|"whereCondition"/);
  assert.match(reference, /readType.*1=table.*2=query/s);
  assert.match(reference, /hasCondition.*0=off.*1=on/s);
  assert.match(reference, /hasCondition=1.*non-empty `whereCondition`/s);
});

await test('dataops integration reference contains the MySQL sink target contract', async () => {
  const reference = await readFile(
    new URL('../skills/ae-dataops/references/dataops-integration.md', import.meta.url),
    'utf8',
  );
  const start = reference.indexOf('### MySQL sink target');
  const end = reference.indexOf('### ', start + 1);
  const mysqlTarget = reference.slice(start, end === -1 ? reference.length : end);

  assert.match(mysqlTarget, /"component": "MySQL"/);
  assert.match(mysqlTarget, /"datasourceId": "ds-id"/);
  assert.match(mysqlTarget, /"database": "demo"/);
  assert.match(mysqlTarget, /"tablePath": "orders"/);
  assert.match(mysqlTarget, /"dataSaveMode": 2/);
  assert.match(mysqlTarget, /"batchSize": 1000/);
  assert.match(mysqlTarget, /dataSaveMode.*JSON integer.*1=append.*2=overwrite.*3=upsert/s);
  assert.match(mysqlTarget, /default `2`/);
  assert.match(mysqlTarget, /batchSize.*JSON integer.*1000.*10000/s);
  assert.match(mysqlTarget, /default `1000`/);
  assert.match(mysqlTarget, /must not contain a\s+`query` key/);
  assert.doesNotMatch(mysqlTarget, /"query"/);
});

await test('add_sync_solution dry-run omits confirmed', () => {
  const dryRun = addSyncSolution.dryRun?.(ctx({
    spaceCode: 'cli',
    syncName: 'sync1',
    srcComponent: 'te_etl',
    srcDatasourceId: 'te_etl@TASK_ENGINE_TRINO',
    sinkComponent: 'ClickHouse',
    sinkDatasourceId: 'ds1',
    sourceConfig: '{"tableType":0}',
    sinkConfig: '{"database":"default"}',
  }));

  assert.ok(!('confirmed' in (dryRun?.body ?? {})));
});

await test('get_table_structure dry-run includes catalog query param', () => {
  const dryRun = getTableStructure.dryRun?.(ctx({
    spaceCode: 'cli',
    datasourceId: 'ds1',
    catalog: 'sxy_catalog',
    database: 'sxy_db',
    tablePath: 'm_user_day_serial_3',
    env: 'DEV',
  }));

  assert.equal(dryRun?.params.catalog, 'sxy_catalog');
  assert.match(dryRun?.url ?? '', /catalog=sxy_catalog/);
  assert.ok((dryRun?.url ?? '').includes('/api/cli/dataops/v1/gaia/integration/table-structure'));
});

await test('get_task_instance_detail dry-run includes taskInstanceId query param', () => {
  const dryRun = getTaskInstanceDetail.dryRun?.(ctx({
    spaceCode: 'jd_test',
    flowCode: '5051715320000',
    flowInstanceId: '434091',
    taskInstanceId: '123456',
  }));

  assert.ok(getTaskInstanceDetail.flags.some((flag) => flag.name === 'taskInstanceId'));
  assert.equal(dryRun?.params.taskInstanceId, 123456);
  assert.match(dryRun?.url ?? '', /taskInstanceId=123456/);
});

await test('callDataopsApi sends cli-token header without Authorization', async () => {
  const host = 'https://test-dataops-header.internal';
  clearCliToken(host);
  setCliTokenManual('cli-dataops-token', host);

  let capturedHeaders: Record<string, string> = {};
  const prevFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (_url, init) => {
    capturedHeaders = init?.headers as Record<string, string>;
    return new Response(JSON.stringify({ returnCode: 0, data: [{ spaceCode: 'demo' }] }), { status: 200 });
  });

  try {
    await callDataopsApi(ctx({}, host), 'repo_list_spaces');
    assert.equal(capturedHeaders['cli-token'], 'cli-dataops-token');
    assert.equal(capturedHeaders.Authorization, undefined);
  } finally {
    globalThis.fetch = prevFetch;
    clearCliToken(host);
  }
});

await test('callDataopsApi treats 403 as PermissionError without retry', async () => {
  const host = 'https://test-dataops-403.internal';
  clearCliToken(host);
  setCliTokenManual('cli-denied-token', host);

  let callCount = 0;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async () => {
    callCount++;
    return new Response(JSON.stringify({ message: 'no permission for this space' }), { status: 403 });
  });

  try {
    await assert.rejects(
      () => callDataopsApi(ctx({}, host), 'repo_list_spaces'),
      (err: Error) => err instanceof PermissionError && /no permission/.test(err.message),
    );
    assert.equal(callCount, 1);
  } finally {
    globalThis.fetch = prevFetch;
    clearCliToken(host);
  }
});

await test('callDataopsApi treats Gaia NO_AUTH return_code -10 as PermissionError without retry', async () => {
  const { looksLikeAuthFailure } = await import('../src/framework/runner.js');
  const host = 'https://test-dataops-no-auth.internal';
  clearCliToken(host);
  setCliTokenManual('cli-valid-lowpriv-token', host);

  for (const payload of [
    { return_code: -10, return_message: 'Unauthorized operation, please contact the administrator' },
    { returnCode: -10, returnMessage: 'Unauthorized operation, please contact the administrator' },
  ]) {
    let callCount = 0;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = withSuccessfulCliTokenRenew(async () => {
      callCount++;
      return new Response(JSON.stringify(payload), { status: 200 });
    });

    try {
      await assert.rejects(
        () => callDataopsApi(ctx({}, host), 'flow_list_python_versions', { spaceCode: 'cli' }),
        (err: unknown) => (
          err instanceof PermissionError
          && err.code === '-10'
          && err.message.includes('Unauthorized operation, please contact the administrator (code: -10)')
          && Boolean(err.hint && !err.hint.includes('ae-cli auth login'))
        ),
      );
      assert.equal(callCount, 1);
    } finally {
      globalThis.fetch = prevFetch;
    }
  }

  // Ensure -1001 INVALID_SESSION stays auth-classified rather than PermissionError
  const prevFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async () => new Response(
    JSON.stringify({ return_code: -1001, return_message: 'Session invalid' }),
    { status: 200 },
  ));
  try {
    await assert.rejects(
      () => callDataopsApi(ctx({}, host), 'flow_list_python_versions', { spaceCode: 'cli' }),
      (err: unknown) => (
        err instanceof Error
        && !(err instanceof PermissionError)
        && looksLikeAuthFailure(err.message)
      ),
    );
  } finally {
    globalThis.fetch = prevFetch;
    clearCliToken(host);
  }
});

await test('callDataopsApi preserves cli-token and does not retry on 401', async () => {
  const host = 'https://test-dataops-401.internal';
  clearCliToken(host);
  setCliTokenManual('stale-dataops-token', host);

  let apiCallCount = 0;
  const seenTokens: string[] = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (url, init) => {
    assert.ok(!String(url).includes('/v1/ta/cli/token/generate'));
    apiCallCount++;
    seenTokens.push(((init?.headers as Record<string, string>) ?? {})['cli-token'] ?? '');
    return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
  });

  try {
    await assert.rejects(
      () => callDataopsApi(ctx({}, host), 'repo_list_spaces'),
      SecureStoreAuthError,
    );
    assert.equal(apiCallCount, 1);
    assert.deepEqual(seenTokens, ['stale-dataops-token']);
    assert.equal(loadCliToken(host), 'stale-dataops-token');
  } finally {
    globalThis.fetch = prevFetch;
    clearCliToken(host);
  }
});

await test('get_sql_query_status streams the download with cli-token', async () => {
  const host = 'https://test-dataops-download.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-'));
  const targetFile = join(targetDir, 'result.zip');
  const targetArg = relative(process.cwd(), targetFile);
  const chunks = [Buffer.from('zip-'), Buffer.from('result')];
  const expected = Buffer.concat(chunks);
  await writeFile(targetFile, 'old-result');
  clearCliToken(host);
  setCliTokenManual('cli-download-token', host);

  let accessTokenCalls = 0;
  let arrayBufferCalls = 0;
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
  let execution: Promise<unknown> | undefined;
  const requestUrls: string[] = [];
  const requestHeaders: Record<string, string>[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (url, init) => {
    requestUrls.push(String(url));
    requestHeaders.push((init?.headers as Record<string, string>) ?? {});
    if (String(url).includes('/sql-query-status')) {
      return new Response(JSON.stringify({
        returnCode: 0,
        data: {
          downloadStatus: 'SUCCESS',
          downloadParams: { spaceCode: 'test_ly', taskId: 40 },
        },
      }), { status: 200 });
    }
    const response = new Response(new ReadableStream({
      start(controller) {
        streamController = controller;
        controller.enqueue(chunks[0]);
      },
    }), { status: 200 });
    Object.defineProperty(response, 'arrayBuffer', {
      value: async () => {
        arrayBufferCalls++;
        throw new Error('download must not use arrayBuffer');
      },
    });
    return response;
  });

  try {
    execution = getSqlQueryStatus.execute(ctx({
      spaceCode: 'test_ly',
      downloadTaskId: '40',
      downloadTo: targetArg,
    }, host, async () => {
      accessTokenCalls++;
      throw new Error('access token must not be requested');
    }));

    let partialFile: string | undefined;
    for (let i = 0; i < 100 && !partialFile; i++) {
      const names = (await readdir(targetDir)).filter((name) => name.includes('.part-'));
      if (names.length === 1
        && (await readFile(join(targetDir, names[0]))).equals(chunks[0])) {
        partialFile = names[0];
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(partialFile, 'first response chunk should be written before the stream completes');
    assert.equal((await readFile(targetFile)).toString(), 'old-result');

    streamController?.enqueue(chunks[1]);
    streamController?.close();
    streamController = undefined;
    const result = await execution;

    assert.equal(accessTokenCalls, 0);
    assert.equal(arrayBufferCalls, 0);
    assert.equal((result as any).localFile, targetFile);
    assert.deepEqual(await readFile(targetFile), expected);
    assert.match(requestUrls[1], /\/api\/cli\/dataops\/v1\/gaia\/ide\/sql-query-download/);
    assert.match(requestUrls[1], /spaceCode=test_ly/);
    assert.match(requestUrls[1], /taskId=40/);
    assert.equal(requestHeaders[1]['cli-token'], 'cli-download-token');
    assert.equal(requestHeaders[1]['X-Source'], 'ae-cli');
    assert.equal(requestHeaders[1].Accept, '*/*');
    assert.equal(requestHeaders[1].Authorization, undefined);
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    streamController?.error(new Error('test cleanup'));
    await execution?.catch(() => undefined);
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('get_sql_query_status keeps the existing target when the stream fails', async () => {
  const host = 'https://test-dataops-download-failure.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-failure-'));
  const targetFile = join(targetDir, 'result.zip');
  const existing = Buffer.from('existing-result');
  await writeFile(targetFile, existing);
  clearCliToken(host);
  setCliTokenManual('cli-download-token', host);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (url) => {
    if (String(url).includes('/sql-query-status')) {
      return new Response(JSON.stringify({
        returnCode: 0,
        data: {
          downloadStatus: 'SUCCESS',
          downloadParams: { spaceCode: 'test_ly', taskId: 40 },
        },
      }), { status: 200 });
    }
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from('partial'));
        controller.error(new Error('download stream failed'));
      },
    }), { status: 200 });
  });

  try {
    await assert.rejects(
      () => getSqlQueryStatus.execute(ctx({
        spaceCode: 'test_ly',
        downloadTaskId: '40',
        downloadTo: targetFile,
      }, host)),
      /download stream failed/,
    );
    assert.deepEqual(await readFile(targetFile), existing);
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('get_sql_query_status keeps the existing target when the response has no body', async () => {
  const host = 'https://test-dataops-download-empty.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-empty-'));
  const targetFile = join(targetDir, 'result.zip');
  const existing = Buffer.from('existing-result');
  await writeFile(targetFile, existing);
  clearCliToken(host);
  setCliTokenManual('cli-download-token', host);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (url) => {
    if (String(url).includes('/sql-query-status')) {
      return new Response(JSON.stringify({
        returnCode: 0,
        data: {
          downloadStatus: 'SUCCESS',
          downloadParams: { spaceCode: 'test_ly', taskId: 40 },
        },
      }), { status: 200 });
    }
    return new Response(null, { status: 200 });
  });

  try {
    await assert.rejects(
      () => getSqlQueryStatus.execute(ctx({
        spaceCode: 'test_ly',
        downloadTaskId: '40',
        downloadTo: targetFile,
      }, host)),
      /no body/,
    );
    assert.deepEqual(await readFile(targetFile), existing);
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('downloadDataopsApi preserves cli-token and target on 401 without retry', async () => {
  const host = 'https://test-dataops-download-401.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-401-'));
  const targetFile = join(targetDir, 'result.zip');
  clearCliToken(host);
  setCliTokenManual('stale-download-token', host);

  let downloadCalls = 0;
  const seenTokens: string[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async (url, init) => {
    assert.ok(!String(url).includes('/v1/ta/cli/token/generate'));
    downloadCalls++;
    seenTokens.push(((init?.headers as Record<string, string>) ?? {})['cli-token'] ?? '');
    return new Response('Unauthorized', { status: 401 });
  });

  try {
    await assert.rejects(
      () => downloadDataopsApi(ctx({}, host), '/download', {}, targetFile),
      SecureStoreAuthError,
    );
    assert.equal(downloadCalls, 1);
    assert.deepEqual(seenTokens, ['stale-download-token']);
    await assert.rejects(() => readFile(targetFile), /ENOENT/);
    assert.equal(loadCliToken(host), 'stale-download-token');
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('downloadDataopsApi treats 403 as PermissionError without replacing the target', async () => {
  const host = 'https://test-dataops-download-403.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-403-'));
  const targetFile = join(targetDir, 'result.zip');
  const existing = Buffer.from('existing-result');
  await writeFile(targetFile, existing);
  clearCliToken(host);
  setCliTokenManual('denied-download-token', host);

  let callCount = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async () => {
    callCount++;
    return new Response(JSON.stringify({ message: 'no permission for this download' }), { status: 403 });
  });

  try {
    await assert.rejects(
      () => downloadDataopsApi(ctx({}, host), '/download', {}, targetFile),
      (error: Error) => error instanceof PermissionError && /no permission/.test(error.message),
    );
    assert.equal(callCount, 1);
    assert.deepEqual(await readFile(targetFile), existing);
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('downloadDataopsApi preserves the HTTP error and existing target on 500', async () => {
  const host = 'https://test-dataops-download-500.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-500-'));
  const targetFile = join(targetDir, 'result.zip');
  const existing = Buffer.from('existing-result');
  await writeFile(targetFile, existing);
  clearCliToken(host);
  setCliTokenManual('failed-download-token', host);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async () => new Response(
    JSON.stringify({ message: 'download failed' }),
    { status: 500, statusText: 'Internal Server Error' },
  ));

  try {
    await assert.rejects(
      () => downloadDataopsApi(ctx({}, host), '/download', {}, targetFile),
      /download failed/,
    );
    assert.deepEqual(await readFile(targetFile), existing);
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

await test('downloadDataopsApi removes the partial file when publishing the target fails', async () => {
  const host = 'https://test-dataops-download-publish-failure.internal';
  const targetDir = await mkdtemp(join(tmpdir(), 'ae-cli-dataops-download-publish-failure-'));
  const targetPath = await mkdtemp(join(targetDir, 'result.zip-'));
  const sentinel = join(targetPath, 'sentinel');
  await writeFile(sentinel, 'keep-me');
  clearCliToken(host);
  setCliTokenManual('publish-failure-token', host);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = withSuccessfulCliTokenRenew(async () => new Response('zip-result', { status: 200 }));

  try {
    await assert.rejects(
      () => downloadDataopsApi(ctx({}, host), '/download', {}, targetPath),
    );
    assert.equal((await readFile(sentinel)).toString(), 'keep-me');
    assert.deepEqual((await readdir(targetDir)).filter((name) => name.includes('.part-')), []);
  } finally {
    globalThis.fetch = previousFetch;
    clearCliToken(host);
    await rm(targetDir, { recursive: true, force: true });
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
