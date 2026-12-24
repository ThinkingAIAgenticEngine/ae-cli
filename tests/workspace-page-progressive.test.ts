import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';
import {
  createWorkspacePage,
  patchWorkspacePage,
  readPageEvidence,
  updateWorkspacePage,
} from '../src/commands/workspace/page/index.ts';
import { dataReceipt, preparePageDefinition } from '../src/commands/workspace/page/progressive.ts';
import { validateEvidenceInput } from '../src/commands/workspace/page/evidence-input.ts';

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
    fs.writeFileSync(path.join(root, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'cli_test' }));
    process.env.SANDBOX_RUNTIME_ROOT = root;
    delete process.env.TE_CLAUDE_BASE_PATH;
    clearCliToken(host);
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/token/renew')) return Response.json({ return_code: 0 });
      if (url.includes('/target?')) {
        return Response.json({ ok: true, data: { agentSpaceId: 'space-a2ui', spaceType: 'shared', role: 'MEMBER' } });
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

const sampleColumns = [
  { key: 'name', label: 'Name', type: 'string', nullable: false },
  { key: 'amount', label: 'Amount', type: 'number', nullable: false, additive: true },
];

const editableAppTablePage = {
  schemaVersion: 3,
  kind: 'interactive',
  title: 'Editable Tracker',
  datasets: [
    {
      id: 'items',
      columns: sampleColumns,
      query: {
        mapping: {
          kind: 'app-table',
          key: 'items_src',
          datasetId: 'items',
          sceneId: 'ops',
          tableName: 'tasks',
          recordMode: 'edit',
        },
      },
    },
  ],
  sources: [],
  ui: [
    {
      id: 'items_table',
      _type: 'Table',
      title: 'Items',
      datasetId: 'items',
      columns: ['name', 'amount'],
    },
  ],
  actions: [],
};

test('page create submits datasets[].query and editable app-table atomically in one POST /pages call', async () => {
  const calls: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  await withMockWorkspaceApi(
    'http://workspace-a2ui.local',
    async (url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ method: init?.method ?? 'GET', url, body });
      return Response.json(
        {
          ok: true,
          data: {
            pageId: 'page_1',
            version: 1,
            url: '/workspace/resident?agentSpaceId=space-a2ui&pageId=page_1',
            assetId: 'asset_1',
            replayed: false,
            datasourcesBound: 1,
            pageReceipt: { requestId: 'req_1', spaceId: 'space-a2ui', pages: [{ pageId: 'page_1', version: 1, action: 'created' }] },
          },
        },
        { status: 201 },
      );
    },
    async () => {
      const input = ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(editableAppTablePage) });
      createWorkspacePage.validate!(input);
      const result = (await createWorkspacePage.execute(input)) as Record<string, unknown>;
      assert.equal(calls.length, 1, 'must send exactly one atomic POST /pages request');
      assert.equal(calls[0].method, 'POST');
      assert.ok(calls[0].url.endsWith('/pages'));
      assert.deepEqual(calls[0].body.ui, editableAppTablePage);
      assert.equal(result.pageId, 'page_1');
      assert.equal(result.version, 1);
      assert.equal(result.datasourcesBound, 1);
      assert.equal(result.assetId, 'asset_1');
      assert.match(String(result.browserUrl), /pageId=page_1/);
    },
  );
});

test('page create hoists top-level parameterBindings while validating A2UI v3 skeleton cleanly', async () => {
  const withBindings = {
    schemaVersion: 3,
    kind: 'interactive',
    title: 'Parameterized SQL',
    controls: [
      { id: 'env_param', kind: 'parameter', type: 'text', label: 'Env' },
    ],
    datasets: [
      {
        id: 'metrics',
        columns: sampleColumns,
        query: {
          mapping: {
            kind: 'warehouse-sql',
            key: 'sql_src',
            datasetId: 'metrics',
            projectId: 12,
            sql: 'SELECT name, amount FROM t WHERE env = {{env}} LIMIT 100',
          },
          params: { env: 'prod' },
        },
      },
    ],
    sources: [],
    parameterBindings: [{ controlId: 'env_param', targetKey: 'sql_src', paramName: 'env' }],
    ui: [
      { id: 'tbl', _type: 'Table', title: 'Metrics', datasetId: 'metrics', columns: ['name', 'amount'] },
    ],
    actions: [],
  };

  let sentBody: Record<string, unknown> | undefined;
  await withMockWorkspaceApi(
    'http://workspace-a2ui.local',
    async (_url, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({ ok: true, data: { pageId: 'page_sql', version: 1, datasourcesBound: 1 } }, { status: 201 });
    },
    async () => {
      const input = ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(withBindings) });
      createWorkspacePage.validate!(input);
      await createWorkspacePage.execute(input);
      assert.deepEqual(sentBody?.parameterBindings, withBindings.parameterBindings);
      const sentUi = sentBody?.ui as Record<string, unknown>;
      assert.equal(sentUi.parameterBindings, undefined);
      assert.ok(Array.isArray(sentUi.datasets));
      assert.ok((sentUi.datasets as Array<Record<string, unknown>>)[0].query);
    },
  );
});

