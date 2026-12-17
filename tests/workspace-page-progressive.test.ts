import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseInteractiveView } from '../src/generated/a2ui-validator.js';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

function ctx(values: Record<string, unknown>, host = 'http://workspace-a2ui.local'): RuntimeContext {
  return {
    has: (k: string) => Object.hasOwn(values, k) && values[k] !== undefined,
    str: (k: string) => (typeof values[k] === 'string' ? String(values[k]) : ''),
    num: (k: string) => (typeof values[k] === 'number' ? Number(values[k]) : 0),
    optionalNum: (k: string) => (typeof values[k] === 'number' ? Number(values[k]) : undefined),
    int64: () => 0n,
    optionalInt64: () => undefined,
    bool: (k: string) => values[k] === true,
    optionalBool: (k: string) => (typeof values[k] === 'boolean' ? Boolean(values[k]) : undefined),
    json: (k: string) => values[k],
    list: () => [],
    communityReport: async () => undefined,
    localDataUpload: async () => undefined,
    host: () => host,
    mcpUrl: () => undefined,
    service: () => 'workspace',
    out: async () => undefined,
  };
}

async function withMockWorkspaceApi(
  host: string,
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
  run: () => Promise<void>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-a2ui-api-'));
  const savedRoot = process.env.SANDBOX_RUNTIME_ROOT;
  const savedBase = process.env.TE_CLAUDE_BASE_PATH;
  const savedFetch = globalThis.fetch;
  try {
    fs.mkdirSync(path.join(root, '.ae-config'));
    fs.writeFileSync(
      path.join(root, '.ae-config/cli-token.json'),
      JSON.stringify({ url: host, token: 'cli_a2ui_test' }),
    );
    process.env.SANDBOX_RUNTIME_ROOT = root;
    delete process.env.TE_CLAUDE_BASE_PATH;
    clearCliToken(host);
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/token/renew')) return Response.json({ return_code: 0 });
      if (url.includes('/target?')) {
        return Response.json({
          ok: true,
          data: { agentSpaceId: 'space-a2ui', spaceType: 'shared', role: 'ADMIN' },
        });
      }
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

import commands from '../src/commands/workspace/index.ts';
const host = 'http://workspace-progressive.local';
function plan(id: string) {
  return {
    title: 'Group ' + id,
    query: {
      dataset: { id, columns: [{ key: 'person', type: 'string', label: 'User', nullable: false }] },
      mapping: {
        kind: 'app-table',
        datasetId: id,
        key: id,
        sceneId: 'service',
        tableName: id,
      },
    },
  };
}
function execute(t: ReturnType<typeof ctx>) {
  const cmd = commands.find((c) => c.resource === 'page' && c.command === 'create');
  assert.ok(cmd);
  cmd.validate?.(t);
  return cmd.execute(t);
}
function pageInput(blocks: any[], extras: Record<string, unknown> = {}) {
  return {
    schemaVersion: 3,
    kind: 'interactive',
    title: 'Operations',
    datasets: blocks.map(({ query: { dataset, ...query } }) => ({ ...dataset, query })),
    ui: blocks.map(({ title, query: { dataset } }, i) => ({
      id: 'table_' + i,
      _type: 'Table',
      title,
      datasetId: dataset.id,
      columns: dataset.columns.map((c: any) => c.key),
    })),
    actions: [],
    ...extras,
  };
}
function makeContext(t: { after(fn: () => void): void }, blocks: unknown[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-progressive-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'progressive.json');
  fs.writeFileSync(file, JSON.stringify(pageInput(blocks)));
  return ctx({ ui: '@' + file, pageKey: 'new-report', workspaceId: 'space-a2ui' }, host);
}
const success = (data: unknown) => Response.json({ ok: true, data });
const fail = (status = 409) =>
  Response.json(
    { ok: false, error: { type: 'api', code: 'WORKSPACE_PAGE_CONFLICT', message: 'Version conflict' } },
    { status },
  );
const receipt = (b: ReturnType<typeof plan>['query']) => ({
  dataset: { ...b.dataset, rows: [{ rowId: 'a', values: { person: 'visitor' } }] },
  complete: true,
  readAt: '2026-12-14T05:00:00Z',
  source: {
    id: 's_' + b.dataset.id,
    kind: 'query',
    queryId: 'ev1_' + createHash('sha256').update(b.dataset.id).digest('hex').slice(0, 24) +
      '_' + '0'.repeat(16) + '_' + 'm'.repeat(43),
    datasetIds: [b.dataset.id],
    description: 'Source',
    reading: { readAt: '2026-12-14T05:00:00Z', watermark: null, complete: true, rows: 1 },
  },
});
test('publish an empty skeleton and fill originals in completion order without reordering blocks', async (t) => {
  const context = makeContext(t, [plan('first'), plan('second')]);
  let release!: () => void;
  const wait = new Promise<void>((done) => {
    release = done;
  });
  const calls: string[] = [];
  const timeout = setTimeout(() => release(), 3000);
  t.after(() => clearTimeout(timeout));
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) {
        calls.push('create');
        assert.equal(b.pageKey, 'new-report');
        assert.deepEqual(
          b.ui.datasets.map((x: any) => x.rows),
          [[], []],
        );
        assert.ok(b.ui.ui.every((v: any) => v.pendingData === true));
        return success({ pageId: 'saved', version: 1 });
      }
      if (url.endsWith('/read-evidence')) {
        calls.push(b.dataset.id);
        if (b.dataset.id === 'first') await wait;
        return success(receipt(b));
      }
      assert.ok(url.endsWith('/pages/saved'));
      assert.equal(init?.method, 'PATCH');
      assert.equal(b.ui.title, 'Operations');
      assert.equal(b.title, undefined);
      assert.equal(b.visibility, undefined);
      calls.push('write' + b.version);
      if (b.version === 1) {
        assert.deepEqual(
          b.ui.sources.filter((s: any) => s.queryId),
          [receipt(plan('second').query).source],
        );
        assert.ok(b.ui.ui[0].pendingData);
        assert.equal(b.ui.ui[1].pendingData, undefined);
        release();
      } else {
        assert.deepEqual(b.ui.sources, [
          receipt(plan('first').query).source,
          receipt(plan('second').query).source,
        ]);
      }
      return success({ version: b.version + 1, pageId: 'saved' });
    },
    async () => {
      const r: any = await execute(context);
      assert.equal(r.version, 3);
      assert.equal(r.complete, true);
      assert.match(r.browserUrl, /pageId=saved/);
      assert.deepEqual(calls, ['create', 'first', 'second', 'write1', 'write2']);
    },
  );
});
test('a truncated result never becomes a complete table or hides another successful source', async (t) => {
  const context = makeContext(t, [plan('inventory'), plan('orders')]);
  let writes = 0;
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) return success({ pageId: 'saved', version: 1 });
      if (url.endsWith('/read-evidence')) {
        const result = receipt(b);
        if (b.dataset.id === 'inventory') result.source.reading.rows = 20;
        return success(result);
      }
      writes++;
      assert.deepEqual(b.ui.datasets[0].rows, []);
      if (writes === 2) {
        assert.equal(b.ui.ui[0].failedData, true);
        assert.deepEqual(b.ui.datasets[1], receipt(plan('orders').query).dataset);
      }
      return success({ pageId: 'saved', version: b.version + 1 });
    },
    async () => {
      const r: any = await execute(context);
      assert.equal(r.complete, false);
      assert.equal(writes, 2);
      assert.equal(r.failed[0].stage, 'validation');
      assert.match(JSON.stringify(r.failed), /inventory/);
    },
  );
});
test('replays preserve saved content, conflicts stop writes and malformed definitions leave no skeleton', async (t) => {
  let replay = true,
    creates = 0,
    reads = 0,
    writes = 0;
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      if (url.endsWith('/pages')) {
        creates++;
        return success({ pageId: 'saved', version: replay ? 3 : 1, replayed: replay });
      }
      if (url.endsWith('/read-evidence')) {
        reads++;
        return success(receipt(JSON.parse(String(init?.body))));
      }
      writes++;
      return fail();
    },
    async () => {
      const received: any = await execute(makeContext(t, [plan('one')]));
      assert.equal(received.replayed, true);
      assert.equal(reads, 0);
      replay = false;
      await assert.rejects(
        async () => execute(makeContext(t, [plan('one'), plan('two')])),
        (error: any) => {
          assert.equal(error.details.pageId, 'saved');
          assert.equal(error.details.sentVersion, 1);
          assert.match(error.hint, /version conflict/);
          return true;
        },
      );
      assert.equal(writes, 1);
      await assert.rejects(async () => execute(makeContext(t, [plan('same'), plan('same')])));
      assert.equal(creates, 2);
    },
  );
});

test('inline queries keep scoped tasks file-free, pending reads reuse one request, no duplicate lookup', async () => {
  const block = plan('issues');
  const input = ctx(
    { ui: JSON.stringify(pageInput([block])), pageKey: 'requests', workspaceId: 'space-a2ui' },
    host,
  );
  const bodies: any[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) return success({ pageId: 'saved', version: 1 });
      if (url.endsWith('/read-evidence')) {
        bodies.push(body);
        return bodies.length === 1
          ? Response.json(
              { ok: true, data: { state: 'running', requestId: body.requestId, retryAfterMs: 100 } },
              { status: 202 },
            )
          : success(receipt(body));
      }
      return success({ pageId: 'saved', version: 2 });
    },
    async () => {
      const r: any = await execute(input);
      assert.equal(r.complete, true);
      assert.match(bodies[0].requestId, /^[a-f0-9-]{36}$/);
      const expected = { ...block.query, requestId: bodies[0].requestId };
      assert.deepEqual(bodies, [expected, expected]);
      const read = commands.find((c) => c.command === 'read-evidence')!;
      read.validate!(ctx({ queryJson: block.query }, host));
      assert.throws(() => read.validate!(ctx({ query: '@hidden', queryJson: block.query }, host)), /either/);
    },
  );
});

test('the progressive page example publishes a signed table without exposing its query', async () => {
  const example = 'skills/ae-page-builder/examples/progressive.json';
  const input = ctx({ ui: '@' + example, pageKey: 'service-overview', workspaceId: 'space-a2ui' }, host);
  const { query: operation, ...dataset } = JSON.parse(fs.readFileSync(example, 'utf8')).datasets[0];
  const query = { ...operation, dataset };
  const rows = Array.from({ length: 25 }, (_, i) => ({
    rowId: 'row_' + i,
    values: { case_key: 'c' + i, opened: '2026-12-14', channel: 'Mail', region: 'North' },
  }));
  assert.equal(query.mapping.kind, 'app-table');
  let writes = 0;
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) return success({ pageId: 'saved', version: 1 });
      if (url.endsWith('/read-evidence')) {
        assert.deepEqual(b, { ...query, requestId: b.requestId });
        const original = receipt(b);
        return success({
          ...original,
          dataset: { ...query.dataset, rows },
          source: { ...original.source, reading: { ...original.source.reading, rows: rows.length } },
        });
      }
      assert.equal(init?.method, 'PATCH');
      assert.deepEqual(b.ui.datasets[0].rows, rows);
      assert.equal(b.ui.sources[0].queryId, receipt(query).source.queryId);
      assert.equal(b.ui.sources[0].reading.rows, rows.length);
      assert.equal(b.ui.datasets[0].query, undefined);
      writes++;
      return success({ pageId: 'saved', version: 2 });
    },
    async () => {
      const result: any = await execute(input);
      assert.deepEqual(result.failed, []);
      assert.equal(result.complete, true);
      assert.equal(writes, 1);
    },
  );
});

test('a different pending request ID cannot redirect a block to another read', async (t) => {
  let reads = 0;
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      if (url.endsWith('/pages')) return success({ pageId: 'saved', version: 1 });
      if (url.endsWith('/read-evidence')) {
        reads++;
        return success({ state: 'running', requestId: 'other_read', retryAfterMs: 100 });
      }
      const body = JSON.parse(String(init?.body));
      assert.equal(body.ui.sources[0].queryId, undefined);
      assert.deepEqual(body.ui.datasets[0].rows, []);
      return success({ pageId: 'saved', version: 2 });
    },
    async () => {
      const result: any = await execute(makeContext(t, [plan('single')]));
      assert.equal(result.complete, false);
      assert.equal(reads, 1);
      assert.match(result.failed[0].message, /different request ID/);
    },
  );
});

