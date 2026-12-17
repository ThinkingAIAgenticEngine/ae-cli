import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import commands from '../src/commands/workspace/index.ts';
import { validateWorkspaceView } from '../src/commands/workspace/view/index.ts';
import { clearCliToken } from '../src/core/cli-token.ts';
import { setExternalCliTokenFile } from '../src/core/external-cli-token.ts';
import { fetchSigned } from '../src/core/te-agent-client.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const host = 'http://workspace-from-stream.local';
const create = commands.find((c) => c.resource === 'page' && c.command === 'create')!;

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    has: (k: string) => Object.hasOwn(values, k) && values[k] !== undefined,
    str: (k: string) => (typeof values[k] === 'string' ? String(values[k]) : ''),
    num: (k: string) => (typeof values[k] === 'number' ? Number(values[k]) : 0),
    bool: (k: string) => values[k] === true,
    json: (k: string) => values[k],
    host: () => host,
  } as RuntimeContext;
}

const mapping = {
  kind: 'app-table',
  datasetId: 'orders',
  key: 'orders',
  sceneId: 'ops',
  tableName: 'orders',
};
const columns = [{ key: 'region', type: 'string', label: 'Region', nullable: false }];
const streamLines = [
  { op: 'init', viewId: 'ops', title: 'Operations' },
  { op: 'dataset', dataset: { id: 'orders', columns, query: { mapping } } },
  { op: 'node', node: { id: 'row', _type: 'Section', title: 'Overview', layout: 'primary-secondary', expectedSlots: 2 } },
  { op: 'node', parentId: 'row', node: { id: 'table', _type: 'Table', title: 'Orders', datasetId: 'orders', columns: ['region'] } },
  { op: 'node', parentId: 'row', node: { id: 'note', _type: 'Text', text: 'Orders by region' } },
  { op: 'done' },
].map((line) => JSON.stringify(line));
const jsonl = streamLines.join('\n') + '\n';
const fenced = 'Building the page\n\n```ae-ui-stream\n' + jsonl + '```\n';

/** The definition the server assembles from the stream, with the query preserved for the CLI. */
const assembled = {
  schemaVersion: 3,
  kind: 'interactive',
  title: 'Operations',
  datasets: [{ id: 'orders', columns, query: { mapping } }],
  sources: [],
  controls: [],
  ui: [
    {
      id: 'row',
      _type: 'Section',
      title: 'Overview',
      layout: 'primary-secondary',
      children: [
        { id: 'table', _type: 'Table', title: 'Orders', datasetId: 'orders', columns: ['region'] },
        { id: 'note', _type: 'Text', text: 'Orders by region' },
      ],
    },
  ],
  actions: [],
};

const receipt = (b: any) => ({
  dataset: { ...b.dataset, rows: [{ rowId: 'a', values: { region: 'North' } }] },
  complete: true,
  readAt: '2026-12-14T05:00:00Z',
  source: {
    id: 's_' + b.dataset.id,
    kind: 'query',
    queryId:
      'ev1_' + createHash('sha256').update(b.dataset.id).digest('hex').slice(0, 24) +
      '_' + '0'.repeat(16) + '_' + 'm'.repeat(43),
    datasetIds: [b.dataset.id],
    description: 'Source',
    reading: { readAt: '2026-12-14T05:00:00Z', watermark: null, complete: true, rows: 1 },
  },
});