test('page create and update accept all 5 declarative datasource kinds without existingPage or fingerprint', () => {
  const mkPage = (mapping: Record<string, unknown>) => ({
    schemaVersion: 3,
    kind: 'interactive',
    title: 'Multi-source',
    datasets: [{ id: 'ds', columns: sampleColumns, query: { mapping } }],
    sources: [],
    ui: [{ id: 'tbl', _type: 'Table', title: 'Data', datasetId: 'ds', columns: ['name', 'amount'] }],
    actions: [],
  });

  const mappings = [
    { kind: 'app-table', key: 'a1', datasetId: 'ds', sceneId: 'ops', tableName: 'items', recordMode: 'edit' },
    { kind: 'warehouse-sql', key: 'w1', datasetId: 'ds', projectId: 1, sql: 'SELECT name, amount FROM t LIMIT 10' },
    {
      kind: 'ae-report',
      key: 'r1',
      datasetId: 'ds',
      projectId: 1,
      mapping: { reportId: 9, datasetId: 'ds', scope: 'detail', titles: ['Name', 'Amount'], columns: { name: 0, amount: 1 }, keyColumns: ['name'] },
    },
    { kind: 'asset', key: 'f1', datasetId: 'ds', assetPath: 'data/report.json' },
    { kind: 'shell', key: 's1', datasetId: 'ds', scriptPath: 'scripts/run.py', scriptDigest: 'sha256:' + 'a'.repeat(64), mode: 'snapshot' },
  ];

  for (const mapping of mappings) {
    const page = mkPage(mapping);
    assert.ok(preparePageDefinition(page), `preparePageDefinition failed for ${mapping.kind}`);
    createWorkspacePage.validate!(ctx({ workspaceId: 'space-a2ui', ui: JSON.stringify(page) }));
    updateWorkspacePage.validate!(ctx({ workspaceId: 'space-a2ui', pageId: 'p1', version: 2, ui: JSON.stringify(page) }));
  }

  // Standalone read-evidence still enforces existingPage for shell mappings.
  assert.throws(
    () =>
      validateEvidenceInput({
        mapping: mappings[4],
        dataset: { id: 'ds', columns: sampleColumns },
      }),
    /existingPage/,
  );

  // Declarative shell mappings require a valid sha256:<64-hex> scriptDigest.
  const shellWithoutDigest = { kind: 'shell', key: 's1', datasetId: 'ds', scriptPath: 'scripts/run.py', mode: 'snapshot' };
  const shellWithBadDigest = { ...shellWithoutDigest, scriptDigest: 'sha256:not-hex' };
  for (const badShell of [shellWithoutDigest, shellWithBadDigest]) {
    assert.throws(() => preparePageDefinition(mkPage(badShell)), /scriptDigest/);
    assert.throws(
      () => validateEvidenceInput({ mapping: badShell, dataset: { id: 'ds', columns: sampleColumns } }, { requireShellExistingPage: false }),
      /scriptDigest/,
    );
  }

  // Declarative ae-report accepts optional valid 64-hex fingerprint and explains server recomputation on invalid input.
  const validFingerprintReport = { ...mappings[2], fingerprint: 'b'.repeat(64) };
  assert.ok(preparePageDefinition(mkPage(validFingerprintReport)));
  assert.throws(
    () => preparePageDefinition(mkPage({ ...mappings[2], fingerprint: 'bad' })),
    /optional 64-hex fingerprint/i,
  );

  // Declarative datasets[].query rejects read-evidence-only reuse and basedOn fields.
  for (const readOnlyKey of ['reuse', 'basedOn'] as const) {
    const withReadOnly = {
      ...mkPage(mappings[1]),
      datasets: [
        {
          id: 'ds',
          columns: sampleColumns,
          query: {
            mapping: mappings[1],
            [readOnlyKey]: readOnlyKey === 'reuse' ? {} : { queryId: 'q1', fields: ['name'] },
          },
        },
      ],
    };
    assert.throws(() => preparePageDefinition(withReadOnly), /Invalid datasets\[0\]/);
    assert.throws(
      () =>
        patchWorkspacePage.validate!(
          ctx({
            workspaceId: 'space-a2ui',
            pageId: 'p1',
            version: 2,
            patch: JSON.stringify({ datasets: { upsert: withReadOnly.datasets } }),
          }),
        ),
      /read-evidence/,
    );
  }

  // read-evidence now also permits app-table with recordMode: "edit".
  assert.doesNotThrow(() =>
    validateEvidenceInput({
      mapping: mappings[0],
      dataset: { id: 'ds', columns: sampleColumns },
    }),
  );
  assert.doesNotThrow(() =>
    readPageEvidence.validate!(
      ctx({
        workspaceId: 'space-a2ui',
        queryJson: { mapping: mappings[0], dataset: { id: 'ds', columns: sampleColumns } },
      }),
    ),
  );
});