test('one page definition supports a custom multi-chart layout and validates the existing source only once', async () => {
  const { query } = plan('trend');
  const dataset = {
    ...query.dataset,
    columns: [...query.dataset.columns, { key: 'units', type: 'number', label: 'Units', nullable: false }],
  };
  const saved = {
    ...receipt(query),
    dataset: { ...dataset, rows: [{ rowId: 'a', values: { person: 'visitor', units: 8 } }] },
    reuseProof: 'a'.repeat(43),
    watermark: null,
  };
  const chart = {
    id: 'by_user',
    title: 'Units',
    _type: 'Chart',
    x: 'person',
    series: ['units'],
    chartType: 'bar',
    datasetId: 'trend',
  };
  const ui = [
    {
      id: 'row',
      title: 'Activity',
      _type: 'Section',
      layout: 'responsive-grid',
      children: [
        chart,
        { ...chart, id: 'trend_line', chartType: 'line' },
        { id: 'details', title: 'Cases', _type: 'Table', datasetId: 'trend', columns: ['person', 'units'] },
      ],
    },
  ];
  const existing = { ...query, dataset, reuse: saved };
  const definition = pageInput([{ title: 'Visits', query: existing }], { title: 'Trends', ui });
  const values = {
    ui: JSON.stringify(definition),
    pageKey: 'trend',
    workspaceId: 'space-a2ui',
  };
  let reads = 0;
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) {
        assert.equal(b.visibility, 'space');
        assert.equal(b.shareConsent, true);
        assert.deepEqual(b.ui.ui, ui);
        assert.deepEqual(b.ui.sources, [saved.source]);
        assert.equal(reads, 1);
        return success({ pageId: 'saved', version: 1 });
      }
      if (url.endsWith('/read-evidence')) {
        assert.deepEqual(b, { ...existing, reuseOnly: true });
        reads++;
        return success({ ...saved, used: 'existing' });
      }
      throw new Error('Already verified rows must not be patched a second time.');
    },
    async () => {
      const r: any = await execute(ctx(values, host));
      assert.equal(r.complete, true);
      assert.equal(reads, 1);
      assert.equal(r.version, 1);
      assert.throws(() => execute(ctx({ ...values, stdin: true }, host)));
    },
  );
});

for (const failureFirst of [true, false]) {
  test(
    'a failed source never invalidates independent blocks or leaves dangling links, failureFirst=' +
      failureFirst,
    async () => {
      const table = (datasetId: string) => ({
        id: 'table_' + datasetId,
        _type: 'Table',
        title: datasetId,
        datasetId,
        columns: ['person'],
      });
      const definition = pageInput([plan('parent'), plan('child')], {
        title: 'Cases',
        ui: [
          table('parent'),
          {
            id: 'totals',
            _type: 'Metrics',
            datasetId: 'parent',
            items: [{ id: 'n', operation: 'countRows', label: 'Cases' }],
          },
          {
            id: 'notes',
            _type: 'Text',
            text: 'Cases: {{n}}',
            metricRefs: [{ blockId: 'totals', metricId: 'n' }],
          },
          {
            ...table('child'),
            detailOf: { tableId: 'table_parent', keys: [{ source: 'person', target: 'person' }] },
          },
          { ...table('child'), id: 'independent' },
        ],
      });
      const written: any[] = [];
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await withMockWorkspaceApi(
        host,
        async (url, init) => {
          const b = JSON.parse(String(init?.body));
          if (url.endsWith('/pages')) return success({ pageId: 'saved', version: 1 });
          if (url.endsWith('/read-evidence')) {
            if (b.dataset.id === 'parent') {
              if (!failureFirst) await pending;
              return fail(403);
            }
            if (failureFirst) await new Promise((resolve) => setTimeout(resolve, 10));
            return success(receipt(b));
          }
          written.push(b.ui);
          release();
          return success({ pageId: 'saved', version: b.version + 1 });
        },
        async () => {
          const result: any = await execute(
            ctx({ ui: JSON.stringify(definition), pageKey: 'case-report', workspaceId: 'space-a2ui' }, host),
          );
          assert.deepEqual(
            result.failed.map((x: any) => x.datasetId),
            ['parent'],
          );
          assert.equal(result.failed[0].stage, 'read');
          assert.equal(written.length, 2);
          assert.ok(written.every((v) => parseInteractiveView(v).ok));
          if (failureFirst) {
            assert.equal(written[0].ui[0].failedData, true);
            assert.equal(written[0].ui[4].pendingData, true);
          }
          const final = written.at(-1);
          for (const [i, node] of final.ui.slice(0, 4).entries()) {
            assert.deepEqual(node, { ...definition.ui[i], failedData: true });
          }
          assert.equal(final.ui[4]._type, 'Table');
          assert.equal(final.ui[4].pendingData, undefined);
          assert.deepEqual(final.datasets[1], receipt(plan('child').query).dataset);
        },
      );
    },
  );
}

test('mixed pages preserve ready zero rows, pending depends on the query and no SQL reaches page writes', async () => {
  const ready = { ...plan('empty').query.dataset, rows: [] };
  const query = {
    ...plan('pending').query,
    mapping: {
      kind: 'warehouse-sql',
      key: 'pending',
      datasetId: 'pending',
      projectId: 21,
      sql: "SELECT 'hidden_fact' AS person",
      params: { value: { kind: 'text', defaultValue: 'hidden_param' } },
    },
  };
  const definition = pageInput([plan('empty'), { title: 'Pending', query }], {
    datasets: [ready, { ...query.dataset, query: { mapping: query.mapping } }],
    sources: [{ id: 'provided', kind: 'user', description: 'Provided by the user', datasetIds: ['empty'] }],
  });
  let reads = 0;
  const writes: any[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        reads++;
        assert.deepEqual(b.mapping, query.mapping);
        const data = receipt(b);
        return success({
          ...data, dataset: { ...data.dataset, rows: [] },
          source: { ...data.source, reading: { ...data.source.reading, rows: 0 } },
        });
      }
      writes.push(b.ui);
      return success({ pageId: 'saved', version: writes.length });
    },
    async () => {
      const r: any = await execute(ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(definition) }, host));
      assert.equal(r.complete, true);
      assert.equal(reads, 1);
      assert.equal(writes.length, 2);
      assert.deepEqual(
        writes[0].ui.map((n: any) => !!n.pendingData),
        [false, true],
      );
      assert.deepEqual(
        writes[1].ui.map((n: any) => !!n.pendingData),
        [false, false],
      );
      assert.doesNotMatch(JSON.stringify(writes), /hidden_fact|hidden_param|warehouse-sql|reuseProof/);
      for (const v of writes) assert.deepEqual(v.datasets[0], ready);
      assert.deepEqual(writes[1].datasets[1].rows, []);
    },
  );
});

test('missing required inputs and ambiguous sources cause no page write', async () => {
  let calls = 0;
  await withMockWorkspaceApi(
    host,
    async () => {
      calls++;
      return fail();
    },
    async () => {
      const item = plan('bad');
      for (const dataset of [
        item.query.dataset,
        { ...item.query.dataset, query: { mapping: { ...item.query.mapping, tableName: undefined } } },
        {
          ...item.query.dataset,
          query: { mapping: { kind: 'warehouse-sql', key: 'bad', projectId: 1, datasetId: 'bad' } },
        },
        { ...item.query.dataset, rows: [], query: { mapping: item.query.mapping } },
      ]) {
        const page = pageInput([item], { datasets: [dataset] });
        assert.throws(() => execute(ctx({ ui: JSON.stringify(page), workspaceId: 'space-a2ui' }, host)));
      }
      assert.equal(calls, 0);
    },
  );
});

test('a ready empty dataset is shown immediately with a single create and no pending state, read or patch', async () => {
  const ready = { ...plan('empty').query.dataset, rows: [] };
  const definition = pageInput([plan('empty')], {
    datasets: [ready],
    sources: [{ id: 'provided', kind: 'user', description: 'Empty list supplied', datasetIds: ['empty'] }],
  });
  const calls: string[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      calls.push(init?.method + ' ' + new URL(url).pathname.split('/').pop());
      const body = JSON.parse(String(init?.body));
      assert.equal(body.ui.ui[0].pendingData, undefined);
      assert.deepEqual(body.ui.datasets, [ready]);
      return success({ pageId: 'empty-page', version: 1 });
    },
    async () => {
      const result = await execute(ctx({ ui: JSON.stringify(definition), workspaceId: 'space-a2ui' }, host));
      assert.equal((result as { version: number }).version, 1);
      assert.deepEqual(calls, ['POST pages']);
    },
  );
});

test('create rejects manual loading switches before making any call', () => {
  const item = plan('ready');
  const base = pageInput([item], {
    datasets: [{ ...item.query.dataset, rows: [] }],
    sources: [{ kind: 'user', description: 'Provided empty list', datasetIds: ['ready'] }],
  });
  const submit = (page: unknown) => execute(ctx({ ui: JSON.stringify(page), workspaceId: 'space-a2ui' }, host));
  assert.throws(() => submit({ ...base, ui: [{ ...base.ui[0], pendingData: true }] }), /pendingData/);
  assert.throws(() => submit({ ...base, ui: [{ ...base.ui[0], failedData: true }] }), /failedData/);
});

test('scoped evidence reads cannot replace the current conversation or its resolved space', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  let reads = 0;
  await withMockWorkspaceApi(
    host,
    (_url, init) => {
      reads++;
      return success(receipt(JSON.parse(String(init?.body))));
    },
    async () => {
      const saved = {
        TE_AGENT_CONVERSATION_ID: process.env.TE_AGENT_CONVERSATION_ID,
        TE_AGENT_CURRENT_AGENT_SPACE_ID: process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID,
      };
      try {
        process.env.TE_AGENT_CONVERSATION_ID = 'conversation-a';
        process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID = 'space-a2ui';
        for (const override of [
          { space: 'other' },
          { workspaceId: 'other' },
          { conversationId: 'another' },
        ]) {
          await assert.rejects(
            executeReadPageEvidence(ctx({ ...override, queryJson: plan('tickets').query }, host)),
            /current (workspace|conversation)/i,
          );
        }
        delete process.env.TE_AGENT_CONVERSATION_ID;
        delete process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID;
        await assert.rejects(
          executeReadPageEvidence(ctx({ workspaceId: 'other', queryJson: plan('tickets').query }, host)),
          /resolved workspace/i,
        );
        assert.equal(reads, 0);
        await executeReadPageEvidence(
          ctx({ workspaceId: 'space-a2ui', queryJson: plan('tickets').query }, host),
        );
        assert.equal(reads, 1);
      } finally {
        for (const [key, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    },
  );
});

test('retrying one failed source restores dependent cards without changing the successful table or creating a page', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const failed = plan('late'),
    good = plan('ready');
  const page = pageInput([failed, good]);
  page.ui.push(
    {
      id: 'totals',
      _type: 'Metrics',
      datasetId: 'late',
      items: [{ id: 'n', operation: 'countRows', label: 'Count' }],
    } as any,
    {
      id: 'summary',
      _type: 'Text',
      text: 'Count: {{n}}',
      metricRefs: [{ blockId: 'totals', metricId: 'n' }],
    } as any,
  );
  page.ui = [
    { id: 'entries', title: 'Cases', _type: 'Section', layout: 'responsive-grid', children: page.ui } as any,
  ];
  const reads: string[] = [],
    writes: any[] = [];
  const data = { workspaceId: 'space-a2ui' };
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        reads.push(b.dataset.id);
        if (b.dataset.id === 'late' && !reads.slice(0, -1).includes('late')) return fail(403);
        return success(receipt(b));
      }
      assert.equal(init?.method, writes.length ? 'PATCH' : 'POST');
      if (writes.length) {
        assert.ok(url.endsWith('/pages/same'));
        assert.equal(b.version, writes.length);
      }
      writes.push(b);
      return success({ pageId: 'same', version: writes.length });
    },
    async () => {
      const partial: any = await execute(ctx({ ...data, ui: JSON.stringify(page) }, host));
      const saved = writes.at(-1).ui;
      assert.equal(saved.ui[0].children[0].failedData, true);
      const recovered = await executeReadPageEvidence(ctx({ ...data, queryJson: failed.query }, host));
      const update = commands.find((c) => c.resource === 'page' && c.command === 'update')!;
      const repaired = {
        ...saved,
        datasets: [recovered.dataset, saved.datasets[1]],
        sources: [recovered.source, saved.sources[1]],
      };
      await update.execute(
        ctx(
          { ...data, pageId: partial.pageId, version: partial.version, ui: JSON.stringify(repaired) },
          host,
        ),
      );
      assert.deepEqual(writes.at(-1).ui.ui, page.ui);
      assert.deepEqual(writes.at(-1).ui.datasets, [
        receipt(failed.query).dataset,
        receipt(good.query).dataset,
      ]);
      assert.deepEqual(reads, ['late', 'ready', 'late']);
      await update.execute(ctx({ ...data, pageId: 'same', version: writes.length, title: 'New' }, host));
      assert.deepEqual(writes.at(-1), { version: writes.length - 1, title: 'New' });
    },
  );
});