async function withMockWorkspaceApi(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
  run: () => Promise<void>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-from-stream-'));
  const savedRoot = process.env.SANDBOX_RUNTIME_ROOT;
  const savedBase = process.env.TE_CLAUDE_BASE_PATH;
  const savedFetch = globalThis.fetch;
  try {
    fs.mkdirSync(path.join(root, '.ae-config'));
    fs.writeFileSync(path.join(root, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'cli_stream' }));
    process.env.SANDBOX_RUNTIME_ROOT = root;
    delete process.env.TE_CLAUDE_BASE_PATH;
    clearCliToken(host);
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/token/renew')) return Response.json({ return_code: 0 });
      if (url.includes('/target?'))
        return Response.json({ ok: true, data: { agentSpaceId: 'space-a2ui', spaceType: 'shared', role: 'ADMIN' } });
      return handler(url, init);
    }) as typeof fetch;
    await run();
  } finally {
    globalThis.fetch = savedFetch;
    clearCliToken(host);
    if (savedRoot === undefined) delete process.env.SANDBOX_RUNTIME_ROOT;
    else process.env.SANDBOX_RUNTIME_ROOT = savedRoot;
    if (savedBase === undefined) delete process.env.TE_CLAUDE_BASE_PATH;
    else process.env.TE_CLAUDE_BASE_PATH = savedBase;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('--from-stream is documented and exclusive with --ui and --stdin', () => {
  const flag = create.flags.find((f) => f.name === 'from-stream');
  assert.equal(flag?.type, 'boolean');
  assert.match(flag?.desc ?? '', /ae-ui-stream/);
  for (const values of [
    { fromStream: true, ui: '{}' },
    { fromStream: true, stdin: true },
  ]) {
    assert.throws(() => create.validate!(ctx({ workspaceId: 'space-a2ui', ...values })), /not more than one/);
  }
  assert.throws(() => create.validate!(ctx({ workspaceId: 'space-a2ui', ui: '{}', stdin: true })), /either --stdin or --ui/);
  assert.throws(() => create.validate!(ctx({ workspaceId: 'space-a2ui' })), /Supply --from-stream, --ui, or --stdin/);
});

test('--from-stream validates flags and previews without reading the draft', () => {
  const base = { workspaceId: 'space-a2ui', fromStream: true };
  create.validate!(ctx(base));
  assert.throws(() => create.validate!(ctx({ ...base, shareConsent: false })), /private preview/);
  assert.throws(() => create.validate!(ctx({ ...base, title: 'x'.repeat(121) })), /1 to 120/);
  const preview = create.dryRun!(ctx({ ...base, title: ' Ops ' })) as { method: string; url: string; body: unknown };
  assert.equal(preview.method, 'POST');
  assert.match(preview.url, /\/agent-spaces\/space-a2ui\/pages$/);
  const { pageKey, ...body } = preview.body as Record<string, unknown>;
  assert.equal(typeof pageKey, 'string');
  assert.notEqual((create.dryRun!(ctx(base)) as any).body.pageKey, pageKey);
  assert.deepEqual(body, { fromStream: true, title: 'Ops', visibility: 'space', shareConsent: true });
});

test('--from-stream pulls the streamed draft and reuses the progressive create path', async () => {
  const calls: string[] = [];
  await withMockWorkspaceApi(
    async (url, init) => {
      if (url.endsWith('/pages/stream-draft')) {
        assert.equal(init?.method ?? 'GET', 'GET');
        assert.equal(init?.body, undefined);
        calls.push('draft');
        return Response.json({ ok: true, data: { ui: assembled, viewId: 'ops', revision: 6 } });
      }
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) {
        calls.push('create');
        assert.match(b.pageKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        assert.equal(b.title, 'Operations');
        assert.deepEqual(b.ui.datasets[0].rows, []);
        assert.equal(b.ui.datasets[0].query, undefined);
        assert.equal(b.ui.ui[0].children[0].pendingData, true);
        return Response.json({ ok: true, data: { pageId: 'saved', version: 1 } }, { status: 201 });
      }
      if (url.endsWith('/read-evidence')) {
        calls.push('read:' + b.dataset.id);
        assert.deepEqual(b.mapping, mapping);
        return Response.json({ ok: true, data: receipt(b) });
      }
      assert.ok(url.endsWith('/pages/saved'));
      assert.equal(init?.method, 'PATCH');
      calls.push('write' + b.version);
      assert.deepEqual(b.ui.datasets[0].rows, [{ rowId: 'a', values: { region: 'North' } }]);
      return Response.json({ ok: true, data: { pageId: 'saved', version: b.version + 1 } });
    },
    async () => {
      const input = ctx({ workspaceId: 'space-a2ui', fromStream: true });
      create.validate!(input);
      const result: any = await create.execute(input);
      assert.deepEqual(calls, ['draft', 'create', 'read:orders', 'write1']);
      assert.equal(result.complete, true);
      assert.equal(result.version, 2);
      assert.match(result.browserUrl, /pageId=saved/);
    },
  );
});

test('--from-stream reports a missing draft and keeps server diagnostics', async () => {
  let creates = 0;
  await withMockWorkspaceApi(
    async (url) => {
      if (url.endsWith('/pages/stream-draft'))
        return Response.json(
          { ok: false, error: { type: 'validation', code: 'WORKSPACE_PAGE_UNAVAILABLE', message: 'no stream block' } },
          { status: 400 },
        );
      creates++;
      return Response.json({ ok: true, data: {} });
    },
    async () => {
      await assert.rejects(
        async () => create.execute(ctx({ workspaceId: 'space-a2ui', fromStream: true })),
        /no stream block/,
      );
      assert.equal(creates, 0);
    },
  );
  await withMockWorkspaceApi(
    async (url) => {
      if (url.endsWith('/pages/stream-draft')) return Response.json({ ok: true, data: {} });
      creates++;
      return Response.json({ ok: true, data: {} });
    },
    async () => {
      await assert.rejects(
        async () => create.execute(ctx({ workspaceId: 'space-a2ui', fromStream: true })),
        /did not return a streamed A2UI definition/,
      );
      assert.equal(creates, 0);
    },
  );
});

test('the stream draft read carries the signed run only for GET', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'from-stream-transport-'));
  const grants: unknown[] = [];
  const server = createServer((req, res) => {
    grants.push(req.headers['x-task-cli-grant']);
    req.resume();
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const local = `http://127.0.0.1:${address.port}`;
  const file = path.join(dir, 'token.json');
  try {
    fs.writeFileSync(
      file,
      JSON.stringify({
        url: local,
        token: 'cli_test',
        taskContext: { version: 1, grant: 'signed.task', executionId: 'execution-a', sandboxId: 'sandbox-a', companyId: 'company-a' },
      }),
    );
    setExternalCliTokenFile(file);
    const base = '/api/cli/workspace/v1/agent-spaces/space-a/pages/stream-draft';
    for (const [method, suffix, expected] of [
      ['GET', '', 'signed.task'],
      ['POST', '', undefined],
      ['GET', '/more', undefined],
    ] as const) {
      await (await fetchSigned({ method, path: base + suffix, hostOverride: local })).text();
      assert.equal(grants.at(-1), expected, method + suffix);
    }
  } finally {
    setExternalCliTokenFile(undefined);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bare JSONL accepts op in any field position', () => {
  for (const first of [
    { title: 'Operations', op: 'init', viewId: 'ops' },
    { viewId: 'ops', title: 'Operations', op: 'init' },
  ]) {
    const ui = '\n  ' + [JSON.stringify(first), ...streamLines.slice(1)].join('\r\n');
    const preview = create.dryRun!(ctx({ workspaceId: 'space-a2ui', ui })) as { body: any };
    assert.equal(preview.body.title, 'Operations');
    assert.equal(preview.body.ui.ui[0].children[0].datasetId, 'orders');
  }
});

test('--ui accepts ae-ui-stream JSONL files, fenced text and inline streams offline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'from-stream-offline-'));
  try {
    const jsonlFile = path.join(dir, 'stream.jsonl');
    const fencedFile = path.join(dir, 'stream.md');
    fs.writeFileSync(jsonlFile, jsonl);
    fs.writeFileSync(fencedFile, fenced);
    for (const ui of ['@' + jsonlFile, fencedFile, jsonl, '```ae-ui-stream\n' + jsonl + '```']) {
      const view: any = await validateWorkspaceView.execute(ctx({ ui }));
      assert.equal(view.valid, true, ui.slice(0, 40));
      assert.equal(view.report.title, 'Operations');
      const preview = create.dryRun!(ctx({ workspaceId: 'space-a2ui', ui })) as { body: any };
      assert.equal(preview.body.title, 'Operations');
      assert.equal(preview.body.ui.ui[0].children[0].pendingData, true);
      assert.equal(preview.body.ui.ui[0].expectedSlots, undefined);
    }
    const broken = path.join(dir, 'broken.jsonl');
    fs.writeFileSync(broken, [streamLines[0], '{broken', streamLines[5]].join('\n') + '\n');
    assert.throws(
      () => validateWorkspaceView.validate!(ctx({ ui: '@' + broken })),
      /ae-ui-stream definition is invalid[\s\S]*line 2/,
    );
    const orphan = path.join(dir, 'orphan.jsonl');
    fs.writeFileSync(
      orphan,
      [
        streamLines[0],
        JSON.stringify({ op: 'node', parentId: 'missing_sec', node: { id: 'note', _type: 'Text', text: 'Orphan' } }),
        JSON.stringify({ op: 'done' }),
      ].join('\n'),
    );
    assert.throws(
      () => validateWorkspaceView.validate!(ctx({ ui: '@' + orphan })),
      /orphan children[\s\S]*note -> missing parent missing_sec/,
    );
    const untitled = path.join(dir, 'untitled.jsonl');
    fs.writeFileSync(untitled, streamLines.slice(1).join('\n'));
    assert.throws(() => create.validate!(ctx({ workspaceId: 'space-a2ui', ui: '@' + untitled })), /ae-ui-stream definition is invalid/);
    const plain = path.join(dir, 'plain.json');
    fs.writeFileSync(plain, JSON.stringify(assembled));
    assert.equal(((await validateWorkspaceView.execute(ctx({ ui: plain }))) as any).valid, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
