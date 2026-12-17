import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readPageRequest } from '../src/commands/workspace/page/shared.ts';
import { workspacePageCommands } from '../src/commands/workspace/page/index.ts';
import {
  executeReadPageEvidence,
  READ_EVIDENCE_ATTEMPT_TIMEOUT_MS,
  READ_EVIDENCE_TOTAL_BUDGET_MS,
} from '../src/commands/workspace/page/query-evidence.ts';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const run = promisify(execFile);
const pkgRoot = fileURLToPath(new URL('../', import.meta.url));
const example = fileURLToPath(
  new URL('../skills/ae-page-builder/examples/read-evidence-warehouse.json', import.meta.url),
);
const evidenceId = 'ev1_' + 'f'.repeat(24) + '_' + '2'.repeat(16) + '_' + 'Q'.repeat(43);
const cli = ['--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'read-evidence'];

test('read-evidence is a registered read with protected output formatting and 65s/180s budgets', () => {
  const cmd = workspacePageCommands.find((c) => c.command === 'read-evidence');
  assert.equal(cmd?.risk, 'read');
  assert.equal(cmd?.sensitiveOutput, true);
  assert.ok(cmd?.flags.find((f) => f.name === 'query' && f.sensitive));
  assert.ok(cmd?.flags.find((f) => f.name === 'query-json' && f.sensitive));
  assert.equal(READ_EVIDENCE_ATTEMPT_TIMEOUT_MS, 65_000);
  assert.equal(READ_EVIDENCE_TOTAL_BUDGET_MS, 180_000);
});

test('the installed example runs through the real CLI parser, sends a stable requestId, and reads the exact endpoint', async (t) => {
  const query = JSON.parse(readFileSync(example, 'utf8'));
  assert.equal(query.mapping.datasetId, query.dataset.id);
  assert.ok(query.dataset.columns.length);
  assert.equal(query.mapping.kind, 'warehouse-sql');
  assert.equal(query.fresh, true);
  const calls: { method: string; path: string; body: any }[] = [];
  let denied = false;
  const result = {
    dataset: { ...query.dataset, rows: [{ id: 'r', values: { checked_on: '2026-11-01' } }] },
    source: {
      kind: 'query', id: 's', queryId: evidenceId, datasetIds: [query.dataset.id],
      reading: { complete: true, readAt: '2026-11-01T00:00:00.000Z', watermark: null, rows: 1 },
    },
    readAt: '2026-11-01T00:00:00.000Z',
    watermark: null,
    complete: true,
    used: 'read',
    requestFingerprint: 'test-fingerprint',
    reuseProof: 'fixture-proof-for-reuse'.padEnd(43, 'A'),
  };
  const testServer = createServer(async (req, res) => {
    const body = [];
    for await (const c of req) body.push(c);
    const url = new URL(req.url!, 'http://localhost'),
      path = url.pathname;
    const parsed = body.length ? JSON.parse(Buffer.concat(body).toString()) : null;
    calls.push({ method: req.method!, path: path + url.search, body: parsed });
    res.setHeader('Content-Type', 'application/json');
    if (path === '/v1/ta/cli/config') {
      res.end(JSON.stringify({ versions: {}, businesses: {} }));
      return;
    }
    if (path === '/v1/ta/cli/token/renew') {
      res.end(JSON.stringify({ return_code: 0 }));
      return;
    }
    if (path === '/agent/api/cli/workspace/v1/target') {
      res.end(
        JSON.stringify({
          ok: true,
          data: { agentSpaceId: 'requested', spaceType: 'shared', role: 'MEMBER' },
        }),
      );
      return;
    }
    if (path === '/agent/api/cli/workspace/v1/agent-spaces/requested/pages/read-evidence') {
      res.statusCode = denied ? 403 : 200;
      res.end(
        JSON.stringify(
          denied
            ? {
                ok: false,
                error: { type: 'permission', code: 'PAGE_EVIDENCE_FORBIDDEN', message: 'Source read denied' },
              }
            : { ok: true, data: parsed.reuseOnly ? { ...result, used: 'existing' } : result },
        ),
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => testServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => testServer.close(() => resolve())));
  const addr = testServer.address();
  assert.ok(addr && typeof addr === 'object');
  const host = 'http://127.0.0.1:' + addr.port;
  const home = mkdtempSync(join(tmpdir(), 'ae-query-evidence-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const privatePath = join(home, 'private_query_path_fixture.json');
  copyFileSync(example, privatePath);
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    AE_CLI_TOKEN: 'cli_local_fixture_only',
    AE_CLI_TOKEN_HOST: host,
    TE_CLAUDE_BASE_PATH: '/agent',
    TE_AGENT_CONVERSATION_ID: '',
    TE_AGENT_SPACE_ID: '',
  };
  const invoke = (args: string[]) =>
    run(process.execPath, [...cli, ...args], { cwd: pkgRoot, env, timeout: 60000 });
  const help = await invoke(['--help']);
  assert.match(help.stdout, /--query/);
  assert.match(help.stdout, /--workspace-id/);
  assert.match(help.stdout, /--space/);
  const args = ['--workspace-id', 'requested', '--host', host, '--query', '@' + privatePath];
  const plan = await invoke([...args, '--dry-run']);
  assert.match(plan.stdout, /read-evidence/);
  assert.match(plan.stdout, /checked_on/);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path]),
    [],
    'Dry-run must perform no workspace or upstream reads',
  );
  await assert.rejects(
    invoke([...args, '--dry-run', '--jq', '.body.mapping.sql | error']),
    (error: { code?: number; stdout?: string; stderr?: string }) => {
      assert.equal(error.code, 1);
      assert.doesNotMatch((error.stdout ?? '') + (error.stderr ?? ''), /checked_on|current_date/);
      assert.equal(calls.length, 0);
      return true;
    },
  );
  const live = await invoke(args);
  const output = JSON.parse(live.stdout);
  assert.deepEqual(output.data, result);
  const network = calls.filter((c) => c.path.startsWith('/agent/api/cli/workspace/'));
  assert.equal(network.length, 2);
  assert.deepEqual(network[0], {
    method: 'GET',
    path: '/agent/api/cli/workspace/v1/target?agentSpaceId=requested',
    body: null,
  });
  assert.equal(network[1].method, 'POST');
  assert.equal(network[1].path, '/agent/api/cli/workspace/v1/agent-spaces/requested/pages/read-evidence');
  assert.match(String(network[1].body?.requestId ?? ''), /^[A-Za-z0-9_-]{1,96}$/);
  const { requestId: _sentId, ...restSentBody } = network[1].body;
  assert.deepEqual(restSentBody, query);
  const inlineArgs = ['--workspace-id', 'requested', '--host', host, '--query-json', JSON.stringify(query)];
  await invoke(inlineArgs);
  const last = calls.filter((call) => call.path.endsWith('/read-evidence')).at(-1)!;
  const { requestId: inlineId, ...inlineBody } = last.body;
  assert.ok(inlineId && inlineId !== _sentId);
  assert.deepEqual(inlineBody, query);
  const { dataset, source, readAt, watermark, reuseProof } = result;
  const reuse = { dataset, source, readAt, watermark, reuseProof };
  const replay = (receipt: typeof reuse) => invoke([
    ...inlineArgs.slice(0, -1),
    JSON.stringify({ mapping: query.mapping, dataset: query.dataset, reuse: receipt }),
  ]);
  const count = calls.length;
  assert.deepEqual(JSON.parse((await replay(reuse)).stdout).data, { ...result, used: 'existing' });
  const changed = structuredClone(reuse);
  changed.dataset.rows[0].values.checked_on = '2026-11-02';
  await assert.rejects(replay(changed), (error: { stderr?: string }) => {
    assert.match(error.stderr ?? '', /verify the original receipt/);
    return true;
  });
  const replays = calls.slice(count).filter((item) => item.path.endsWith('/read-evidence'));
  assert.equal(replays.length, 2);
  assert.ok(replays.every(({ body }) => body.reuseOnly === true && !body.fresh && !body.requestId));
  const previous = calls.length;
  await assert.rejects(invoke([...inlineArgs, '--query', '@' + privatePath]));
  // The CLI may load the normal startup config. A conflicting input must never read any workspace.
  for (const call of calls.slice(previous)) assert.equal(call.path, '/v1/ta/cli/config');

  await assert.rejects(
    invoke([...args, '--jq', '.source.queryId | error']),
    (error: { code?: number; stderr?: string; stdout?: string }) => {
      assert.equal(error.code, 1);
      const diagnostic = JSON.parse(error.stdout ?? '{}');
      assert.equal(diagnostic.error.code, 'OUTPUT_PROJECTION_FAILED');
      assert.doesNotMatch(diagnostic.error.hint, /read-text|--out/);
      assert.doesNotMatch((error.stderr ?? '') + (error.stdout ?? ''), /fixture-proof|ev1_|checked_on/);
      return true;
    },
  );
  denied = true;
  const before = calls.length;
  await assert.rejects(invoke(args), (error: { code?: number; stderr?: string }) => {
    assert.ok(error.code);
    assert.match(error.stderr ?? '', /PAGE_EVIDENCE_FORBIDDEN|Source read denied/);
    assert.doesNotMatch(error.stderr ?? '', /fixture-proof|ev1_/);
    return true;
  });
  assert.equal(
    calls.slice(before).filter((c) => c.method === 'POST' && c.path.endsWith('/read-evidence')).length,
    1,
  );
  await assert.rejects(
    invoke([
      '--workspace-id',
      'requested',
      '--host',
      host,
      '--dry-run',
      '--query',
      '{"marker":"private_inline_query_fixture"}',
    ]),
  );
  const dir = join(home, '.ae-cli', 'log');
  const logs = readdirSync(dir)
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');
  assert.match(logs, /read-evidence/);
  assert.doesNotMatch(
    logs,
    /private_query_path_fixture|private_inline_query_fixture|fixture-proof-for-reuse/,
  );
});

test('executeReadPageEvidence reconnects with stable requestId on timeout and polls HTTP 202 running responses up to budget', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ae-read-evidence-poll-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const queryFile = join(dir, 'query.json');
  writeFileSync(queryFile, readFileSync(example, 'utf8'));

  let attempt = 0;
  const seenRequestIds: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const url = new URL(req.url!, 'http://localhost');
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/v1/ta/cli/token/renew') {
      res.end(JSON.stringify({ return_code: 0 }));
      return;
    }
    if (url.pathname === '/agent/api/cli/workspace/v1/target') {
      res.end(JSON.stringify({ ok: true, data: { agentSpaceId: 'space-poll', spaceType: 'shared', role: 'MEMBER' } }));
      return;
    }
    if (url.pathname === '/agent/api/cli/workspace/v1/agent-spaces/space-poll/pages/read-evidence') {
      attempt += 1;
      const body = JSON.parse(Buffer.concat(chunks).toString());
      seenRequestIds.push(body.requestId);
      if (attempt === 1) {
        // Simulate first request exceeding per-attempt timeout
        await new Promise((r) => setTimeout(r, 120));
        res.statusCode = 202;
        res.end(JSON.stringify({ ok: true, data: { state: 'running', retryAfterMs: 60 } }));
        return;
      }
      if (attempt === 2) {
        res.statusCode = 202;
        res.end(JSON.stringify({ ok: true, data: { requestId: body.requestId, state: 'running', retryAfterMs: 60 } }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, data: {
        requestId: body.requestId, operation: 'recovered', used: 'existing', complete: true,
        dataset: { ...body.dataset, rows: [] },
        source: {
          kind: 'query', id: 's', queryId: evidenceId, datasetIds: [body.dataset.id],
          reading: { complete: true, readAt: '2026-11-01T00:00:00.000Z', watermark: null, rows: 0 },
        },
      } }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const prevToken = process.env.AE_CLI_TOKEN;
  const prevHost = process.env.AE_CLI_TOKEN_HOST;
  const prevBase = process.env.TE_CLAUDE_BASE_PATH;
  process.env.AE_CLI_TOKEN = 'cli_poll_test_token';
  process.env.AE_CLI_TOKEN_HOST = host;
  process.env.TE_CLAUDE_BASE_PATH = '/agent';
  clearCliToken(host);
  try {
    const waits: number[] = [];
    const makeCtx = (): RuntimeContext => ({
      str: (k) => (k === 'query' ? '@' + queryFile : k === 'space' ? 'space-poll' : ''),
      bool: () => false,
      num: () => 0,
      has: (k) => k === 'query' || k === 'space',
      host: () => host,
    } as RuntimeContext);

    const recovered = await executeReadPageEvidence(makeCtx(), {
      attemptTimeoutMs: 50,
      totalBudgetMs: 5_000,
      wait: async (ms) => { waits.push(ms); },
    });
    assert.equal(recovered.operation, 'recovered');
    assert.equal(recovered.used, 'existing');
    assert.equal(recovered.requestId, seenRequestIds[0]);
    assert.equal(seenRequestIds.length, 3);
    assert.equal(new Set(seenRequestIds).size, 1, 'All retries and 202 polls must reuse the exact same requestId');
    assert.ok(waits.includes(60), '202 poll must honor server retryAfterMs');

    // Budget exhaustion throws TIMEOUT
    attempt = 1; // keep returning 202 (if attempt === 2 -> running)
    let clock = 1000;
    await assert.rejects(
      () => executeReadPageEvidence(makeCtx(), {
        attemptTimeoutMs: 500,
        totalBudgetMs: 100,
        now: () => clock,
        wait: async (ms) => { clock += ms + 100; },
      }),
      (err: any) => err.code === 'TIMEOUT',
    );
  } finally {
    clearCliToken(host);
    if (prevToken === undefined) delete process.env.AE_CLI_TOKEN; else process.env.AE_CLI_TOKEN = prevToken;
    if (prevHost === undefined) delete process.env.AE_CLI_TOKEN_HOST; else process.env.AE_CLI_TOKEN_HOST = prevHost;
    if (prevBase === undefined) delete process.env.TE_CLAUDE_BASE_PATH; else process.env.TE_CLAUDE_BASE_PATH = prevBase;
  }
});

test('page context uses the current login or signed chat, and record editing waits for a separate binding decision', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'ae-inline-binding-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const writes: unknown[] = [];
  const headers: unknown[] = [];
  const recordEditQuestion = { questions: [{
    header: 'AE_EDIT', question: 'Allow editing the selected table?', multiSelect: false,
    options: [
      { label: 'Allow', description: 'Only selected records. Confirmation aabbccddeeff' },
      { label: 'Read only', description: 'No editing' },
    ],
  }] };
  const preview = { preview: true, pageId: 'page-a', version: 4, recordEditQuestion };
  let pending = false;
  const server = createServer(async (req, res) => {
    const target = new URL(req.url!, 'http://localhost');
    const body = [];
    for await (const chunk of req) body.push(chunk);
    res.setHeader('Content-Type', 'application/json');
    if (target.pathname === '/v1/ta/cli/config') return res.end('{"versions":{},"businesses":{}}');
    if (target.pathname === '/v1/ta/cli/token/renew') return res.end('{"return_code":0}');
    if (target.pathname === '/agent/api/cli/workspace/v1/target') {
      return res.end(JSON.stringify({ ok: true, data: { agentSpaceId: 'space-a', spaceType: 'shared', role: 'MEMBER' } }));
    }
    if (target.pathname === '/agent/api/cli/workspace/v1/agent-spaces/space-a/pages/session-context') {
      const task = req.headers['x-task-cli-grant'];
      headers.push({ task, body: JSON.parse(Buffer.concat(body).toString()) });
      return res.end(JSON.stringify({ ok: true, data: {
        userId: 'u', spaceId: 'space-a', conversationId: task ? 'chat-a' : undefined,
      } }));
    }
    writes.push({
      method: req.method, path: target.pathname,
      body: JSON.parse(Buffer.concat(body).toString()),
      task: req.headers['x-task-cli-grant'], run: req.headers['x-task-cli-execution'],
    });
    res.end(JSON.stringify({ ok: true, data: pending ? preview : { pageId: 'page-a', version: 5 } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const host = 'http://127.0.0.1:' + (server.address() as {port: number}).port;
  const file = join(home, 'task.json');
  writeFileSync(file, JSON.stringify({
    url: host, token: 'cli_auth',
    taskContext: { version: 1, grant: 'signed.task', executionId: 'run-a', sandboxId: 'box', companyId: 'company' },
  }));
  const env = {
    PATH: process.env.PATH, HOME: home, AE_CLI_TOKEN_FILE: file, TE_CLAUDE_BASE_PATH: '/agent',
    TE_AGENT_CONVERSATION_ID: 'chat-a', TE_AGENT_CURRENT_AGENT_SPACE_ID: 'space-a',
  };
  const mapping = {
    kind: 'app-table', key: 'cases', datasetId: 'rows', sceneId: 'ops', tableName: 'tickets',
    recordMode: 'read',
  };
  const invoke = (value: string, action: '--dry-run' | '--yes', share = false) => run(process.execPath, [
    '--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'datasource-bind',
    '--page-id', 'page-a', '--version', '4', '--mapping', value, ...(share ? ['--share-results', 'true'] : []), action,
  ], { cwd: pkgRoot, env, timeout: 60000 });
  const contextArgs = [
    '--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'context', '--workspace-id', 'space-a',
  ];
  const signed = await run(process.execPath, contextArgs, { cwd: pkgRoot, env, timeout: 60000 });
  const localContext = (args: string[]) => run(process.execPath, [...args, '--host', host], { cwd: pkgRoot, env: {
    PATH: env.PATH, HOME: home, AE_CLI_TOKEN: 'cli_local_fixture_only', AE_CLI_TOKEN_HOST: host,
  }, timeout: 60000 });
  const standalone = await localContext(contextArgs);
  for (const item of [signed, standalone]) {
    const context = JSON.parse(item.stdout).data;
    assert.equal(context.workspaceId, 'space-a');
    assert.equal(context.target, null);
  }
  assert.deepEqual(headers, [{ task: 'signed.task', body: {} }, { task: undefined, body: {} }]);
  const dry = await invoke(JSON.stringify(mapping), '--dry-run');
  assert.match(dry.stdout, /tickets/);
  assert.equal(JSON.parse(dry.stdout).data.body.shareWith, null);
  const shared = await invoke(JSON.stringify(mapping), '--dry-run', true);
  assert.equal(JSON.parse(shared.stdout).data.body.shareWith, 'space-members');
  assert.equal(writes.length, 0);
  const live = await invoke(JSON.stringify(mapping), '--yes');
  assert.equal(JSON.parse(live.stdout).data.version, 5);
  assert.deepEqual(writes, [{
    method: 'POST', path: '/agent/api/cli/workspace/v1/agent-spaces/space-a/pages/page-a/datasources/bind',
    body: { version: 4, mapping }, task: 'signed.task', run: 'run-a',
  }]);
  pending = true;
  const edit = JSON.stringify({ ...mapping, recordMode: 'edit' });
  const pendingResult = JSON.parse((await invoke(edit, '--yes')).stdout).data;
  assert.deepEqual(pendingResult, preview);
  assert.equal(writes.length, 2, 'The CLI must not approve its own question');
  pending = false;
  const approved = JSON.parse((await invoke(edit, '--yes')).stdout).data;
  assert.deepEqual(writes[2], writes[1]);
  assert.deepEqual(approved.pageReceipt.pages, [{ action: 'bound', pageId: 'page-a', version: 5 }]);
  const personal = { ...mapping, ownerScope: 'current_user' };
  await invoke(JSON.stringify(personal), '--yes');
  assert.deepEqual(writes[3], { ...writes[0], body: { version: 4, mapping: personal } });
  const logs = join(home, '.ae-cli', 'log');
  assert.doesNotMatch(readdirSync(logs).map((name) => readFileSync(join(logs, name), 'utf8')).join(''), /tickets|signed\.task|aabbccddeeff/);
});

test('file and inline queries share the same byte limit independent of the page limit', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'page-query-size-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'query.json');
  for (const extra of [0, 1]) {
    const query = { sql: 'x'.repeat(256 * 1024 - Buffer.byteLength(JSON.stringify({ sql: '' })) + extra) };
    writeFileSync(file, JSON.stringify(query));
    for (const inline of [false, true]) {
      const context = { has: () => inline, str: () => inline ? '' : '@' + file, json: () => query } as unknown as RuntimeContext;
      const read = () => readPageRequest(context, 'query');
      if (extra) assert.throws(read);
      else assert.deepEqual(read(), query);
    }
  }
});