test('the same table name cannot mix workspace and warehouse inputs or request record editing for an evidence read', async () => {
  const read = commands.find((c) => c.command === 'read-evidence')!;
  const block = plan('samples');
  const app = block.query.mapping;
  const warehouse = {
    kind: 'warehouse-sql',
    key: 'samples',
    datasetId: 'samples',
    projectId: 8,
    sql: 'SELECT DISTINCT person FROM samples LIMIT 10',
  };
  const input = (mapping: unknown) =>
    ctx({ workspaceId: 'space-a2ui', queryJson: { ...block.query, mapping } }, host);
  for (const mapping of [app, warehouse]) assert.doesNotThrow(() => read.validate!(input(mapping)));
  for (const mapping of [
    { ...app, sql: warehouse.sql },
    { ...warehouse, sceneId: app.sceneId },
    { ...app, recordMode: 'edit' },
    { ...warehouse, zoneOffset: 76 },
    { ...app, datasetId: 'another' },
  ]) {
    assert.throws(() => read.validate!(input(mapping)), /dataset|app-table|warehouse-sql/);
    const definition = pageInput([{ title: 'Data', query: { ...block.query, mapping } }]);
    assert.throws(
      () => execute(ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(definition) }, host)),
      /dataset|app-table|warehouse-sql/,
    );
  }
});

test('reusing a receipt never silently executes a new read and a refresh never reuses the old snapshot', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const block = plan('history');
  const reuse = { ...receipt(block.query), reuseProof: 'a'.repeat(43), watermark: null };
  const calls: any[] = [];
  await withMockWorkspaceApi(
    host,
    (_url, init) => {
      const b = JSON.parse(String(init?.body));
      calls.push(b);
      return b.reuseOnly ? fail(409) : success(receipt(b));
    },
    async () => {
      const run = (extra: Record<string, unknown>) =>
        executeReadPageEvidence(
          ctx({ workspaceId: 'space-a2ui', queryJson: { ...block.query, ...extra } }, host),
        );
      await assert.rejects(run({ reuse }), /conflict/i);
      assert.deepEqual(calls, [{ ...block.query, reuse, reuseOnly: true }]);
      await assert.rejects(run({ fresh: true, reuse }), /fresh/);
      await assert.rejects(run({ reuseOnly: true }), /reuse/);
      await assert.rejects(
        run({ reuse: { ...reuse, dataset: receipt(plan('other').query).dataset } }),
        /reuse/,
      );
      await run({ fresh: true });
      assert.equal(calls.length, 2);
      assert.equal(calls[1].fresh, true);
      assert.ok(calls[1].requestId);
      assert.ok(!calls[1].reuse);
    },
  );
});

test('ordinary chat forwards only the two chosen source tables for native preview, independent reads stay plain', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const { setExternalCliTokenFile } = await import('../src/core/external-cli-token.ts');
  const requests: { body: any; grant: string | null }[] = [];
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'page-preview-'));
  const token = path.join(temp, 'token.json');
  const preview = (tableTitle: string) => ({ title: 'One summary', tableTitle });
  try {
    await withMockWorkspaceApi(
      host,
      (url, init) => {
        assert.ok(url.endsWith('/pages/read-evidence'));
        const body = JSON.parse(String(init?.body));
        requests.push({ body, grant: new Headers(init?.headers).get('x-task-cli-grant') });
        return success(receipt(body));
      },
      async () => {
        const columns = ['person', 'channel', 'team'].map((key) => ({
          key, type: 'string', label: key, nullable: false,
        }));
        const read = (name: string, label?: unknown) =>
          executeReadPageEvidence(
            ctx(
              {
                workspaceId: 'space-a2ui',
                queryJson: { ...plan(name).query, dataset: { id: name, columns }, ...(label && { preview: label }) },
              },
              host,
            ),
          );
        await read('independent', preview('No host'));
        fs.writeFileSync(
          token,
          JSON.stringify({
            url: host,
            token: 'cli_scope',
            taskContext: {
              version: 1,
              grant: 'signed.task',
              executionId: 'execution-a',
              sandboxId: 'box',
              companyId: 'company',
            },
          }),
        );
        setExternalCliTokenFile(token);
        await read('probe');
        const selected = { ...preview('Group A'), columns: ['team', 'person'] };
        await read('a', selected);
        await read('b', preview('Group B'));
        assert.deepEqual(requests[2].body.dataset.columns, columns);
        assert.equal(requests[0].body.preview, undefined);
        assert.equal(requests[1].body.preview, undefined);
        assert.deepEqual(
          requests
            .slice(2)
            .map(({ body, grant }) => [body.dataset.id, body.mapping.key, body.preview, grant]),
          [
            ['a', 'a', selected, 'signed.task'],
            ['b', 'b', preview('Group B'), 'signed.task'],
          ],
        );
        await assert.rejects(read('invalid', { ...preview(' '), additional: 'should not pass' }), /preview/);
        for (const columns of [[], ['unknown'], ['person', 'person'], [1]]) {
          await assert.rejects(read('invalid', { ...preview('Group'), columns }), /preview/);
        }
        assert.equal(requests.length, 4);
      },
    );
  } finally {
    setExternalCliTokenFile(undefined);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('saving two originals selects columns per table, never reconstructs a rejected join', async () => {
  const root = new URL('../skills/ae-page-builder/', import.meta.url);
  const guide = fs.readFileSync(new URL('references/pages-and-datasources.md', root), 'utf8');
  const fragment = guide.match(/### Display columns from separate originals[^]*?\x60{3}json\n([^]*?)\n\x60{3}/);
  assert.ok(fragment, 'Document the UI fragment using both preview examples');
  const tables = JSON.parse(fragment[1]);
  const originals = ['summary', 'entries'].map((name, i) => {
    const read = JSON.parse(fs.readFileSync(new URL('examples/preview-' + name + '.json', root), 'utf8'));
    const result = receipt(read);
    const values = i === 0 ? { channel: 'chat', received: 3 } : { state: 'open', received: 3 };
    return { source: result.source, dataset: { ...read.dataset, rows: [{ rowId: 'a', values }] } };
  });
  const document = {
    schemaVersion: 3, kind: 'interactive', title: 'Service review', ui: tables, actions: [],
    sources: originals.map((r) => r.source), datasets: originals.map((r) => r.dataset),
  };
  assert.deepEqual(tables.map((t: any) => [t.datasetId, t.columns]), [
    ['counts', ['channel']], ['statuses', ['received', 'state']],
  ]);
  const writes: unknown[] = [];
  await withMockWorkspaceApi(host, (url, init) => {
    assert.ok(url.endsWith('/pages'));
    const sent = JSON.parse(String(init?.body)).ui;
    writes.push(sent);
    return sent.datasets.some((dataset: { id: string }) => dataset.id === 'joined')
      ? fail()
      : success({ pageId: 'saved', version: 1 });
  }, async () => {
    const save = (ui: unknown, pageKey: string) =>
      execute(ctx({ workspaceId: 'space-a2ui', pageKey, ui: JSON.stringify(ui) }, host));
    await save(document, 'originals');
    const joined = {
      ...document,
      ui: [...document.ui, { id: 'combined', _type: 'Table', title: 'Combined', datasetId: 'joined', columns: ['channel', 'state'] }],
      datasets: [...document.datasets, {
        id: 'joined',
        columns: document.datasets.map((d) => d.columns[0]),
        rows: [{ rowId: 'a', values: { channel: 'chat', state: 'open' } }],
      }],
      sources: [...document.sources, { kind: 'query', description: 'Combined', datasetIds: ['joined'] }],
    };
    await assert.rejects(save(joined, 'combined'), /conflict/i);
    assert.deepEqual(writes, [document, joined]);
  });
});

test('a slow recheck cannot hold back the first page or fresh independent data', async (t) => {
  const old = plan('summary'),
    newer = plan('latest');
  const reuse = { ...receipt(old.query), reuseProof: 'b'.repeat(43), watermark: null };
  const ui = pageInput([{ ...old, query: { ...old.query, reuse } }, newer]);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const timeout = setTimeout(release, 1000);
  t.after(() => clearTimeout(timeout));
  const order: string[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/pages')) {
        assert.ok(b.ui.ui.every((node: any) => node.pendingData));
        order.push('page');
        return success({ pageId: 'p', version: 1 });
      }
      if (url.endsWith('/read-evidence')) {
        if (b.reuseOnly) {
          await wait;
          order.push('confirmed');
          return success({ ...reuse, used: 'existing' });
        }
        return success(receipt(b));
      }
      if (b.version === 1) {
        assert.ok(b.ui.ui[0].pendingData);
        assert.ok(b.ui.sources[1].queryId);
        order.push('first');
        release();
      }
      return success({ pageId: 'p', version: b.version + 1 });
    },
    async () => {
      const result: any = await execute(ctx({ ui: JSON.stringify(ui), workspaceId: 'space-a2ui' }, host));
      assert.equal(result.complete, true);
      assert.deepEqual(order, ['page', 'first', 'confirmed']);
      assert.equal(result.version, 3);
    },
  );
});

