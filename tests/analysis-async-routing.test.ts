import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';

const bin = fileURLToPath(new URL('../bin/ae-cli.js', import.meta.url));
const run = promisify(execFile);
const table = ['metadata', 'data-table', 'download', '--project-id', '7', '--data-table-id', '42'];
const tablePath = '/capabilities/metadata.data_table.download/execute';
const packagePath = '/capabilities/business_semantics.asset_package.export/execute';
const runPath = '/runs/run_test';
const downloadPath = runPath + '/artifacts/artifact_test/download';
const csv = 'key,label\nA,first\nB,second\n';

function semanticArchive(scope: string) {
  const manifest = { schema_version: '3.0', project_id: 7, asset_scope: scope };
  const headers = [
    'indexes/work-units', 'indexes/asset-directory', 'indexes/coverage-batches',
    'indexes/definition-families', 'indexes/governance-coverage',
    'catalog/published', 'catalog/active-candidates', 'catalog/rejected-candidates',
  ];
  const records = [
    { path: 'manifest.json', content: manifest },
    ...headers.map(name => ({ path: name + '.jsonl', content: { record_type: 'header' } })),
  ];
  return records.map(record => JSON.stringify(record) + '\n').join('');
}

// A fresh process is essential: importing te-analysis in the same process registers its route.
async function invoke(t: TestContext, args: string[], initial: 'running' | 'complete' | 'ids', env: NodeJS.ProcessEnv = {}) {
  const home = await mkdtemp(join(tmpdir(), 'ae-async-routing-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const calls: string[] = [];
  const archive = semanticArchive(args[1] === 'setup' ? 'certified' : 'governed');
  const ids = { run_id: 'run_test', artifact_id: 'artifact_test' };
  const complete = {
    ...ids, status: 'SUCCEEDED', artifact_status: 'COMPLETED',
    snapshot_hash: createHash('sha256').update(archive).digest('hex'),
  };
  const server = createServer((req, res) => {
    req.resume();
    const url = req.url!;
    const reply = (data: unknown) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, data }));
    };
    // Feature discovery still runs with --no-update-check and is separate from the export sequence.
    if (req.method === 'GET' && url === '/v1/ta/cli/config') {
      return reply({ versions: { clusterVersion: '6.1' }, features: { projectSemanticKbAutoDiscovery: false } });
    }
    if (url === '/v1/ta/cli/token/renew') return reply(true);
    calls.push(req.method + ' ' + url);
    if (url.endsWith(tablePath) || url.endsWith(packagePath)) {
      if (initial === 'ids') return reply(ids);
      return reply(initial === 'complete' ? complete : { ...ids, status: 'RUNNING', artifact_status: 'RUNNING' });
    }
    if (url.endsWith(runPath)) return reply(complete);
    if (url.endsWith(downloadPath)) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.end(args[0] === 'metadata' ? csv : gzipSync(archive));
      return;
    }
    if (url.includes('/capabilities/business_semantics.background.')) return reply({});
    if (url.endsWith('_context.list/execute')) return reply({ items: [], total: 0, complete: true });
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const host = 'http://127.0.0.1:' + address.port;
  const { stdout } = await run(process.execPath, [bin, '--no-update-check', '--host', host, ...args], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, AE_CLI_TOKEN: 'cli_routing_fixture', AE_CLI_TOKEN_HOST: host, ...env },
    timeout: 15_000,
  });
  const result = JSON.parse(stdout);
  assert.equal(result.ok, true);
  return { home, calls, data: result.data };
}

const base = '/api/cli/analysis/v1';
const inspect = 'GET ' + base + runPath;
const download = 'GET ' + base + downloadPath;

test('metadata without wait or output only submits the export', async t => {
  const { calls, data } = await invoke(t, table, 'running');
  assert.deepEqual(calls, ['POST ' + base + tablePath]);
  assert.equal(data.run_id, 'run_test');
});

for (const initial of ['running', 'complete'] as const) {
  test('metadata downloads a ' + initial + ' export without loading analysis commands', async t => {
    const { calls, home } = await invoke(t, [...table, '--output', 'result.csv'], initial);
    assert.deepEqual(calls, ['POST ' + base + tablePath, ...(initial === 'running' ? [inspect] : []), download]);
    assert.equal(await readFile(join(home, 'result.csv'), 'utf8'), csv);
  });
}

test('semantic asset export waits from IDs alone without downloading', async t => {
  const { calls, data } = await invoke(t, ['project-semantic', 'asset-package', 'export', '-p', '7', '--wait'], 'ids');
  assert.deepEqual(calls, ['POST ' + base + packagePath, inspect]);
  assert.equal(data.artifact_status, 'COMPLETED');
});

test('a completed semantic asset export downloads without an extra inspect', async t => {
  const { calls, home } = await invoke(t, ['project-semantic', 'asset-package', 'export', '-p', '7', '--output', 'assets'], 'complete');
  assert.deepEqual(calls, ['POST ' + base + packagePath, download]);
  assert.equal(JSON.parse(await readFile(join(home, 'assets/manifest.json'), 'utf8')).asset_scope, 'governed');
});

test('semantic setup polls, downloads and materializes the asset package', async t => {
  const { calls, home } = await invoke(t, ['project-semantic', 'setup', '--project-id', '7', '--output', 'setup'], 'running');
  assert.deepEqual(calls.slice(-3), ['POST ' + base + packagePath, inspect, download]);
  assert.equal(JSON.parse(await readFile(join(home, 'setup/setup.json'), 'utf8')).status, 'evidence_ready');
  assert.equal(JSON.parse(await readFile(join(home, 'setup/assets/manifest.json'), 'utf8')).project_id, 7);
});

test('an empty analysis override still selects the root gateway for polling and download', async t => {
  const { calls } = await invoke(t, [...table, '--output', 'result.csv'], 'running', {
    AE_CLI_CAPABILITY_GATEWAY_DOMAIN: 'shared',
    AE_CLI_CAPABILITY_GATEWAY_DOMAIN_ANALYSIS: '',
  });
  assert.deepEqual(calls, ['POST /api/cli/shared/v1' + tablePath, 'GET /api/cli/v1' + runPath, 'GET /api/cli/v1' + downloadPath]);
});