test('page update preserves datasets[].query verbatim and sends PATCH /pages/:pageId directly', async () => {
  const calls: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  await withMockWorkspaceApi(
    'http://workspace-a2ui.local',
    async (url, init) => {
      calls.push({ method: init?.method ?? 'GET', url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true, data: { pageId: 'page_1', version: 4, datasourcesBound: 1 } });
    },
    async () => {
      const input = ctx({
        workspaceId: 'space-a2ui',
        pageId: 'page_1',
        version: 3,
        ui: JSON.stringify(editableAppTablePage),
      });
      updateWorkspacePage.validate!(input);
      const result = (await updateWorkspacePage.execute(input)) as Record<string, unknown>;
      assert.equal(calls.length, 1);
      assert.equal(calls[0].method, 'PATCH');
      assert.ok(calls[0].url.endsWith('/pages/page_1'));
      assert.equal(calls[0].body.version, 3);
      assert.deepEqual(calls[0].body.ui, editableAppTablePage);
      assert.equal(result.version, 4);
      assert.equal(result.datasourcesBound, 1);
    },
  );
});

test('page patch validates structured delta and calls POST /pages/:pageId/patch', async () => {
  const patchDoc = {
    controls: {
      upsert: [{ id: 'f_env', kind: 'parameter', type: 'text', label: 'Env' }],
      removeIds: ['old_ctrl'],
    },
    datasets: {
      upsert: [
        {
          id: 'items',
          columns: sampleColumns,
          query: {
            mapping: {
              kind: 'app-table',
              key: 'items_src',
              datasetId: 'items',
              sceneId: 'ops',
              tableName: 'tasks',
              recordMode: 'edit',
            },
          },
        },
      ],
    },
    nodes: {
      upsert: [{ parentId: 'main_sec', index: 0, node: { id: 'note', _type: 'Text', text: 'Updated note' } }],
      replace: [{ blockId: 'old_tbl', node: { id: 'old_tbl', _type: 'Table', title: 'New', datasetId: 'items', columns: ['name'] } }],
      removeIds: ['stale_block'],
    },
    parameterBindings: [{ controlId: 'f_env', targetKey: 'items_src', paramName: 'env' }],
  };

  assert.throws(
    () => patchWorkspacePage.validate!(ctx({ workspaceId: 'space-a2ui', pageId: 'p1', version: 2, patch: '{}' })),
    /at least one content change/,
  );
  assert.throws(
    () =>
      patchWorkspacePage.validate!(
        ctx({ workspaceId: 'space-a2ui', pageId: 'p1', version: 2, patch: '{"shareConsent":true}' }),
      ),
    /at least one content change/,
  );
  assert.throws(
    () =>
      patchWorkspacePage.validate!(
        ctx({ workspaceId: 'space-a2ui', pageId: 'p1', version: 2, patch: '{}', shareConsent: true }),
      ),
    /at least one content change/,
  );
  assert.throws(
    () => patchWorkspacePage.validate!(ctx({ workspaceId: 'space-a2ui', pageId: 'p1', version: 2, patch: '{"unknown":1}' })),
    /using only/,
  );
  assert.throws(
    () =>
      patchWorkspacePage.validate!(
        ctx({
          workspaceId: 'space-a2ui',
          pageId: 'p1',
          version: 2,
          patch: JSON.stringify({ nodes: { replace: [{ node: { id: 'x' } }] } }),
        }),
      ),
    /blockId/,
  );

  const calls: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  await withMockWorkspaceApi(
    'http://workspace-a2ui.local',
    async (url, init) => {
      calls.push({ method: init?.method ?? 'GET', url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true, data: { pageId: 'p1', version: 3, datasourcesBound: 1 } });
    },
    async () => {
      const input = ctx({
        workspaceId: 'space-a2ui',
        pageId: 'p1',
        version: 2,
        patch: JSON.stringify(patchDoc),
      });
      patchWorkspacePage.validate!(input);
      const result = (await patchWorkspacePage.execute(input)) as Record<string, unknown>;
      assert.equal(calls.length, 1);
      assert.equal(calls[0].method, 'POST');
      assert.ok(calls[0].url.endsWith('/pages/p1/patch'));
      assert.equal(calls[0].body.version, 2);
      assert.deepEqual(calls[0].body.nodes, patchDoc.nodes);
      assert.deepEqual(calls[0].body.parameterBindings, patchDoc.parameterBindings);
      assert.equal(result.version, 3);
      assert.match(String(result.browserUrl), /pageId=p1/);
    },
  );
});