test('the same signed query is reused across a chat and its page but never across sources, filters, clocks or turns', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const { setExternalCliTokenFile } = await import('../src/core/external-cli-token.ts');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-execution-'));
  const token = path.join(temp, 'token.json');
  function sign(executionId: string) {
    fs.writeFileSync(
      token,
      JSON.stringify({
        url: host,
        token: 'cli_scope',
        taskContext: {
          version: 1,
          grant: 'signed.task',
          executionId,
          sandboxId: 'box',
          companyId: 'company',
        },
      }),
    );
    setExternalCliTokenFile(token);
  }
  const data = { workspaceId: 'space-a2ui' };
  const block = plan('items');
  const reads: string[] = [];
  try {
    sign('turn-1');
    await withMockWorkspaceApi(
      host,
      (url, init) => {
        const b = JSON.parse(String(init?.body));
        if (url.endsWith('/read-evidence')) {
          reads.push(b.requestId);
          return success(receipt(b));
        }
        return success({ pageId: 'p', version: url.endsWith('/pages') ? 1 : 2 });
      },
      async () => {
        const read = (changes = {}, fresh = false) =>
          executeReadPageEvidence(
            ctx(
              {
                ...data,
                queryJson: {
                  dataset: block.query.dataset,
                  mapping: { ...block.query.mapping, ...changes },
                  ...(fresh && { fresh: true }),
                },
              },
              host,
            ),
          );
        await read();
        await execute(ctx({ ...data, ui: JSON.stringify(pageInput([block])) }, host));
        assert.equal(reads[0], reads[1]);
        await read({ tableName: 'archive' });
        await read({ statusFilter: ['open'] });
        await read({}, true);
        await read({}, true);
        sign('turn-2');
        await read();
        assert.equal(new Set(reads).size, 6);
      },
    );
  } finally {
    setExternalCliTokenFile(undefined);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('explicitly saving the synthetic example creates one space page and no background mutations', async () => {
  const file = path.resolve('skills/ae-page-builder/examples/private-demo.json');
  const calls: string[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      calls.push(new URL(url).pathname);
      const b = JSON.parse(String(init?.body));
      assert.equal(b.visibility, 'space');
      assert.equal(b.shareConsent, true);
      assert.ok(parseInteractiveView(b.ui).ok);
      assert.ok(
        b.ui.sources.length > 0 && b.ui.sources.every((s: any) => s.kind === 'suggestion' && !s.queryId),
      );
      assert.deepEqual(b.ui.actions, []);
      return success({ pageId: 'demo', version: 1 });
    },
    async () => {
      const result: any = await execute(ctx({ workspaceId: 'space-a2ui', ui: '@' + file }, host));
      assert.equal(result.pageId, 'demo');
      assert.equal(calls.length, 1);
      assert.ok(calls[0].endsWith('/pages'));
    },
  );
});

test('both shipped native preview examples validate against real CLI input rules, with distinct final tables', () => {
  const inspect = commands.find((c) => c.command === 'read-evidence')!;
  const examples = ['summary', 'entries'].map((name) => {
    const path = 'skills/ae-page-builder/examples/preview-' + name + '.json';
    const input = ctx({ workspaceId: 'space-a2ui', query: '@' + path }, host);
    inspect.validate!(input);
    return JSON.parse(fs.readFileSync(path, 'utf8'));
  });
  const [a, b] = examples;
  assert.equal(a.preview.title, b.preview.title);
  assert.notEqual(a.preview.tableTitle, b.preview.tableTitle);
  assert.notEqual(a.dataset.id, b.dataset.id);
  assert.notEqual(a.mapping.key, b.mapping.key);
});

test('an old snapshot cannot be replaced by an equal count from a different source or a new count with the same date', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const block = plan('summary');
  const old = { ...receipt(block.query), watermark: '2026-12-06', reuseProof: 'x'.repeat(43) };
  const input = () => ctx({ workspaceId: 'space-a2ui', queryJson: { ...block.query, reuse: old } }, host);
  let response: any = { ...old, used: 'existing' };
  let calls = 0;
  await withMockWorkspaceApi(
    host,
    (_, init) => {
      const b = JSON.parse(String(init?.body));
      assert.equal(b.reuseOnly, true);
      calls++;
      return success(response);
    },
    async () => {
      assert.deepEqual(await executeReadPageEvidence(input()), response);
      response = { ...old, used: 'existing', source: { ...old.source, id: 'different_table' } };
      await assert.rejects(executeReadPageEvidence(input()), /original receipt/);
      response = {
        ...old,
        used: 'existing',
        dataset: { ...old.dataset, rows: [...old.dataset.rows, { rowId: 'b', values: { person: 'new' } }] },
      };
      await assert.rejects(executeReadPageEvidence(input()), /original receipt/);
      response = { ...old, used: 'read' };
      await assert.rejects(executeReadPageEvidence(input()), /original receipt/);
      assert.equal(calls, 4);
    },
  );
});

test('browser selection preserves object and array targets, element paths and the shared page URL', async (t) => {
  const context = commands.find((c) => c.resource === 'page' && c.command === 'context')!;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-browser-selection-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'selection.json');
  for (const name of ['TE_AGENT_CONVERSATION_ID', 'TA_CLI_AGENT_SESSION_ID', 'CODEX_THREAD_ID',
    'CODEX_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'WORKBUDDY_SESSION_ID',
    'WORKBUDDY_CONVERSATION_ID']) {
    const previous = process.env[name];
    delete process.env[name];
    if (previous !== undefined) t.after(() => { process.env[name] = previous; });
  }
  const input = () => ctx({ workspaceId: 'space-a2ui', selection: '@' + file }, host);
  const card = { type: 'ae-page-selection/v1', origin: host, userId: 'reader', spaceId: 'space-a2ui',
    pageId: 'weekly', version: 4, blockId: 'summary' };
  const metric = { ...card, blockId: 'counts', metricId: 'visits', elementPath: '0.1' };
  for (const selection of [card, metric, [metric], [card, metric]]) {
    fs.writeFileSync(file, JSON.stringify(selection));
    await withMockWorkspaceApi(host, (url, init) => {
      assert.ok(url.endsWith('/pages/session-context'));
      assert.deepEqual(JSON.parse(String(init?.body)), { selection });
      return success({ userId: 'reader', companyId: 'team', spaceId: 'space-a2ui', selection });
    }, async () => {
      const selected = await context.execute(input()) as { target: unknown; url: string };
      assert.deepEqual(selected.target, selection);
      assert.equal(new URL(selected.url, host).searchParams.get('pageId'), 'weekly');
    });
  }
  fs.writeFileSync(file, JSON.stringify([card, metric]));
  for (const incomplete of [card, [card]]) {
    await withMockWorkspaceApi(host, () => success({
      userId: 'reader', spaceId: 'space-a2ui', selection: incomplete,
    }), async () => {
      await assert.rejects(context.execute(input()), /selection/i);
    });
  }
  fs.writeFileSync(file, JSON.stringify([card, { ...metric, origin: 'https://another.example' }]));
  assert.throws(() => context.validate!(input()), /host|origin/i);
  fs.writeFileSync(file, '[]');
  assert.throws(() => context.validate!(input()), /selection/i);
  fs.writeFileSync(file, JSON.stringify([card, metric]).padEnd(4097));
  assert.throws(() => context.validate!(input()), /4096/);
});

test('a binding and the first refresh share the pinned page and use the final server revision exactly once', async (t) => {
  const { bindPageSource, runPageSources } = await import('../src/commands/workspace/page/index.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bind-refresh-'));
  const file = path.join(dir, 'binding.json');
  const home = process.env.HOME;
  const calls: any[] = [];
  t.after(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.env.HOME = dir;
  fs.writeFileSync(file, JSON.stringify(plan('samples').query.mapping));
  const target = { workspaceId: 'space-a2ui', pageId: 'a' };
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      if (url.endsWith('/pages/session-context')) {
        return success({
          spaceId: 'space-a2ui',
          userId: 'current',
          companyId: 'team',
          conversationId: 'confirmed',
        });
      }
      if (url.endsWith('/pages/a')) return success({ id: 'a', version: 4 });
      const b = JSON.parse(String(init?.body));
      calls.push([new URL(url).pathname.split('/').pop(), b.version, b.expectedReader?.userId]);
      if (b.version === 6) return fail(409);
      return success({ version: b.version + 1, pageId: 'a' });
    },
    async () => {
      const context = commands.find((c) => c.resource === 'page' && c.command === 'context')!;
      const selected: any = await context.execute(ctx(target, host));
      const input = { ...target, targetKey: selected.targetKey };
      assert.ok(input.targetKey);
      const binding: any = await bindPageSource.execute(
        ctx({ ...input, version: selected.target.version, mapping: file }, host),
      );
      const first: any = await runPageSources.execute(ctx({ ...input, version: binding.version }, host));
      assert.equal(first.version, 6);
      assert.deepEqual(first.pageReceipt.pages, [{ pageId: 'a', version: 6, action: 'refreshed' }]);
      await assert.rejects(
        runPageSources.execute(ctx({ ...input, pageId: 'b', version: 6 }, host)),
        /target/,
      );
      await assert.rejects(runPageSources.execute(ctx({ ...input, version: 6 }, host)), (error: any) => {
        assert.equal(error.code, 'WORKSPACE_PAGE_CONFLICT');
        assert.equal(error.details.sentVersion, 6);
        assert.equal(error.details.pageId, 'a');
        assert.match(error.hint, /read.*current.*page/i);
        return true;
      });
      assert.deepEqual(calls, [
        ['bind', 4, 'current'],
        ['run', 5, 'current'],
        ['run', 6, 'current'],
      ]);
    },
  );
});

test('independent static content is published before any receipt verification', async () => {
  const { query } = plan('summary');
  const saved = { ...receipt(query), reuseProof: 'x'.repeat(43), watermark: null };
  const ui = pageInput([{ title: 'Counts', query: { ...query, reuse: saved } }]);
  ui.ui.unshift({ _type: 'Text', id: 'instructions', text: 'Apply the filter to update the chart.' } as any);
  const calls: string[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        calls.push('verify');
        return success({ ...saved, used: 'existing' });
      }
      calls.push(init?.method ?? '');
      assert.deepEqual(body.ui.ui[0], ui.ui[0]);
      return success({ pageId: 'existing', version: init?.method === 'PATCH' ? 2 : 1 });
    },
    async () => {
      await execute(ctx({ ui: JSON.stringify(ui), workspaceId: 'space-a2ui' }, host));
      assert.deepEqual(calls, ['POST', 'verify', 'PATCH']);
    },
  );
});

test('an inherited parent failure stays on the detail table during a versioned edit', async () => {
  const { reconcilePageData } = await import('../src/commands/workspace/page/progressive.ts');
  const [parent, child] = [plan('parent'), plan('child')];
  const page = pageInput([parent, child]);
  const [parentTable, childTable] = page.ui;
  const detail = { ...childTable, id: 'detail', detailOf: {
    tableId: parentTable.id, keys: [{ source: 'person', target: 'person' }],
  } };
  const childReceipt = receipt(child.query);
  const parentReceipt = receipt(parent.query);
  const datasets = [parent, child].map(({ query }) => ({ ...query.dataset, rows: [] }));
  const pendingParent = { kind: 'query', id: 'pending_parent', datasetIds: ['parent'], description: 'Parent' };
  const childSource = { datasetIds: ['child'], description: 'Child' };
  for (const [childStatus, kind] of [[{}, 'user'], [{ pendingData: true }, 'query'], [{ failedData: true }, 'query']] as const) {
    const source = { ...childSource, kind };
    const independent = { ...childTable, ...childStatus };
    const ui = [{ ...parentTable, failedData: true }, { ...detail, failedData: true }, independent];
    const pageWithStates = { ...page, datasets, ui, sources: [pendingParent, source] };
    assert.deepEqual(reconcilePageData(pageWithStates).ui, ui);
    const repaired = { ...pageWithStates, datasets: [parentReceipt.dataset, datasets[1]], sources: [parentReceipt.source, source] };
    assert.deepEqual(reconcilePageData(repaired).ui, [parentTable, { ...detail, ...childStatus }, independent]);
  }
  const failed = { ...detail, failedData: true };
  for (const blocks of [[failed, childTable], [childTable, failed]]) {
    const edited = { ...page, ui: [parentTable, ...blocks], datasets: [parentReceipt.dataset, datasets[1]],
      sources: [parentReceipt.source, { ...childSource, kind: 'query' }] };
    assert.deepEqual(reconcilePageData(edited).ui, [parentTable, ...blocks.map(block => ({ ...block, failedData: true }))]);
    assert.deepEqual(reconcilePageData({ ...edited, sources: [parentReceipt.source, childReceipt.source] }).ui,
      [parentTable, ...blocks.map(block => block === failed ? detail : childTable)]);
  }
  const stale = { ...childTable, id: 'other', failedData: true };
  for (const ui of [[stale, childTable], [childTable, stale]]) {
    const result = reconcilePageData({ ...page, datasets, ui, sources: [{ ...childSource, kind: 'user' }] });
    assert.deepEqual(result.ui, ui.map(({ id }) => ({ ...childTable, id })));
  }
  const partial = { ...page, ui: [{ ...parentTable, failedData: true }, { ...detail, failedData: true }] };
  assert.deepEqual(reconcilePageData({ ...partial, datasets: [parentReceipt.dataset, childReceipt.dataset],
    sources: [parentReceipt.source, childReceipt.source] }).ui, [parentTable, detail]);
  assert.deepEqual(reconcilePageData({ ...partial, datasets: [parentReceipt.dataset, datasets[1]],
    sources: [parentReceipt.source, { ...childSource, kind: 'query' }] }).ui, [parentTable, { ...detail, failedData: true }]);
});

test('a period rollup follows its date filter source through loading, failure and empty recovery', async () => {
  const { preparePageDefinition, reconcilePageData } = await import('../src/commands/workspace/page/progressive.ts');
  const raw = plan('raw');
  raw.query.dataset.columns.push({ key: 'day', label: 'Day', type: 'date', nullable: false });
  const grouped = plan('grouped');
  const other = plan('other');
  const page = pageInput([raw, grouped, other]);
  const definition = { ...page,
    datasets: [page.datasets[0], { ...grouped.query.dataset, rows: [], periodRollup: {
      dateFilterId: 'period', groupBy: ['person'],
    } }, { ...other.query.dataset, rows: [] }],
    controls: [{ id: 'period', kind: 'filter', type: 'dateRange', label: 'Date', datasetId: 'raw',
      column: 'day', requireDateRange: true, defaultDateRange: { preset: 'previousWeek', timeZone: 'UTC' } }],
    sources: [{ kind: 'user', datasetIds: ['other'], description: 'Other data' }],
  };
  const { skeleton } = preparePageDefinition(definition)!;
  const [table, rollup, independent] = page.ui;
  assert.deepEqual(skeleton.ui, [{ ...table, pendingData: true }, { ...rollup, pendingData: true }, independent]);
  const failed = reconcilePageData({ ...skeleton, ui: [{ ...table, failedData: true }, rollup, independent] });
  assert.deepEqual(failed.ui, [{ ...table, failedData: true }, { ...rollup, failedData: true }, independent]);
  const { source } = receipt(raw.query);
  const emptySource = { ...source, reading: { ...source.reading, rows: 0 } };
  const restored = reconcilePageData({ ...failed, sources: [...definition.sources, emptySource] });
  assert.deepEqual(restored.ui, page.ui);
});

test('partial page failures report the original read or validation reason with retry guidance', async () => {
  const { pageDataFailure } = await import('../src/commands/workspace/page/progressive.ts');
  const { TeAgentApiError } = await import('../src/core/te-agent-client.ts');
  const { PermissionError } = await import('../src/core/errors.ts');
  const { invalidViewError } = await import('../src/commands/workspace/view/validation-error.ts');
  const requestId = 'original_read';
  const read = new TeAgentApiError('The source revision has expired.', 410, 'EXPIRED', undefined, 'api',
    'Refresh the revision and retry with a new requestId.', { requestId });
  const failure = pageDataFailure(read, 'read');
  assert.equal(failure.stage, 'read');
  assert.equal(failure.requestId, requestId);
  assert.match(failure.message, /source revision has expired.*new requestId/);
  const denied = pageDataFailure(new PermissionError('Archive access expired.', 'DENIED', 'Ask its owner.'), 'reuse');
  assert.equal(denied.stage, 'reuse');
  assert.match(denied.message, /Archive access expired.*Ask its owner.*Stop until access is granted/);

  const block = plan('visits');
  const pair = receipt(block.query);
  const invalid = parseInteractiveView({ ...pageInput([block]), sources: [pair.source],
    datasets: [{ ...pair.dataset, rows: [{ rowId: 'a', values: {} }] }],
  });
  assert.ok(!invalid.ok);
  const validation = pageDataFailure(invalidViewError('Invalid result for this page.', invalid), 'read');
  assert.equal(validation.stage, 'validation');
  assert.match(validation.message, /datasets\.0\.rows\.0\.values.*matching the declared columns/);
});

test('versioned edits do not publish query instructions or clear an unrelated unresolved dependency', async () => {
  const changes = commands.find((c) => c.command === 'update' && c.resource === 'page')!;
  const update = (ui: unknown) =>
    ctx({ pageId: 'original', version: 4, workspaceId: 'space-a2ui', ui: JSON.stringify(ui) }, host);
  const a = plan('units'),
    b = plan('items');
  const input = pageInput([a, b]);
  assert.throws(() => changes.validate!(update(input)), /read-evidence/);
  const first = receipt(a.query);
  const partial = {
    ...input,
    datasets: [
      { ...first.dataset, rows: [] },
      { ...b.query.dataset, rows: [] },
    ],
    sources: [
      first.source,
      { id: 'pending_items', datasetIds: ['items'], kind: 'query', description: 'Unavailable' },
    ],
    ui: input.ui.map((n) => ({ ...n, failedData: true })),
  };
  const awaitingArticle = { id: 'article', _type: 'Text', text: '', failedData: true };
  const preview: any = await changes.dryRun!(update({ ...partial, ui: [...partial.ui, awaitingArticle] }));
  assert.deepEqual(preview.body.ui.ui[2], awaitingArticle);
  const recovered = {
    ...partial,
    datasets: [first.dataset],
    sources: [first.source],
    ui: [partial.ui[0], awaitingArticle],
  };
  await withMockWorkspaceApi(
    host,
    (_url, init) => {
      const { ui } = JSON.parse(String(init?.body));
      assert.equal(ui.ui[0].failedData, undefined);
      assert.deepEqual(ui.ui[1], awaitingArticle);
      return success({ pageId: 'original', version: 5 });
    },
    async () => {
      const result: any = await changes.execute(update(recovered));
      assert.equal(result.complete, false);
      assert.equal(result.dataStatus, 'partial');
      assert.deepEqual(result.unresolvedBlocks, ['article']);
      assert.deepEqual(result.results, [{ datasetId: 'units', rows: first.dataset.rows.length }]);
    },
  );
  assert.equal(preview.body.ui.ui[0].failedData, undefined);
  assert.equal(preview.body.ui.ui[1].failedData, true);
  assert.equal(JSON.stringify(preview).includes('retry_'), false);
  assert.throws(
    () => changes.validate!(update({ ...partial, ui: [{ ...partial.ui[0], pendingData: true }] })),
    /conflicting/,
  );
});

test('inline mapping rejects malformed or oversized JSON and mixed or incomplete workspace sources before a write', () => {
  const bind = commands.find((c) => c.resource === 'page' && c.command === 'datasource-bind')!;
  const value = plan('cases').query.mapping;
  const submit = (mapping: string) => bind.validate!(ctx({ workspaceId: 'space-a2ui', pageId: 'p', version: 4, mapping }, host));
  assert.doesNotThrow(() => submit('  ' + JSON.stringify(value)));
  for (const invalid of [
    { ...value, tableName: '' }, { ...value, sceneId: undefined }, { ...value, datasetId: 'bad/id' },
    { ...value, sql: 'select 1' }, { ...value, projectId: 10 }, { ...value, ownerScope: 'unknown' },
    { ...value, limit: 1001 }, { ...value, columnMap: { key: false } },
  ]) assert.throws(() => submit(JSON.stringify(invalid)), /app-table|mapping/);
  assert.throws(() => submit('{'), /mapping/);
  assert.throws(() => submit('{' + ' '.repeat(32767) + '}'), /mapping.*size/);
});

test('fresh recovery requires the same completed server operation, never an old, partial or mismatched result', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const original = plan('detail').query;
  const query = { ...original, fresh: true, requestId: 'same-request' };
  let response: Record<string, unknown> = {};
  await withMockWorkspaceApi(host, () => success({ ...receipt(original), used: 'existing', ...response }), async () => {
    const read = () => executeReadPageEvidence(ctx({ workspaceId: 'space-a2ui', queryJson: query }, host));
    const valid = { operation: 'recovered', requestId: query.requestId };
    for (response of [
      {}, { ...valid, operation: 'completed' }, { ...valid, complete: false }, { ...valid, requestId: 'other' },
      { operation: 'recovered' }, { ...valid, used: 'read', requestId: 'other' },
    ]) await assert.rejects(read(), /fresh|request ID|recovered/);
    response = valid;
    assert.equal((await read()).requestId, query.requestId);
  });
});