test('progressive.json example passes declarative skeleton validation and rejects unreferenced query or manual flags', () => {
  const example = JSON.parse(
    fs.readFileSync(new URL('../skills/ae-page-builder/examples/progressive.json', import.meta.url), 'utf8'),
  );
  const prepared = preparePageDefinition(example);
  assert.ok(prepared);
  assert.equal(prepared.parsed.ok, true);

  assert.throws(
    () =>
      preparePageDefinition({
        ...example,
        ui: [{ id: 'note', _type: 'Text', text: 'No table' }],
      }),
    /visible block/,
  );

  assert.throws(
    () =>
      preparePageDefinition({
        ...example,
        ui: [{ ...example.ui[0], pendingData: true }],
      }),
    /Omit pendingData and failedData/,
  );
});

test('dataReceipt distinguishes ready, empty, partial, failed, and unconfirmed views', () => {
  assert.equal(
    dataReceipt({
      datasets: [{ id: 'a', rows: [{ rowId: '1', values: {} }] }],
      ui: [{ id: 't', datasetId: 'a' }],
      sources: [],
    }).dataStatus,
    'ready',
  );
  assert.equal(
    dataReceipt({
      datasets: [{ id: 'a', rows: [] }],
      ui: [{ id: 't', datasetId: 'a' }],
      sources: [],
    }).dataStatus,
    'empty',
  );
  assert.equal(
    dataReceipt({
      datasets: [{ id: 'a', rows: [] }],
      ui: [{ id: 't', datasetId: 'a', failedData: true }],
      sources: [],
    }).dataStatus,
    'failed',
  );
  assert.equal(
    dataReceipt({
      datasets: [{ id: 'a', rows: [{ rowId: '1', values: {} }] }, { id: 'b', rows: [] }],
      ui: [{ id: 't1', datasetId: 'a' }, { id: 't2', datasetId: 'b', failedData: true }],
      sources: [],
    }).dataStatus,
    'partial',
  );
  assert.equal(
    dataReceipt({
      datasets: [{ id: 'a', rows: [] }],
      ui: [{ id: 't', datasetId: 'a', pendingData: true }],
      sources: [{ readIssue: 'unconfirmed' }],
    }).dataStatus,
    'unconfirmed',
  );
});

test('preparePageDefinition surfaces specific dataset error reasons and preserves streamed parameterBindings', async () => {
  assert.throws(
    () =>
      preparePageDefinition({
        ...editableAppTablePage,
        sources: [{ id: 'manualSrc', kind: 'query', description: 'dup', datasetIds: ['items'] }],
      }),
    /sources\[\]\.datasetIds/,
  );

  const { validateWorkspaceView } = await import('../src/commands/workspace/view/index.ts');
  const stream = [
    JSON.stringify({
      op: 'init',
      title: 'Retention',
      viewId: 'retention',
      parameterBindings: [{ controlId: 'chParam', targetKey: 'cohort', paramName: 'ch' }],
    }),
    JSON.stringify({
      op: 'control',
      control: { id: 'chParam', kind: 'parameter', type: 'select', label: 'Channel', options: ['Douyin'] },
    }),
    JSON.stringify({
      op: 'dataset',
      dataset: {
        id: 'd1',
        columns: sampleColumns,
        query: {
          mapping: {
            kind: 'warehouse-sql',
            key: 'cohort',
            datasetId: 'd1',
            projectId: 1,
            sql: 'SELECT name, amount FROM t',
            params: { ch: { kind: 'text', defaultValue: 'Douyin' } },
          },
        },
      },
    }),
    JSON.stringify({
      op: 'node',
      node: { id: 'tbl', _type: 'Table', title: 'Rows', datasetId: 'd1', columns: ['name', 'amount'] },
    }),
    JSON.stringify({ op: 'done' }),
  ].join('\n');

  const res = (await validateWorkspaceView.execute(ctx({ ui: stream }))) as { valid: boolean };
  assert.equal(res.valid, true);
});