test('signed retries use a new explicit ID only after a known failure and retain the original ID for unknown status', async (t) => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const { setExternalCliTokenFile } = await import('../src/core/external-cli-token.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-read-retry-'));
  const token = path.join(dir, 'token.json');
  fs.writeFileSync(token, JSON.stringify({
    url: host, token: 'cli_read', taskContext: {
      version: 1, grant: 'signed.task', executionId: 'same-turn', sandboxId: 'box', companyId: 'company',
    },
  }));
  setExternalCliTokenFile(token);
  t.after(() => {
    setExternalCliTokenFile(undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const blocks = [plan('rejected'), plan('uncertain'), plan('ready')];
  const seen = new Map<string, string[]>();
  let version = 0;
  await withMockWorkspaceApi(host, (url, init) => {
    assert.equal(new Headers(init?.headers).get('x-task-cli-grant'), 'signed.task');
    if (!url.endsWith('/read-evidence')) return success({ pageId: 'saved', version: ++version });
    const b = JSON.parse(String(init?.body));
    const ids = seen.get(b.dataset.id) ?? [];
    seen.set(b.dataset.id, ids);
    ids.push(b.requestId);
    if (b.dataset.id === 'rejected' && b.requestId === ids[0]) return fail(422);
    if (b.dataset.id === 'uncertain') {
      if (ids.length === 1) return fail(502);
      assert.equal(ids[0], b.requestId);
      if (ids.length === 2) return Response.json({
        ok: true, data: { requestId: b.requestId, state: 'running', retryAfterMs: 50 },
      }, { status: 202 });
      return success({ ...receipt(b), used: 'existing', operation: 'recovered', requestId: b.requestId });
    }
    return success({ ...receipt(b), used: 'read', requestId: b.requestId, operation: 'completed' });
  }, async () => {
    const partial: any = await execute(makeContext(t, blocks));
    assert.equal(partial.failed.length, 2);
    const id = (dataset: string) => seen.get(dataset)![0];
    const rejected = partial.failed.find((d: any) => d.datasetId === 'rejected');
    const uncertain = partial.failed.find((d: any) => d.datasetId === 'uncertain');
    assert.equal(rejected.requestId, id('rejected'));
    assert.match(rejected.message, /new.*requestId/i);
    assert.equal(uncertain.requestId, id('uncertain'));
    assert.match(uncertain.message, /same.*requestId/i);
    const read = (index: number, requestId?: string) => executeReadPageEvidence(ctx({
      workspaceId: 'space-a2ui', queryJson: { ...blocks[index].query, ...(requestId && { requestId }) },
    }, host), { wait: async () => {} });
    await assert.rejects(read(0), (e: any) => {
      assert.equal(e.details.requestId, rejected.requestId);
      assert.match(e.hint, /new.*requestId/i);
      return true;
    });
    const retried = await read(0, 'rejected_attempt_2');
    assert.equal(retried.requestId, 'rejected_attempt_2');
    const reconnected = await read(1, uncertain.requestId);
    assert.equal(reconnected.operation, 'recovered');
    assert.deepEqual(seen.get('rejected'), [id('rejected'), id('rejected'), 'rejected_attempt_2']);
    assert.deepEqual(seen.get('uncertain'), [id('uncertain'), id('uncertain'), id('uncertain')]);
    assert.equal(seen.get('ready')!.length, 1);
    assert.equal(version, 4);
  });
});

test('both direct reads and progressive creation reject a retired source before sending any request', () => {
  const block = plan('inventory');
  const mapping = { kind: 'csv-window', key: 'inventory', datasetId: 'inventory', primaryKey: 'person', files: ['data.csv'] };
  const read = commands.find((c) => c.command === 'read-evidence')!;
  assert.throws(() => read.validate!(ctx({ queryJson: { ...block.query, mapping } }, host)), /dataset source/);
  const definition = pageInput([{ ...block, query: { ...block.query, mapping } }]);
  const command = commands.find((c) => c.resource === 'page' && c.command === 'create')!;
  assert.throws(() => command.validate!(ctx({ ui: JSON.stringify(definition) }, host)), /dataset source/);
});

const priorQueryId = 'ev1_' + 'a'.repeat(24) + '_' + 'b'.repeat(16) + '_' + 'c'.repeat(43);
function warehouseBlock(id: string, table: string, basedOn?: Record<string, unknown>) {
  const { dataset } = plan(id).query;
  const mapping = {
    kind: 'warehouse-sql', projectId: 7, key: id, datasetId: id,
    sql: 'SELECT person FROM ' + table,
  };
  return { title: id, query: { dataset, mapping, ...(basedOn && { basedOn }) } };
}

test('read-evidence and create carry the selected historical reference, never silently mix it with a fresh read or a replay', async (t) => {
  const prior = { queryId: priorQueryId, fields: ['eligibility'] };
  const block = warehouseBlock('eligible', 'hive.support.cases', prior);
  const projection = 'COUNT(DISTINCT CASE WHEN eligibility = 0 THEN org_id END) AS active';
  const range = " FROM hive.support.cases WHERE opened >= '2026-12-01' AND opened < '2026-12-07' GROUP BY status";
  block.query.mapping.sql = 'SELECT status, ' + projection + range;
  block.query.dataset.columns = [
    { key: 'status', type: 'string', label: 'Status', nullable: false },
    { key: 'active', type: 'number', label: 'Active', nullable: false },
  ];
  const read = commands.find((c) => c.command === 'read-evidence')!;
  const target = { workspaceId: 'space-a2ui' };
  const requests: any[] = [];
  await withMockWorkspaceApi(host, (url, init) => {
    const b = JSON.parse(String(init?.body));
    if (url.endsWith('/read-evidence')) {
      requests.push(b);
      const values = { status: 'open', active: 2, ...(b.basedOn.includeBase && { total: 3 }) };
      return success({ ...receipt(b), dataset: { ...b.dataset, rows: [{ rowId: 'a', values }] } });
    }
    assert.doesNotMatch(JSON.stringify(b), /eligibility|basedOn|sourceIds|ev1_a{24}/);
    return success({ pageId: 'single', version: (b.version ?? 0) + 1 });
  }, async () => {
    const run = (extra: Record<string, unknown>) =>
      read.execute(ctx({ ...target, queryJson: { ...block.query, ...extra } }, host));
    for (const extra of [
      { fresh: true },
      { reuse: { ...receipt(plan('eligible').query), reuseProof: 'd'.repeat(43) } },
      { mapping: plan('eligible').query.mapping },
      { basedOn: { ...prior, queryId: 'other' } },
      { basedOn: { queryId: priorQueryId, field: 'eligibility' } },
      ...[[], ['joined.key'], ['ok', 'ok'], ['ok', 'OK'], ['x', 1], 'eligibility',
        Array.from({ length: 21 }, (_, i) => 'f' + i),
      ].map((fields) => ({ basedOn: { ...prior, fields } })),
      { basedOn: { ...prior, includeBase: false } },
      { basedOn: { ...prior, arbitrary: true } },
      { mapping: { ...block.query.mapping, params: { switch: true } } },
      { params: { switch: true } },
    ]) await assert.rejects(run(extra), /basedOn/);
    assert.equal(requests.length, 0);
    await run({});
    const both = { ...prior, includeBase: true };
    await run({
      basedOn: both,
      mapping: { ...block.query.mapping, sql: 'SELECT status, COUNT(DISTINCT org_id) AS total, ' + projection + range },
      dataset: {
        ...block.query.dataset,
        columns: [...block.query.dataset.columns, { key: 'total', type: 'number', label: 'Total', nullable: false }],
      },
    });
    const result: any = await execute(makeContext(t, [block]));
    assert.equal(result.complete, true);
    assert.deepEqual(requests.map((r) => r.basedOn), [prior, both, prior]);
    assert.ok(requests.every((r) => !r.reuse && !r.fresh));
    assert.deepEqual(requests.map((r) => r.mapping.sql.includes(' AS total')), [false, true, false]);
    assert.ok(requests.every((r) => r.mapping.sql.endsWith(range)));
  });
});

function reportBlock(id: string, reportId: number, projectId = 5) {
  const { dataset } = plan(id).query;
  const mapping = {
    kind: 'ae-report', projectId, key: id, datasetId: id, fingerprint: 'a'.repeat(64),
    mapping: { datasetId: id, reportId, scope: 'detail', titles: ['User'], columns: { person: 0 }, keyColumns: ['person'] },
  };
  return { title: id, query: { dataset, mapping } };
}

const appRef = (id: string) => ({ kind: 'app-table', id: 'service/' + id });
const tableRef = (id: string, projectId = 7) => ({ kind: 'warehouse-sql', projectId, id });
const reportRef = (id: string, projectId = 5) => ({ kind: 'ae-report', projectId, id });

test('independent page reads never disclose the other blocks to a data source or store their parameters', async (t) => {
  for (const [blocks, ids] of [
    [[plan('cases'), plan('agents')], [appRef('cases'), appRef('agents')]],
    [[reportBlock('cases', 7), reportBlock('agents', 11)], [reportRef('7'), reportRef('11')]],
    [[reportBlock('cases', 7, 5), reportBlock('agents', 7, 6)], [reportRef('7'), reportRef('7', 6)]],
    [[warehouseBlock('people', '"hive"."ops"."people" AS t'), warehouseBlock('teams', 'hive.ops.teams')], [tableRef('hive.ops.people'), tableRef('hive.ops.teams')]],
    [[warehouseBlock('team', 'hive.ops.teams'), warehouseBlock('all', 'hive.ops.teams')], undefined],
    [[warehouseBlock('spaced', '"hive"."field ops"."case ids"'), warehouseBlock('log', 'hive.ops.Log')], [tableRef('hive.field ops.case ids'), tableRef('hive.ops.Log')]],
    [[warehouseBlock('cn', '"hive"."运维"."服务工单"'), warehouseBlock('it', 'hive.Ops.工单')], [tableRef('hive.运维.服务工单'), tableRef('hive.Ops.工单')]],
    [[warehouseBlock('one', '"hive"."space.name"."customers"'), warehouseBlock('two', 'hive.space."name.customers"')], [tableRef('hive."space.name".customers'), tableRef('hive.space."name.customers"')]],
    [[warehouseBlock('one', '"hive"."space""name"."customers"'), plan('two')], [tableRef('hive."space""name".customers'), appRef('two')]],
  ] as const) {
    const reads: any[] = [];
    await withMockWorkspaceApi(host, (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        reads.push(b.sourceIds);
        return success(receipt(b));
      }
      assert.doesNotMatch(JSON.stringify(b), /sourceIds|hive\.ops/);
      return success({ pageId: 'multi', version: (b.version ?? 0) + 1 });
    }, async () => {
      const result: any = await execute(makeContext(t, [...blocks]));
      assert.equal(result.complete, true);
      assert.deepEqual(reads, [undefined, undefined]);
      assert.equal(blocks.length, ids?.length ?? 2);
    });
  }
});

test('read-evidence validates a multi-source selection and refuses incomplete results including ordinary fresh requests', async () => {
  const read = commands.find((c) => c.command === 'read-evidence')!;
  const first = plan('items').query;
  const sourceIds = [appRef('items'), appRef('summary')];
  const calls: any[] = [];
  await withMockWorkspaceApi(host, (_url, init) => {
    const b = JSON.parse(String(init?.body));
    calls.push(b);
    return success({ ...receipt(b), complete: false });
  }, async () => {
    const run = (extra: Record<string, unknown>) =>
      read.execute(ctx({ workspaceId: 'space-a2ui', queryJson: { ...first, ...extra } }, host));
    const asset = { kind: 'asset', id: 'inbox/a.json' };
    for (const invalid of [
      [], 'service/items', ['service/items'], [appRef('other')], [sourceIds[0], { id: 'service/items', kind: 'app-table' }],
      [sourceIds[0], ...Array.from({ length: 20 }, (_, i) => appRef('item' + i))],
      ...[
        'service/summary', null, { kind: 'shell', id: 'script.js' }, { ...appRef('orders'), projectId: 6 },
        appRef('nested/name'), appRef(''), reportRef('0'), reportRef('0123'), reportRef('9', -1),
        { ...reportRef('1'), id: 1 }, { ...reportRef('1'), sql: 'SELECT 1' },
        tableRef('x'.repeat(1025)), tableRef('hive.b.c.d'), tableRef('hive.b..c'),
        tableRef('hive.b."c'), tableRef('hive.b.c WHERE 1=1'), tableRef('area', 0),
        { ...tableRef('alpha'), projectId: '7' }, { ...tableRef('q'), field: 'a' },
        { kind: 'csv-window', files: ['data.csv'] }, { ...asset, files: ['b.json'] },
        { ...asset, id: '/secret.json' }, { ...asset, id: 'a/../b.json' }, { ...asset, id: 'a.csv' },
      ].map((other) => [sourceIds[0], other]),
    ]) await assert.rejects(run({ sourceIds: invalid }), /sourceIds/);
    assert.equal(calls.length, 0);
    await assert.rejects(run({ sourceIds }), /complete/i);
    await assert.rejects(run({ sourceIds, fresh: true }), /complete/i);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].sourceIds, sourceIds);
    assert.ok(calls[1].fresh);
  });
});

test('a record edit question is a pending decision and never a committed binding receipt', async () => {
  const { bindPageSource } = await import('../src/commands/workspace/page/index.ts');
  const recordEditQuestion = { questions: [{
    header: 'AE_EDIT', question: 'Enable editing?', multiSelect: false,
    options: [{ label: 'Enable', description: 'Confirmation 123456abcdef' }, { label: 'Keep read-only' }],
  }] };
  const preview = { preview: true, pageId: 'a', version: 4, recordEditQuestion };
  const changes: any[] = [];
  let next: any = preview;
  await withMockWorkspaceApi(host, (url, init) => {
    assert.ok(url.endsWith('/pages/a/datasources/bind'));
    changes.push(JSON.parse(String(init?.body)));
    return success(next);
  }, async () => {
    const request = (recordMode = 'edit') => bindPageSource.execute(ctx({
      workspaceId: 'space-a2ui', pageId: 'a', version: 4,
      mapping: JSON.stringify({ ...plan('tickets').query.mapping, recordMode }),
    }, host));
    const first: any = await request();
    assert.deepEqual(first.recordEditQuestion, recordEditQuestion);
    assert.equal(first.pageReceipt, undefined);
    assert.equal(changes.length, 1);
    await assert.rejects(request('read'), /confirmation/i);
    for (next of [{ ...preview, version: 5 }, { ...preview, recordEditQuestion: null }, { ...preview, preview: false }])
      await assert.rejects(request(), /confirmation/i);
    next = { version: 5, pageId: 'a' };
    const committed: any = await request();
    assert.deepEqual(committed.pageReceipt.pages, [{ action: 'bound', pageId: 'a', version: 5 }]);
    assert.deepEqual(changes.at(-1), changes[0]);
  });
});

test('a standalone read rejects a missing or mismatched source and incomplete rows', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const first = plan('ops').query;
  const { dataset, source } = receipt(first);
  let response: Record<string, unknown> = {};
  let reads = 0;
  await withMockWorkspaceApi(host, () => {
    reads++;
    return success({ ...receipt(first), ...response });
  }, async () => {
    const read = () => executeReadPageEvidence(ctx({
      workspaceId: 'space-a2ui', queryJson: first,
    }, host));
    for (response of [
      { source: null },
      { source: { ...source, datasetIds: ['other'] } },
      { source: { ...source, queryId: 'ev1_invalid' } },
      { source: { ...source, reading: { ...source.reading, complete: false } } },
      { source: { ...source, reading: { ...source.reading, rows: 2 } } },
      { dataset: { ...dataset, rows: null } },
      { dataset: { ...dataset, id: 'other' } },
    ]) await assert.rejects(read(), /signed|source|dataset/i);
    response = {};
    assert.deepEqual((await read()).dataset, dataset);
    assert.equal(reads, 8);
  });
});

test('a mixed page sends only the current object on each concurrent read, keeps an independent success on failure', async (t) => {
  const prior = { queryId: priorQueryId, fields: ['eligible', 'priority'], includeBase: true };
  const table = warehouseBlock('warehouse', '"warehouse"."team.ops"."items"', prior);
  table.query.mapping.sql = 'SELECT team AS person, COUNT(DISTINCT org) AS total, ' +
    'COUNT(DISTINCT CASE WHEN eligible = 0 THEN org END) AS active, ' +
    'COUNT(DISTINCT CASE WHEN priority = 1 THEN org END) AS urgent FROM "warehouse"."team.ops"."items" GROUP BY team';
  table.query.dataset.columns.push(
    { key: 'total', label: 'All', type: 'number', nullable: false },
    { key: 'active', label: 'Active', type: 'number', nullable: false },
    { key: 'urgent', label: 'Urgent', type: 'number', nullable: false },
  );
  const asset = (id: string) => ({
    title: id, query: {
      dataset: plan(id).query.dataset,
      mapping: { kind: 'asset', key: id, datasetId: id, assetPath: 'docs/' + id + '.json' },
    },
  });
  const another = plan('detail');
  another.query.mapping.tableName = 'cases';
  const blocks = [table, reportBlock('stats', 7), plan('cases'), asset('history'), asset('summary'), another];
  const reads: any[] = [];
  const writes: any[] = [];
  let ready!: () => void;
  const allStarted = new Promise<void>((resolve) => { ready = resolve; });
  const timer = setTimeout(ready, 2000);
  t.after(() => clearTimeout(timer));
  await withMockWorkspaceApi(host, async (url, init) => {
    const b = JSON.parse(String(init?.body));
    if (url.endsWith('/read-evidence')) {
      reads.push(b);
      if (reads.length === blocks.length) ready();
      await allStarted;
      if (b.mapping.assetPath === 'docs/summary.json') return fail(502);
      const original = receipt(b);
      if (b.mapping.kind === 'warehouse-sql')
        Object.assign(original.dataset.rows[0].values, { person: 'A', total: 3, active: 2, urgent: 1 });
      return success(original);
    }
    assert.doesNotMatch(JSON.stringify(b), /sourceIds|basedOn|docs\/(summary|history)|team\.ops|service\/cases/);
    assert.equal(reads.length, writes.length === 0 ? 0 : blocks.length);
    writes.push(b);
    return success({ pageId: 'mixed', version: (b.version ?? 0) + 1 });
  }, async () => {
    const result: any = await execute(makeContext(t, blocks));
    assert.equal(reads.length, blocks.length);
    for (const read of reads) {
      assert.equal(read.sourceIds, undefined);
      assert.deepEqual(read.basedOn, read.dataset.id === 'warehouse' ? prior : undefined);
    }
    assert.equal(result.complete, false);
    assert.deepEqual(result.failed.map((failure: any) => failure.datasetId), ['summary']);
    const last = writes.at(-1).ui;
    assert.deepEqual(last.datasets.map((d: any) => d.rows.length), [1, 1, 1, 1, 0, 1]);
    assert.equal(last.ui[4].failedData, true);
    assert.equal(last.ui[0].failedData, undefined);
    assert.deepEqual(last.datasets[0].rows[0].values, { person: 'A', total: 3, active: 2, urgent: 1 });
  });
});

test('an ambiguous SQL source is never guessed while declaring a mixed page', async (t) => {
  const joined = warehouseBlock('joined', 'hive.ops.one t JOIN hive.ops.two s ON t.ref = s.ref');
  const complex = warehouseBlock('complex', '(SELECT person FROM hive.ops.known) x');
  const read = commands.find((c) => c.command === 'read-evidence')!;
  for (const block of [joined, complex]) {
    assert.doesNotThrow(() => commands.find((c) => c.resource === 'page' && c.command === 'create')!.validate!(makeContext(t, [block, plan('cases')])));
    assert.doesNotThrow(() => read.validate!(ctx({ workspaceId: 'space-a2ui', queryJson: block.query }, host)));
  }
});

test('follow-ups keep real Unicode identifiers and normalize only warehouse reference quotes', async () => {
  const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
  const basedOn = { queryId: priorQueryId, fields: ['有效_值2', 'priority'] };
  const query = warehouseBlock('ticket', '"hive"."实施"."Case数据"', basedOn).query;
  query.mapping.sql = 'SELECT COUNT(DISTINCT CASE WHEN "有效_值2" = 0 THEN org END) AS person, ' +
    'COUNT(DISTINCT CASE WHEN priority = 1 THEN org END) AS urgent FROM ' +
    '"hive"."实施"."Case数据" WHERE "类别" = ' + "'From the web'";
  query.dataset.columns[0].type = 'number';
  query.dataset.columns.push({ key: 'urgent', label: 'Urgent', type: 'number', nullable: false });
  const sourceIds = [tableRef('hive.实施.Case数据'), appRef('cases')];
  let calls = 0;
  await withMockWorkspaceApi(host, (_url, init) => {
    calls++;
    const b = JSON.parse(String(init?.body));
    assert.deepEqual(b.sourceIds, sourceIds);
    assert.deepEqual(b.basedOn, basedOn);
    assert.equal(b.mapping.sql, query.mapping.sql);
    assert.ok(!b.mapping.sql.includes('COUNT(DISTINCT org)'));
    return success({ ...receipt(b), dataset: { ...b.dataset, rows: [{ rowId: 'a', values: { person: 2, urgent: 1 } }] } });
  }, async () => {
    const run = (extra: Record<string, unknown>) => executeReadPageEvidence(ctx({
      workspaceId: 'space-a2ui', queryJson: { ...query, sourceIds, ...extra },
    }, host));
    for (const field of ['3效', '有效-值', '有效;DELETE', '有效\n值', 'X'.repeat(129)])
      await assert.rejects(run({ basedOn: { ...basedOn, fields: ['priority', field] } }), /basedOn/);
    await assert.rejects(run({ sourceIds: [tableRef('hive.实施.Case数据', 17)] }), /sourceIds/);
    await assert.rejects(run({ sourceIds: [sourceIds[0], tableRef('"hive"."实施"."Case数据"')] }), /sourceIds/);
    await run({});
    assert.equal(calls, 1);
    const read = commands.find((c) => c.command === 'read-evidence')!;
    assert.doesNotThrow(() => read.validate!(ctx({ workspaceId: 'space-a2ui', queryJson: query }, host)));
  });
});

test('a confirmed missing column points at its declared position, unknown gateway status still requires the same requestId', async (t) => {
  let readCount = 0;
  await withMockWorkspaceApi(host, (url, init) => {
    const b = JSON.parse(String(init?.body));
    if (!url.endsWith('/read-evidence')) return success({pageId:'column-check',version:(b.version ?? 0)+1});
    readCount++;
    if (b.dataset.id === 'missing') return Response.json({ok:false,error:{code:'WORKSPACE_PAGE_INVALID_RESULT',type:'validation',message:'Check dataset.columns[2] alias'}},{status:422});
    return fail(502);
  }, async () => {
    const result: any = await execute(makeContext(t,[plan('missing'), plan('unknown')]));
    assert.equal(readCount,2);
    const message = (id: string) => result.failed.find((f: any) => f.datasetId===id).message;
    assert.ok(message('missing').includes('dataset.columns[2]'));
    assert.match(message('missing'), /Result columns do not match/);
    assert.ok(!message('missing').includes('unconfirmed'));
    assert.ok(message('unknown').includes('same requestId'));
  });
});

test('page create reads a fetched document once, then publishes the signed rows only', async (t) => {
  const base = plan('observed');
  const webId = 'web_' + 'a'.repeat(32);
  const mapping = {
    key: 'webSource',
    datasetId: 'observed',
    kind: 'web',
    webId,
    records: [{ person: 'visitor' }, { person: 'member' }],
  };
  const block = { ...base, query: { ...base.query, mapping } };
  const calls: string[] = [];
  const verified = receipt(base.query);
  const source = {
    ...verified.source,
    id: mapping.key,
    reading: { ...verified.source.reading, publicWeb: true, rows: 2, recordSet: true },
  };
  const dataset = {
    ...verified.dataset,
    columns: [
      ...verified.dataset.columns,
      { key: 'webUrl', type: 'string', label: 'URL', nullable: false },
      { key: 'webExcerpt', type: 'string', label: 'Text', nullable: false },
    ],
    rows: [
      {
        rowId: 'line_1',
        values: { person: 'visitor', webUrl: 'https://example.org', webExcerpt: 'visitor' },
      },
      { rowId: 'line_2', values: { person: 'member', webUrl: 'https://example.org', webExcerpt: 'member' } },
    ],
  };
  const definition = pageInput([block]);
  const table = definition.ui[0];
  const metric = {
    _type: 'Metrics',
    id: 'records',
    datasetId: 'observed',
    items: [{ id: 'seen', label: 'Seen', operation: 'countRows' }],
  };
  const summary = {
    _type: 'Text',
    id: 'summary',
    text: 'visitor',
    evidence: [{ sourceId: mapping.key, blockId: table.id, quotes: ['visitor'] }],
  };
  const file = makeContext(t, [block]).str('ui');
  fs.writeFileSync(file.slice(1), JSON.stringify({ ...definition, ui: [table, metric, summary] }));
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        calls.push('read');
        assert.deepEqual(b.mapping, mapping);
        return success({ ...verified, source, dataset });
      }
      assert.ok(!JSON.stringify(b).includes(webId));
      if (url.endsWith('/pages')) {
        assert.equal(parseInteractiveView(b.ui).ok, true);
        assert.deepEqual(b.ui.ui[0].columns, ['person', 'webUrl', 'webExcerpt']);
        assert.equal(b.ui.ui[2].pendingData, true);
        assert.ok(!JSON.stringify(b.ui).includes('visitor'));
        calls.push('create');
        return success({ pageId: 'saved', version: 1 });
      }
      assert.ok(url.endsWith('/pages/saved'));
      assert.deepEqual(b.ui.sources, [source]);
      assert.deepEqual(b.ui.datasets, [dataset]);
      assert.equal(parseInteractiveView(b.ui).ok, true);
      assert.deepEqual(b.ui.ui[2], summary);
      calls.push('update');
      return success({ pageId: 'saved', version: 2 });
    },
    async () => {
      await execute(ctx({ ui: file, pageKey: 'web-count', workspaceId: 'space-a2ui' }, host));
      assert.deepEqual(calls, ['create', 'read', 'update']);
      for (const invalid of [
        { webId: undefined },
        { body: 'forged' },
        { records: [{ person: 2 }] },
        { records: [{ other: 'text' }] },
      ]) {
        assert.throws(() =>
          execute(
            makeContext(t, [{ ...base, query: { ...base.query, mapping: { ...mapping, ...invalid } } }]),
          ),
        );
      }
      assert.deepEqual(calls, ['create', 'read', 'update']);
    },
  );
});

test('failed web evidence leaves dependent text blank and cannot turn body chunks into records', async (t) => {
  const base = plan('original');
  const mapping = { key: 'doc', datasetId: 'original', kind: 'web', webId: 'web_' + 'e'.repeat(32) };
  const block = {
    ...base,
    query: {
      mapping,
      dataset: {
        id: 'original',
        columns: ['url', 'excerpt'].map((key) => ({ key, type: 'string', label: key, nullable: false })),
      },
    },
  };
  const def = pageInput([block]);
  const file = makeContext(t, [block]).str('ui');
  const summary = {
    _type: 'Text',
    id: 'summary',
    text: 'Unsupported claim',
    evidence: [{ sourceId: 'doc', blockId: 'table_0' }],
  };
  fs.writeFileSync(file.slice(1), JSON.stringify({ ...def, ui: [...def.ui, summary] }));
  const states: string[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) return fail(410);
      assert.deepEqual(b.ui.ui[0].columns, ['url', 'excerpt']);
      assert.ok(!JSON.stringify(b.ui).includes(summary.text));
      states.push(b.ui.ui[1].pendingData ? 'pending' : b.ui.ui[1].failedData ? 'failed' : 'unexpected');
      return success({ pageId: 'saved', version: (b.version ?? 0) + 1 });
    },
    async () => {
      await execute(ctx({ ui: file, pageKey: 'raw-web', workspaceId: 'space-a2ui' }, host));
      assert.deepEqual(states, ['pending', 'failed']);
    },
  );
});

test('a pinned card only requests signed restoration on its own page, never an unrestricted update', async (t) => {
  const home = process.env.HOME;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-restoration-'));
  process.env.HOME = dir;
  t.after(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const context = commands.find((c) => c.resource === 'page' && c.command === 'context')!;
  const update = commands.find((c) => c.resource === 'page' && c.command === 'update')!;
  const input = pageInput([plan('units')]);
  const result = receipt(plan('units').query);
  const ui = JSON.stringify({
    ...input,
    datasets: [result.dataset],
    sources: [result.source],
    ui: [{ ...input.ui[0], failedData: true }],
  });
  const selection = { pageId: 'a', version: 4, blockId: input.ui[0].id };
  const writes: any[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      if (url.endsWith('/pages/session-context')) {
        return success({ spaceId: 'space-a2ui', userId: 'writer', companyId: 'team', conversationId: 'current', selection });
      }
      writes.push(JSON.parse(String(init?.body)));
      return success({ pageId: 'a', version: 5 });
    },
    async () => {
      const workspaceId = 'space-a2ui';
      const { targetKey }: any = await context.execute(ctx({ workspaceId }, host));
      assert.ok(targetKey);
      const args = { targetKey, workspaceId, version: 4, pageId: 'a' };
      await assert.rejects(update.execute(ctx({ ...args, title: 'wrong' }, host)), /target/);
      await assert.rejects(update.execute(ctx({ ...args, pageId: 'b', ui }, host)), /target/);
      await assert.rejects(update.execute(ctx({ ...args, version: 3, ui }, host)), /target/);
      await update.execute(ctx({ ...args, ui }, host));
      assert.equal(writes.length, 1);
      assert.ok(selection.blockId);
      assert.equal(writes[0].retryBlockId, selection.blockId);
      assert.equal(writes[0].ui.ui[0].failedData, undefined);
      assert.equal(writes[0].expectedReader.userId, 'writer');
    },
  );
});

test('web mismatch is definitive, then replace the source and schema on the same page without touching the other result', async () => {
  const web = (key: string, field: string) => ({
    title: 'Observations',
    query: {
      mapping: {
        kind: 'web',
        key,
        datasetId: 'observed',
        webId: 'web_' + key.repeat(32),
        records: [{ [field]: 'Unit A' }],
      },
      dataset: { id: 'observed', columns: [{ key: field, label: field, type: 'string', nullable: false }] },
    },
  });
  const initial = web('a', 'person');
  const changed = web('b', 'unit');
  const data = { workspaceId: 'space-a2ui' };
  let saved: any,
    version = 0,
    creates = 0;
  const calls: string[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        calls.push(b.mapping.key);
        if (b.mapping.key === 'a')
          return Response.json(
            {
              ok: false,
              error: {
                type: 'validation',
                code: 'WORKSPACE_WEB_EVIDENCE_MISMATCH',
                message: 'Raw upstream details',
              },
            },
            { status: 409 },
          );
        if (b.mapping.key === 'b') {
          const verified = receipt(plan('observed').query);
          return success({
            ...verified,
            dataset: {
              ...b.dataset,
              columns: [
                ...b.dataset.columns,
                { key: 'webUrl', label: 'URL', type: 'string', nullable: false },
                { key: 'webExcerpt', label: 'Text', type: 'string', nullable: false },
              ],
              rows: [
                {
                  rowId: 'line_1',
                  values: { unit: 'Unit A', webUrl: 'https://example.org', webExcerpt: 'Unit A' },
                },
              ],
            },
            source: {
              ...verified.source,
              id: 'b',
              reading: { ...verified.source.reading, recordSet: true, publicWeb: true },
            },
          });
        }
        return success(receipt(b));
      }
      if (url.endsWith('/pages')) creates++;
      else {
        assert.ok(url.endsWith('/pages/original'));
        assert.equal(b.version, version);
      }
      saved = b.ui;
      return success({ pageId: 'original', version: ++version });
    },
    async () => {
      const result: any = await execute(
        ctx({ ...data, ui: JSON.stringify(pageInput([initial, plan('ready')])) }, host),
      );
      assert.equal(result.complete, false);
      assert.equal(result.dataStatus, 'partial');
      assert.equal(result.failed[0].code, 'WORKSPACE_WEB_EVIDENCE_MISMATCH');
      assert.equal(saved.sources[0].readIssue, 'web_mismatch');
      assert.match(result.failed[0].message, /record/);
      assert.doesNotMatch(result.failed[0].message, /Raw upstream/);
      assert.doesNotMatch(result.failed[0].message, /unconfirmed/i);
      assert.match(result.next, /page update .*original .*3/);
      const other = structuredClone(saved.datasets[1]);
      const update = commands.find((c) => c.resource === 'page' && c.command === 'update')!;
      const replacement = pageInput([changed]);
      const { executeReadPageEvidence } = await import('../src/commands/workspace/page/query-evidence.ts');
      const verified = await executeReadPageEvidence(ctx({ ...data, queryJson: changed.query }, host));
      saved.datasets[0] = verified.dataset;
      saved.sources[0] = verified.source;
      saved.ui[0] = replacement.ui[0];
      const restored: any = await update.execute(
        ctx({ ...data, pageId: result.pageId, version: result.version, ui: JSON.stringify(saved) }, host),
      );
      assert.equal(restored.version, 4);
      assert.equal(restored.dataStatus, 'ready');
      assert.equal(creates, 1);
      assert.equal(calls.length, 3);
      assert.deepEqual(saved.datasets[1], other);
      assert.equal(saved.datasets[0].rows[0].values.unit, 'Unit A');
      assert.equal(saved.sources[0].id, 'b');
      assert.equal(saved.ui[0].failedData, undefined);
      assert.ok(!JSON.stringify(saved).includes('webId'));
    },
  );
});

for (const [code, status, expected] of [
  ['WORKSPACE_WEB_EVIDENCE_MISMATCH', 409, 'failed'],
  ['WORKSPACE_PAGE_CONFLICT', 409, 'failed'],
  ['WORKSPACE_PAGE_READ_UNCONFIRMED', 409, 'unconfirmed'],
  ['GATEWAY_ERROR', 502, 'unconfirmed'],
  ['ok', 200, 'empty'],
] as const)
  test('one-source receipt distinguishes ' + expected + ' from a populated page', async (t) => {
    await withMockWorkspaceApi(
      host,
      (url, init) => {
        const b = JSON.parse(String(init?.body));
        if (url.endsWith('/read-evidence')) {
          if (status !== 200)
            return Response.json(
              { ok: false, error: { type: 'api', code, message: 'Read rejected' } },
              { status },
            );
          const empty = receipt(b);
          empty.dataset.rows = [];
          empty.source.reading.rows = 0;
          return success(empty);
        }
        assert.equal(b.ui.summary, undefined);
        return success({ pageId: 'chosen', version: (b.version || 0) + 1 });
      },
      async () => {
        const ui = { ...pageInput([plan('items')]), summary: '50 observations' };
        const result: any = await execute(ctx({ ui: JSON.stringify(ui), workspaceId: 'space-a2ui' }, host));
        assert.equal(result.dataStatus, expected);
        assert.equal(result.complete, expected === 'empty');
        assert.equal(result.pageId, 'chosen');
        assert.equal(result.version, 2);
        if (expected === 'empty') assert.deepEqual(result.results, [{ datasetId: 'items', rows: 0 }]);
        else assert.match(result.next, /chosen/);
      },
    );
  });

test('an external turn creates separate pages by key and forwards retries to the service', async (t) => {
  const ui = fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8');
  const identity = {
    CODEX_THREAD_ID: 'multi-page-session',
    TA_CLI_AGENT_SESSION_ID: 'multi-page-session',
    TA_CLI_AGENT_TURN_ID: 'multi-page-turn',
    TE_AGENT_CONVERSATION_ID: '',
  };
  for (const [key, value] of Object.entries(identity)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const keys: string[] = [];
  await withMockWorkspaceApi(host, (url, init) => {
    assert.ok(url.endsWith('/pages'));
    const { pageKey } = JSON.parse(String(init?.body));
    const replayed = keys.includes(pageKey);
    keys.push(pageKey);
    if (pageKey === 'occupied') return Response.json({
      ok: false, error: { code: 'WORKSPACE_PAGE_KEY_IN_USE', type: 'validation', message: 'Conflict' },
    }, { status: 409 });
    return success({ pageId: pageKey, version: 1, replayed });
  }, async () => {
    const create = (pageKey: string) => execute(ctx({ workspaceId: 'space-a2ui', pageKey, ui }, host));
    await assert.rejects(create('occupied'), /different content/);
    assert.equal((await create('overview') as any).pageId, 'overview');
    assert.equal((await create('detail') as any).pageId, 'detail');
    assert.equal((await create('overview') as any).replayed, true);
    assert.deepEqual(keys, ['occupied', 'overview', 'detail', 'overview']);
  });
});

test('web extracts keep useful rows, disclose AI and exclusions, and never submit a second create', async (t) => {
  const base = plan('observed');
  const records = [
    { quote: 'Ticket A\nResolved', values: { person: 'Closed' }, originals: { person: 'Resolved' } },
    { person: 'absent' },
  ];
  const mapping = { kind: 'web', key: 'doc', datasetId: 'observed', webId: 'web_' + 'b'.repeat(32), records };
  const verified = receipt(base.query);
  const webProjection = { aiRows: [1], omitted: [2] };
  const source = {
    ...verified.source,
    id: 'doc',
    reading: { ...verified.source.reading, publicWeb: true, recordSet: true, webProjection },
  };
  const dataset = {
    ...verified.dataset,
    columns: [
      ...verified.dataset.columns,
      ...['webUrl', 'webExcerpt'].map((key) => ({ key, label: key, type: 'string', nullable: false })),
    ],
    rows: [
      {
        rowId: 'record_1',
        values: { person: 'Closed', webUrl: 'https://example.org', webExcerpt: records[0].quote },
      },
    ],
  };
  const actions: string[] = [];
  await withMockWorkspaceApi(
    host,
    async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url.endsWith('/read-evidence')) {
        actions.push('read');
        assert.deepEqual(b.mapping, mapping);
        return success({ ...verified, source, dataset });
      }
      if (url.endsWith('/pages')) {
        actions.push('create');
        return success({ pageId: 'p', version: 1 });
      }
      actions.push('update');
      assert.deepEqual(b.ui.sources, [source]);
      assert.deepEqual(b.ui.datasets, [dataset]);
      return success({ pageId: 'p', version: 2 });
    },
    async () => {
      const result: any = await execute(makeContext(t, [{ ...base, query: { ...base.query, mapping } }]));
      assert.deepEqual(actions, ['create', 'read', 'update']);
      assert.equal(result.dataStatus, 'partial');
      assert.equal(result.complete, false);
      assert.deepEqual(result.results, [{ datasetId: 'observed', rows: 1, webProjection }]);
      assert.deepEqual(result.failed, []);
    },
  );
});

test('standalone batches reuse completed web hits and cannot supply a second origin or a body', (t) => {
  const base = plan('observed');
  const cmd = commands.find((c) => c.resource === 'page' && c.command === 'create');
  assert.ok(cmd?.validate);
  const webHit = { requestId: '249e12a3-71df-4de6-8a71-7e3d51b3dc9a', hitId: 2 };
  const verify = (overrides: Record<string, unknown>) => {
    const mapping = {
      kind: 'web',
      key: 'doc',
      datasetId: 'observed',
      webHit,
      records: [{ quote: 'Team A\n\nPat', values: { person: 'Pat' } }],
      ...overrides,
    };
    cmd.validate!(makeContext(t, [{ ...base, query: { ...base.query, mapping } }]));
  };
  assert.doesNotThrow(() => verify({}));
  assert.throws(() => verify({ webId: 'web_' + 'b'.repeat(32) }));
  assert.throws(() => verify({ webHit: { ...webHit, hitId: 0 } }));
  assert.throws(() => verify({ webHit: { ...webHit, body: 'pasted' } }));
});

test('web records accept wide sparse rows and verify originals against supplied values', () => {
  const read = commands.find((c) => c.resource === 'page' && c.command === 'read-evidence')!;
  const optional = Array.from({ length: 20 }, (_, index) => ({
    key: `field${index}`, type: 'number', label: `Field ${index}`, nullable: true,
  }));
  const dataset = { id: 'observed', columns: [...plan('observed').query.dataset.columns, ...optional] };
  const create = commands.find((c) => c.resource === 'page' && c.command === 'create')!;
  const verify = (records: unknown[]) => {
    const query = { dataset, mapping: { key: 'doc', kind: 'web', datasetId: dataset.id, webId: 'web_' + 'a'.repeat(32), records } };
    read.validate!(ctx({ workspaceId: 'space-a2ui', queryJson: query }, host));
    create.validate!(ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(pageInput([{ title: 'Items', query }])) }, host));
  };
  assert.doesNotThrow(() => verify([
    { person: 'Pat' }, { person: 'Jo', field0: null },
    { values: { person: 'Lee', field0: '1.20', field19: null }, originals: { field0: '120' } },
  ]));
  for (const invalid of [
    {}, { person: null }, { person: ' ' }, { person: 1 }, { person: 'Pat', extra: '1' },
    { person: 'Pat', field0: '' }, { person: 'Pat', field0: 1 },
    { values: { person: 'Pat' }, originals: { field0: '120' } },
    { values: { person: 'Pat', field0: null }, originals: { field0: '120' } },
    { values: { person: 'Pat', field0: '1.20' }, originals: { field0: ' ' } },
  ]) assert.throws(() => verify([invalid]));
});
