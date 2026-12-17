import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyWorkspaceManifest } from '../src/commands/workspace/apply.ts';
import { bindPageSource, unbindPageSource, runPageSources } from '../src/commands/workspace/page/index.ts';
import { getMetaSchema, listMetaSchemas, upsertMetaSchema } from '../src/commands/workspace/meta.ts';
import {
  actOnProposal,
  createProposalRecord,
  exportConfirmedRecords,
  listProposalRecords,
  updateProposalRecord,
} from '../src/commands/workspace/records.ts';
import { publishWorkspaceScript } from '../src/commands/workspace/script.ts';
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
    fs.writeFileSync(path.join(root, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'cli_a2ui_test' }));
    process.env.SANDBOX_RUNTIME_ROOT = root;
    delete process.env.TE_CLAUDE_BASE_PATH;
    clearCliToken(host);
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/token/renew')) return Response.json({ return_code: 0 });
      if (url.includes('/target?')) {
        return Response.json({ ok: true, data: { agentSpaceId: 'space-a2ui', spaceType: 'shared', role: 'ADMIN' } });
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

test('records commands support custom sceneId, tableName, status, action, and custom export sceneId', async () => {
  const host = 'http://records-decoupled.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-records-decoupled-'));
  try {
    const listPreview = listProposalRecords.dryRun!(ctx({
      workspaceId: 'space-a2ui',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
      status: 'in_review',
    }, host)) as any;
    assert.ok(listPreview.url.includes('sceneId=creative_ops'));
    assert.ok(listPreview.url.includes('tableName=asset_reviews'));
    assert.ok(listPreview.url.includes('status=in_review'));

    const createPreview = createProposalRecord.dryRun!(ctx({
      workspaceId: 'space-a2ui',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
      rowJson: { creative_id: 'cr_1' },
    }, host)) as any;
    assert.equal(createPreview.body.sceneId, 'creative_ops');
    assert.equal(createPreview.body.tableName, 'asset_reviews');

    const updatePreview = updateProposalRecord.dryRun!(ctx({
      workspaceId: 'space-a2ui',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
      recordId: 'rec_1',
      recordVersion: 3,
      rowJson: { creative_id: 'cr_2' },
    }, host)) as any;
    assert.equal(updatePreview.body.sceneId, 'creative_ops');

    const actPreview = actOnProposal.dryRun!(ctx({
      workspaceId: 'space-a2ui',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
      recordId: 'rec_1',
      recordVersion: 3,
      action: 'escalate_to_lead',
    }, host)) as any;
    assert.equal(actPreview.body.actionId, 'escalate_to_lead');
    assert.equal(actPreview.body.sceneId, 'creative_ops');

    const reject = actOnProposal.dryRun!(ctx({
      workspaceId: 'space-a2ui', sceneId: 'support', tableName: 'work_orders',
      recordId: 'rec_1', recordVersion: 3, action: 'reject',
    }, host)) as any;
    assert.deepEqual(reject.body, {
      sceneId: 'support', tableName: 'work_orders', expectedVersion: 3, actionId: 'reject',
    });

    assert.throws(() => actOnProposal.validate!(ctx({
      workspaceId: 'space-a2ui',
      sceneId: 'support',
      tableName: 'work_orders',
      recordId: 'rec_1',
      recordVersion: 1,
      action: 'bad action!',
    }, host)), /--action must match/);

    for (const [cmd, baseArgs] of [
      [listProposalRecords, { workspaceId: 'space-a2ui' }],
      [createProposalRecord, { workspaceId: 'space-a2ui', rowJson: { creative_id: 'cr_1' } }],
      [updateProposalRecord, { workspaceId: 'space-a2ui', recordId: 'rec_1', recordVersion: 1, rowJson: { creative_id: 'cr_1' } }],
      [actOnProposal, { workspaceId: 'space-a2ui', recordId: 'rec_1', recordVersion: 1, action: 'approve' }],
    ] as const) {
      assert.throws(() => cmd.dryRun!(ctx({ ...baseArgs, tableName: 'asset_reviews' }, host)), /--scene-id/);
      assert.throws(() => cmd.dryRun!(ctx({ ...baseArgs, sceneId: 'creative_ops' }, host)), /--table-name/);
    }
    assert.throws(() => exportConfirmedRecords.validate!(ctx({
      workspaceId: 'space-a2ui',
      table: true,
      sceneId: 'creative_ops',
      output: path.join(dir, 'missing-table.json'),
    }, host)), /--table-name is required/);
    assert.throws(() => exportConfirmedRecords.validate!(ctx({
      workspaceId: 'space-a2ui',
      output: path.join(dir, 'missing-page-and-table.json'),
    }, host)), /--page-id or --table/);

    await withMockWorkspaceApi(host, async (url) => {
      assert.match(url, /records\/export-confirmed/);
      return Response.json({
        ok: true,
        data: {
          schemaVersion: 'te.confirmed-package.v1',
          agentSpaceId: 'space-a2ui',
          sceneId: 'creative_ops',
          items: [{ recordId: 'rec_1' }],
          itemCount: 1,
          contentDigest: 'sha256:abc',
        },
      });
    }, async () => {
      const outPage = path.join(dir, 'page-export.json');
      const resPage = await exportConfirmedRecords.execute(ctx({
        workspaceId: 'space-a2ui',
        pageId: 'page-9',
        output: outPage,
      }, host)) as any;
      assert.equal(resPage.saved, true);
      assert.equal(resPage.itemCount, 1);

      const outTable = path.join(dir, 'table-export.json');
      const resTable = await exportConfirmedRecords.execute(ctx({
        workspaceId: 'space-a2ui',
        table: true,
        sceneId: 'creative_ops',
        tableName: 'asset_reviews',
        output: outTable,
      }, host)) as any;
      assert.equal(resTable.saved, true);

      await assert.rejects(() => exportConfirmedRecords.execute(ctx({
        workspaceId: 'space-a2ui',
        table: true,
        sceneId: 'other_scene',
        tableName: 'asset_reviews',
        output: path.join(dir, 'mismatch.json'),
      }, host)), /Invalid confirmed record package/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('meta list, get, and upsert work with arbitrary schemas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-meta-crud-'));
  try {
    const schemaPath = path.join(dir, 'schema.json');
    const schema = {
      sceneId: 'ua_alerts',
      tableName: 'budget_caps',
      title: 'Budget Caps',
      permissions: { create: { roles: ['MEMBER'] }, update: { roles: ['ADMIN'], scope: 'all' }, delete: { roles: ['OWNER'], scope: 'all' } },
      initialStatus: 'draft',
      fields: [{ key: 'account_id', label: 'Account', type: 'text', required: true }],
      actions: [{ actionId: 'publish', label: 'Publish', allowedRoles: ['OWNER', 'ADMIN'], fromStatuses: ['draft'], toStatus: 'active' }],
    };
    fs.writeFileSync(schemaPath, JSON.stringify(schema));

    const listAll = listMetaSchemas.dryRun!(ctx({ workspaceId: 'space-a2ui' })) as any;
    assert.ok(listAll.url.endsWith('/meta'));
    const listFiltered = listMetaSchemas.dryRun!(ctx({ workspaceId: 'space-a2ui', sceneId: 'ua_alerts' })) as any;
    assert.ok(listFiltered.url.endsWith('/meta?sceneId=ua_alerts'));

    const getPreview = getMetaSchema.dryRun!(ctx({ workspaceId: 'space-a2ui', sceneId: 'ua_alerts', tableName: 'budget_caps' })) as any;
    assert.ok(getPreview.url.endsWith('/meta?sceneId=ua_alerts&tableName=budget_caps'));

    const upsertPreview = upsertMetaSchema.dryRun!(ctx({ workspaceId: 'space-a2ui', schema: '@' + schemaPath })) as any;
    assert.equal(upsertPreview.method, 'PUT');
    assert.deepEqual(upsertPreview.body, schema);
    const tracker = { ...schema, initialRows: [{ account_id: 'first' }] };
    fs.writeFileSync(schemaPath, JSON.stringify(tracker));
    const preview = upsertMetaSchema.dryRun!(ctx({ workspaceId: 'space-a2ui', schema: '@' + schemaPath })) as any;
    assert.deepEqual(preview.body, tracker);

    const manifest = path.join(dir, 'app.json');
    for (const invalid of [
      { ...schema, permissions: { ...schema.permissions, read: { roles: ['OWNER'], scope: 'all' } } },
      { ...schema, fields: [{ ...schema.fields[0], readableRoles: ['OWNER'] }] },
    ]) {
      fs.writeFileSync(schemaPath, JSON.stringify(invalid));
      assert.throws(() => upsertMetaSchema.validate!(ctx({ schema: schemaPath })), /space members/i);
      for (const definition of [invalid, { schemaFile: 'schema.json' }]) {
        fs.writeFileSync(manifest, JSON.stringify({ workspaceId: 'space-a2ui', meta: [definition] }));
        assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest })), /space members/i);
      }
    }

    fs.writeFileSync(schemaPath, JSON.stringify({ ...schema, tableName: '_internal' }));
    assert.throws(() => upsertMetaSchema.validate!(ctx({ workspaceId: 'space-a2ui', schema: schemaPath })), /underscore/);

    // Action callback validation in meta upsert
    const webhookSchema = {
      ...schema,
      actions: [{
        actionId: 'approve',
        callback: {
          kind: 'webhook',
          urlSecretKey: 'APPROVAL_WEBHOOK_URL',
          tokenSecretKey: 'APPROVAL_WEBHOOK_TOKEN',
          headers: { 'X-App': 'portal' },
          timeoutMs: 5000,
        },
      }],
    };
    fs.writeFileSync(schemaPath, JSON.stringify(webhookSchema));
    upsertMetaSchema.validate!(ctx({ workspaceId: 'space-a2ui', schema: schemaPath }));

    const shellSchema = {
      ...schema,
      actions: [{
        actionId: 'approve',
        callback: {
          kind: 'shell',
          scriptPath: 'scripts/on-approve.py',
          scriptDigest: 'sha256:' + 'a'.repeat(64),
          secretKeys: ['CALLBACK_TOKEN'],
          inputPaths: ['data/input.csv'],
          interpreter: 'python3',
        },
      }],
    };
    fs.writeFileSync(schemaPath, JSON.stringify(shellSchema));
    upsertMetaSchema.validate!(ctx({ workspaceId: 'space-a2ui', schema: schemaPath }));

    for (const [badCallback, expectedErr] of [
      [{ kind: 'webhook', urlSecretKey: 'https://hooks.example.com/secret' }, /secret key|^[A-Z]/i],
      [{ kind: 'webhook', url: 'https://hooks.example.com/secret' }, /urlSecretKey/],
      [{ kind: 'webhook', token: 'plain-token' }, /tokenSecretKey/],
      [{ kind: 'webhook', urlSecretKey: 'SAME_KEY', tokenSecretKey: 'SAME_KEY' }, /must differ/],
      [{ kind: 'webhook', urlSecretKey: 'APPROVAL_URL', extraField: 'nope' }, /Unsupported field/],
      [{ kind: 'webhook', timeoutMs: 500 }, /1000 and 30000/],
      [{ kind: 'webhook', timeoutMs: 30001 }, /1000 and 30000/],
      [{ kind: 'shell', scriptPath: 'scripts/bad.codemode.js', scriptDigest: 'sha256:' + 'a'.repeat(64) }, /\.codemode\.js/],
      [{ kind: 'shell', scriptPath: 'scripts/on-approve.py', scriptDigest: 'not-a-digest' }, /sha256/],
      [{ kind: 'shell', scriptPath: 'scripts/on-approve.py', scriptDigest: 'sha256:' + 'a'.repeat(64), interpreter: 'node' }, /incompatible/],
      [{ kind: 'shell', scriptPath: 'scripts/on-approve.py', scriptDigest: 'sha256:' + 'a'.repeat(64), unknownOpt: true }, /Unsupported field/],
    ] as const) {
      fs.writeFileSync(schemaPath, JSON.stringify({ ...schema, actions: [{ actionId: 'approve', callback: badCallback }] }));
      assert.throws(() => upsertMetaSchema.validate!(ctx({ workspaceId: 'space-a2ui', schema: schemaPath })), expectedErr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function scriptRuntimeReady() {
  return Response.json({ ok: true, data: {
    userId: 'owner', companyId: 'company', spaceId: 'space-a2ui', capabilities: { scriptPublish: true },
  } });
}

test('script publish validates standard scripts (.py/.mjs/.sh), rejects .codemode.js, enforces 1 MiB limit, and calls POST /scripts/publish', async () => {
  const host = 'http://script-publish.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-script-pub-'));
  try {
    const legacyCodemode = path.join(dir, 'fetch.codemode.js');
    fs.writeFileSync(legacyCodemode, 'return {};');
    assert.throws(() => publishWorkspaceScript.validate!(ctx({ workspaceId: 'space-a2ui', file: legacyCodemode }, host)), /\.codemode\.js/);

    const legacyMixedCase = path.join(dir, 'fetch.CodeMode.JS');
    fs.writeFileSync(legacyMixedCase, 'return {};');
    assert.throws(() => publishWorkspaceScript.validate!(ctx({ workspaceId: 'space-a2ui', file: legacyMixedCase }, host)), /\.codemode\.js/);

    const dotPrefixed = path.join(dir, '.hidden.py');
    fs.writeFileSync(dotPrefixed, 'print("{}")\n');
    assert.throws(() => publishWorkspaceScript.validate!(ctx({ workspaceId: 'space-a2ui', file: dotPrefixed }, host)), /start with a dot/);

    const badExt = path.join(dir, 'fetch.txt');
    fs.writeFileSync(badExt, 'hello');
    assert.throws(() => publishWorkspaceScript.validate!(ctx({ workspaceId: 'space-a2ui', file: badExt }, host)), /\.py, \.js, \.mjs, \.cjs, or \.sh/);

    const tooBig = path.join(dir, 'big.py');
    fs.writeFileSync(tooBig, Buffer.alloc(1024 * 1024 + 1, 'a'));
    assert.throws(() => publishWorkspaceScript.validate!(ctx({ workspaceId: 'space-a2ui', file: tooBig }, host)), /1 MiB/);

    const goodPy = path.join(dir, 'fetch.py');
    const pyCode = 'import json\nprint(json.dumps({"columns": [], "rows": []}))\n';
    fs.writeFileSync(goodPy, pyCode);

    const goodMjs = path.join(dir, 'fetch.mjs');
    const mjsCode = 'console.log(JSON.stringify({ columns: [], rows: [] }));\n';
    fs.writeFileSync(goodMjs, mjsCode);

    const goodSh = path.join(dir, 'fetch.sh');
    const shCode = '#!/usr/bin/env bash\necho \'{"columns":[],"rows":[]}\'\n';
    fs.writeFileSync(goodSh, shCode);

    let capturedBody: any;
    await withMockWorkspaceApi(host, async (url, init) => {
      if (url.endsWith('/pages/session-context')) return scriptRuntimeReady();
      assert.ok(url.endsWith('/agent-spaces/space-a2ui/scripts/publish'));
      assert.equal(init?.method, 'POST');
      capturedBody = JSON.parse(String(init?.body));
      return Response.json({
        ok: true,
        data: {
          assetId: 'asset-1',
          scriptPath: capturedBody.scriptPath,
          scriptDigest: 'sha256:' + createHash('sha256').update(capturedBody.content).digest('hex'),
          size: Buffer.byteLength(capturedBody.content),
          ...(capturedBody.preview ? { affectedPages: [{ pageId: 'page-7', version: 6 }] }
            : { page: { pageId: 'page-7', version: 7, changed: true } }),
        },
      });
    }, async () => {
      const res = await publishWorkspaceScript.execute(ctx({
        workspaceId: 'space-a2ui',
        file: '@' + goodPy,
        destinationPath: 'custom/fetch.py',
        overwrite: true,
        pageId: 'page-7',
      }, host)) as any;
      assert.equal(res.assetId, 'asset-1');
      assert.deepEqual(res.pageReceipt.pages, [{ pageId: 'page-7', version: 7, action: 'bound' }]);
      assert.equal(capturedBody.scriptPath, 'custom/fetch.py');
      assert.equal(capturedBody.overwrite, true);
      assert.equal(capturedBody.pageId, 'page-7');
      assert.equal(capturedBody.content, pyCode);

      for (const [file, dest, content] of [
        [goodMjs, 'scripts/fetch.mjs', mjsCode],
        [goodSh, 'scripts/fetch.sh', shCode],
      ] as const) {
        const published = await publishWorkspaceScript.execute(ctx({ workspaceId: 'space-a2ui', file }, host)) as any;
        assert.equal(published.scriptPath, dest);
        assert.equal(capturedBody.content, content);
      }

      const preview = await publishWorkspaceScript.execute(ctx({
        workspaceId: 'space-a2ui', file: goodPy, destinationPath: 'custom/fetch.py', preview: true, inputPaths: ['data/part.csv'],
      }, host)) as any;
      assert.equal(capturedBody.preview, true);
      assert.deepEqual(capturedBody.inputPaths,['data/part.csv']);
      assert.deepEqual(preview.affectedPages, [{ pageId: 'page-7', version: 6 }]);
      assert.equal(preview.pageReceipt, undefined);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('datasource writes preserve counters and return confirmed page revisions', async () => {
  const host = 'http://receipt-fixture.invalid';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-receipt-'));
  try {
    const file = path.join(dir, 'mapping.json');
    fs.writeFileSync(file, JSON.stringify({ key: 'tickets', datasetId: 'rows', kind: 'asset' }));
    const options = { conversationId: 'conv_1', pageId: 'page_2', version: 3, key: 'tickets', mapping: file };
    const values = ctx(options, host);
    const cases = [
      [bindPageSource, 'bound', { version: 4, requestId: 'r_from_api' }],
      [unbindPageSource, 'unbound', { version: 4 }],
      [runPageSources, 'refresh-partial', { version: 4, failedSourceCount: 1, successfulSourceCount: 1, lastRefreshError: 'late' }],
      [runPageSources, 'refresh-failed', { version: 3, failedSourceCount: 1, successfulSourceCount: 0 }],
      [runPageSources, 'refreshed', { version: 4, failedSourceCount: 0, successfulSourceCount: 1 }],
    ] as const;
    for (const [command, action, response] of cases) {
      await withMockWorkspaceApi(host, () => Response.json({ ok: true, data: response }), async () => {
        const result = await command.execute(values) as any;
        assert.deepEqual(result.pageReceipt.pages, [{ pageId: 'page_2', version: response.version, action }]);
        assert.equal(result.pageReceipt.spaceId, 'space-a2ui');
        assert.equal(result.sentVersion, 3);
        assert.equal(typeof result.pageReceipt.requestId, 'string');
        assert.ok(result.pageReceipt.requestId.length);
        if ('requestId' in response) assert.equal(result.pageReceipt.requestId, response.requestId);
        for (const [key, value] of Object.entries(response)) assert.deepEqual(result[key], value);
      });
    }
    for (const response of [{ count: 0 }, { version: 2 }, { version: 4, pageId: 'other' }]) {
      let writes = 0;
      await withMockWorkspaceApi(host, () => {
        writes++;
        return Response.json({ ok: true, data: response });
      }, async () => {
        await assert.rejects(runPageSources.execute(values), /page.*version|version.*page/i);
        assert.equal(writes, 1, 'A missing or invalid receipt must not cause a second write.');
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('apply previews sharing and overwrite targets and requires explicit boolean consent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-consent-'));
  try {
    const file = path.join(dir, 'apply.json');
    fs.writeFileSync(path.join(dir, 'sample.py'), 'print("{\\"rows\\": []}")\n');
    const ui = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
    ui.datasets = [{ id: 'tickets', columns: [{ key: 'subject', label: 'Subject', type: 'string', nullable: false }], rows: [] }];
    const writeManifest = (script: Record<string, unknown>, page: Record<string, unknown>) => {
      fs.writeFileSync(file, JSON.stringify({
        workspaceId: 'space-a2ui',
        scripts: [{ file: './sample.py', ...script }],
        pages: [{ pageKey: 'ticket-summary', ui, datasources: [{ key: 'tickets', kind: 'asset', datasetId: ui.datasets[0].id, assetPath: 'tickets.json' }], ...page }],
      }));
      return ctx({ manifest: file });
    };
    for (const value of [undefined, false, true]) {
      const options = writeManifest(value === undefined ? {} : { overwrite: value }, value === undefined ? {} : { shareResults: value });
      const preview = await applyWorkspaceManifest.dryRun!(options) as any;
      assert.equal(preview.body.scripts[0].overwrite, value === true);
      assert.equal(preview.body.scripts[0].scriptPath, 'scripts/sample.py');
      assert.equal(preview.body.pages[0].shareResults, value === true);
      assert.equal(preview.body.pages[0].shareWith, value === true ? 'space-members' : null);
      if (value !== true) {
        await withMockWorkspaceApi('http://workspace-a2ui.local', (url, init) => {
          assert.equal(init?.method ?? 'GET', 'GET');
          assert.ok(url.endsWith('/pages'));
          return Response.json({ ok: true, data: { pages: [] } });
        }, async () => {
          await assert.rejects(() => applyWorkspaceManifest.execute(options), /shareResults: true/);
        });
      }
    }
    for (const invalid of ['false', 1, null]) {
      assert.throws(() => applyWorkspaceManifest.validate!(writeManifest({ overwrite: invalid }, {})), /overwrite.*boolean/);
      assert.throws(() => applyWorkspaceManifest.validate!(writeManifest({}, { shareResults: invalid })), /shareResults.*boolean/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace apply rejects plaintext secrets and converges idempotently across meta, scripts, pages, datasources, and schedule', async () => {
  const host = 'http://workspace-apply.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-'));
  try {
    // Reject plaintext secrets
    const secretManifest = path.join(dir, 'secret-manifest.yaml');
    fs.writeFileSync(secretManifest, `
workspaceId: space-a2ui
pages:
  - pageKey: p1
    ui:
      schemaVersion: 3
      kind: interactive
      title: Test
      sources: [{ kind: user, description: Test }]
      datasets: []
      controls: []
      ui: [{ id: t1, _type: Text, text: Hello }]
      actions: []
    datasources:
      - kind: shell
        key: s1
        datasetId: d1
        scriptPath: scripts/a.py
        mode: live
        env:
          API_TOKEN: super-secret
`);
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: secretManifest }, host)), /Plaintext secret/);

    const tokenManifest = path.join(dir, 'token-manifest.json');
    fs.writeFileSync(tokenManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      scripts: [],
      pages: [],
      apiKey: 'sk-1234567890abcdef1234',
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: tokenManifest }, host)), /Plaintext secret/);

    // Reject .codemode.js, unpinned callback missing digest, incompatible interpreter, and invalid webhook callback
    const legacyManifest = path.join(dir, 'legacy-codemode.json');
    fs.writeFileSync(legacyManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      meta: [{
        sceneId: 'ua_scene',
        tableName: 'ua_rules',
        title: 'UA Rules',
        fields: [],
        actions: [{ actionId: 'enable', callback: { scriptPath: 'scripts/fetch.codemode.js', scriptDigest: 'sha256:' + 'a'.repeat(64) } }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: legacyManifest }, host)), /\.codemode\.js/);

    const missingDigestManifest = path.join(dir, 'missing-digest.json');
    fs.writeFileSync(missingDigestManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      meta: [{
        sceneId: 'ua_scene',
        tableName: 'ua_rules',
        title: 'UA Rules',
        fields: [],
        actions: [{ actionId: 'enable', callback: { scriptPath: 'scripts/unlisted.py' } }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: missingDigestManifest }, host)), /sha256/);

    const badInterpreterManifest = path.join(dir, 'bad-interpreter.json');
    fs.writeFileSync(badInterpreterManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      meta: [{
        sceneId: 'ua_scene',
        tableName: 'ua_rules',
        title: 'UA Rules',
        fields: [],
        actions: [{ actionId: 'enable', callback: { scriptPath: 'scripts/pinned.py', scriptDigest: 'sha256:' + 'a'.repeat(64), interpreter: 'node' } }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badInterpreterManifest }, host)), /incompatible/);

    const badWebhookManifest = path.join(dir, 'bad-webhook.json');
    fs.writeFileSync(badWebhookManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      meta: [{
        sceneId: 'ua_scene',
        tableName: 'ua_rules',
        title: 'UA Rules',
        fields: [],
        actions: [{ actionId: 'notify', callback: { kind: 'webhook', urlSecretKey: 'https://hooks.example.com/1' } }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badWebhookManifest }, host)), /secret key|^[A-Z]/i);

    // Full valid YAML manifest
    const scriptFile = path.join(dir, 'fetch.py');
    const scriptCode = 'print("{}")\n';
    fs.writeFileSync(scriptFile, scriptCode);
    const scriptDigest = 'sha256:' + createHash('sha256').update(scriptCode).digest('hex');
    const assetPath = 'assets/by-digest/' + scriptDigest.slice(7) + '/fetch.py';
    const pinnedDigest = 'sha256:' + 'b'.repeat(64);

    const uiFile = path.join(dir, 'overview.json');
    const uiJson = {
      schemaVersion: 3,
      kind: 'interactive',
      title: 'UA Overview',
      sources: [{ kind: 'user', description: 'UA overview dataset' }],
      datasets: [{
        id: 'overview_data',
        columns: [{ key: 'dt', label: 'Date', type: 'date', nullable: false }],
        rows: [],
      }],
      controls: [],
      ui: [{ id: 'summary', _type: 'Text', text: 'Overview' }],
      actions: [],
    };
    fs.writeFileSync(uiFile, JSON.stringify(uiJson));

    const manifestFile = path.join(dir, 'manifest.yaml');
    fs.writeFileSync(manifestFile, `
workspaceId: space-a2ui
meta:
  - sceneId: ua_scene
    tableName: ua_rules
    title: UA Rules
    initialStatus: draft
    fields:
      - key: campaign
        label: Campaign
        type: text
        required: true
    actions:
      - actionId: enable
        label: Enable
        allowedRoles: [OWNER, ADMIN]
        fromStatuses: [draft]
        toStatus: active
        callback:
          kind: shell
          scriptPath: scripts/fetch.py
          interpreter: python3
          secretKeys: [CALLBACK_URL]
      - actionId: archive
        callback:
          scriptPath: scripts/pinned.mjs
          scriptDigest: ${pinnedDigest}
          interpreter: node
      - actionId: notify
        callback:
          kind: webhook
          urlSecretKey: APPROVAL_HOOK_URL
          tokenSecretKey: APPROVAL_HOOK_TOKEN
          headers:
            X-App: portal
          timeoutMs: 5000
scripts:
  - file: ./fetch.py
    destinationPath: scripts/fetch.py
    overwrite: true
pages:
  - pageKey: ua-overview
    uiFile: ./overview.json
    shareResults: true
    datasources:
      - key: ua_source
        datasetId: overview_data
        kind: shell
        scriptPath: scripts/fetch.py
        mode: snapshot
        interpreter: python3
        secretKeys: [API_KEY]
portal:
  schedule:
    enabled: true
    cron: "0 8 * * *"
`);

    const calls: string[] = [];
    let publishedDigest = scriptDigest;
    let metaExists = false;
    let pageExists = false;
    let portalSchedule = { snapshot: 'a'.repeat(64), enabled: false, cronExpression: '0 9 * * *' };

    await withMockWorkspaceApi(host, async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = new URL(url);
      const suffix = u.pathname.replace('/agent/api/cli/workspace/v1/agent-spaces/space-a2ui', '');
      calls.push(`${method} ${suffix}`);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method === 'GET' && suffix === '/meta') {
        return Response.json({
          ok: true,
          data: {
            items: metaExists ? [{
              sceneId: 'ua_scene',
              tableName: 'ua_rules',
              title: 'UA Rules',
              initialStatus: 'draft',
              fields: [{ key: 'campaign', label: 'Campaign', type: 'text', required: true }],
              actions: [
                { actionId: 'enable', label: 'Enable', allowedRoles: ['OWNER', 'ADMIN'], fromStatuses: ['draft'], toStatus: 'active', callback: { kind: 'shell', scriptPath: assetPath, scriptDigest, interpreter: 'python3', secretKeys: ['CALLBACK_URL'] } },
                { actionId: 'archive', callback: { scriptPath: 'scripts/pinned.mjs', scriptDigest: pinnedDigest, interpreter: 'node' } },
                { actionId: 'notify', callback: { kind: 'webhook', urlSecretKey: 'APPROVAL_HOOK_URL', tokenSecretKey: 'APPROVAL_HOOK_TOKEN', headers: { 'X-App': 'portal' }, timeoutMs: 5000 } },
              ],
              revision: 1,
            }] : [],
          },
        });
      }
      if (method === 'PUT' && suffix === '/meta') {
        assert.deepEqual(body.actions[0].callback, { kind: 'shell', scriptPath: assetPath, scriptDigest, interpreter: 'python3', secretKeys: ['CALLBACK_URL'] });
        assert.deepEqual(body.actions[1].callback, { scriptPath: 'scripts/pinned.mjs', scriptDigest: pinnedDigest, interpreter: 'node' });
        assert.deepEqual(body.actions[2].callback, { kind: 'webhook', urlSecretKey: 'APPROVAL_HOOK_URL', tokenSecretKey: 'APPROVAL_HOOK_TOKEN', headers: { 'X-App': 'portal' }, timeoutMs: 5000 });
        metaExists = true;
        return Response.json({ ok: true, data: { meta: { ...body, revision: 1 } } });
      }
      if (method === 'POST' && suffix === '/pages/session-context') return scriptRuntimeReady();
      if (method === 'POST' && suffix === '/scripts/publish') {
        assert.equal(body.overwrite, true);
        return Response.json({ ok: true, data: { assetId: 'asset-9', scriptPath: assetPath, scriptDigest: publishedDigest } });
      }
      if (method === 'GET' && suffix === '/pages') {
        return Response.json({ ok: true, data: { items: pageExists ? [{ id: 'page-1', pageKey: 'ua-overview' }] : [] } });
      }
      if (method === 'POST' && suffix === '/pages') {
        pageExists = true;
        return Response.json({ ok: true, data: { pageId: 'page-1', version: 1, replayed: false } });
      }
      if (method === 'GET' && suffix === '/pages/page-1') {
        return Response.json({
          ok: true,
          data: {
            id: 'page-1',
            version: 2,
            title: 'UA Overview',
            ui: uiJson,
            datasources: {
              mappings: [{
                key: 'ua_source',
                datasetId: 'overview_data',
                kind: 'shell',
                scriptPath: assetPath,
                scriptDigest,
                mode: 'snapshot',
                interpreter: 'python3',
                secretKeys: ['API_KEY'],
              }],
            },
          },
        });
      }
      if (method === 'POST' && suffix === '/pages/page-1/datasources/bind') {
        assert.equal(body.mapping.scriptPath, assetPath);
        assert.equal(body.mapping.scriptDigest, scriptDigest);
        return Response.json({ ok: true, data: { pageId: 'page-1', version: 2 } });
      }
      if (method === 'GET' && suffix === '/portal/schedule') {
        return Response.json({ ok: true, data: portalSchedule });
      }
      if (method === 'PUT' && suffix === '/portal/schedule') {
        portalSchedule = { snapshot: 'b'.repeat(64), enabled: body.enabled, cronExpression: body.cronExpression };
        return Response.json({ ok: true, data: portalSchedule });
      }
      throw new Error(`Unexpected call: ${method} ${suffix}`);
    }, async () => {
      const first = await applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifestFile }, host)) as any;
      assert.equal(first.meta[0].action, 'created');
      assert.equal(first.scripts[0].scriptDigest, scriptDigest);
      assert.equal(first.pages[0].action, 'created');
      assert.equal(first.pages[0].datasources[0].action, 'bound');
      assert.equal(first.portalSchedule.action, 'updated');
      assert.equal(first.pageReceipt.spaceId, 'space-a2ui');
      assert.ok(first.pageReceipt.requestId);
      assert.deepEqual(first.pageReceipt.pages, [{ pageId: 'page-1', version: 2, action: 'created' }]);

      calls.length = 0;
      const second = await applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifestFile }, host)) as any;
      assert.equal(second.meta[0].action, 'unchanged');
      assert.equal(second.pages[0].action, 'unchanged');
      assert.equal(second.pages[0].datasources[0].action, 'unchanged');
      assert.equal(second.portalSchedule.action, 'unchanged');
      assert.deepEqual(second.pageReceipt.pages, [{ pageId: 'page-1', version: 2, action: 'unchanged' }]);
      assert.ok(!calls.includes('PUT /meta'));
      assert.ok(!calls.includes('POST /pages'));
      assert.ok(!calls.includes('POST /pages/page-1/datasources/bind'));
      assert.ok(!calls.includes('PUT /portal/schedule'));

      publishedDigest = 'sha256:' + '0'.repeat(64);
      calls.length = 0;
      await assert.rejects(() => applyWorkspaceManifest.execute(ctx({ manifest: manifestFile }, host)), /publish.*digest/i);
      assert.ok(!calls.some(call => call.startsWith('PUT ') || call.includes('/datasources/bind')));
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace apply uses only the current page UI and datasource mappings, without replaying stale bindings', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-current-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const host = 'http://workspace-apply-current.local';
  const manifest = path.join(dir, 'manifest.json');
  const ui = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  ui.datasets = [{ id: 'cases', columns: [{ key: 'name', label: 'Name', type: 'string', nullable: false }], rows: [] }];
  const source = { key: 'history', datasetId: 'cases', kind: 'asset', assetPath: 'cases.json' };
  fs.writeFileSync(manifest, JSON.stringify({
    workspaceId: 'space-a2ui', pages: [{ pageKey: 'cases', shareResults: true, ui, datasources: [source] }],
  }));
  const saved = { id: 'page-1', title: ui.title, pageKey: 'cases', version: 4 };
  const datasources = { mappings: [source] };
  const calls: string[] = [];
  let detail: Record<string, unknown> = {};
  await withMockWorkspaceApi(host, (url, init) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url.endsWith('/pages'))
      return Response.json({ ok: true, data: { items: [saved] } });
    if (method === 'GET' && url.endsWith('/pages/page-1'))
      return Response.json({ ok: true, data: { ...saved, ...detail } });
    calls.push(method);
    return Response.json({ ok: true, data: { version: 5 } });
  }, async () => {
    const run = () => applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifest }, host));
    detail = { reportJson: JSON.stringify(ui), queryBindingJson: datasources };
    await assert.rejects(run(), /A2UI v3/);
    detail = { ui: { schemaVersion: 2, blocks: [] }, datasources };
    await assert.rejects(run(), /A2UI v3/);
    detail = {
      ui, datasources,
      queryBindingJson: { parameterBindings: [{ controlId: 'obsolete', targetKey: 'history', paramName: 'old' }] },
    };
    const result = await run() as any;
    assert.equal(result.pages[0].action, 'unchanged');
    assert.deepEqual(result.pages[0].datasources, [{ key: 'history', action: 'unchanged' }]);
    assert.deepEqual(calls, []);
  });
});

test('workspace apply matches cli-page sha256 sourceMessageId, compares parsed ui, converges parameterBindings, and allows token columns while blocking secret literals', async () => {
  const host = 'http://workspace-apply-convergence.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-conv-'));
  try {
    const uiWithTokens = {
      schemaVersion: 3,
      kind: 'interactive',
      title: 'Token Usage',
      sources: [{ kind: 'user', description: 'LLM token metrics' }],
      datasets: [{
        id: 'token_usage',
        columns: [
          { key: 'dt', label: 'Date', type: 'date', nullable: false },
          { key: 'token', label: 'Token', type: 'number', nullable: false, additive: true },
          { key: 'tokens', label: 'Tokens', type: 'number', nullable: false, additive: true },
        ],
        rows: [{ rowId: 'r1', values: { dt: '2026-12-01', token: 42, tokens: 100 } }],
      }],
      controls: [
        { id: 'date_filter', kind: 'filter', type: 'dateRange', label: 'Date Range', datasetId: 'token_usage', column: 'dt' },
      ],
      ui: [
        {
          id: 'token_metrics',
          _type: 'Metrics',
          title: 'Tokens',
          datasetId: 'token_usage',
          items: [{ id: 'sum_token', label: 'Token Sum', operation: 'sum', column: 'token' }],
        },
      ],
      actions: [],
    };

    // Inline UI with a secret literal must still be rejected
    const badLiteralManifest = path.join(dir, 'bad-literal.json');
    fs.writeFileSync(badLiteralManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      pages: [{
        pageKey: 'bad-ui-secret',
        ui: {
          ...uiWithTokens,
          ui: [{ id: 't1', _type: 'Text', text: 'sk-1234567890abcdef1234' }],
        },
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badLiteralManifest }, host)), /Plaintext secret/);

    // secretValues container must still be rejected
    const badContainerManifest = path.join(dir, 'bad-container.json');
    fs.writeFileSync(badContainerManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      secretValues: { token: 'abc' },
      pages: [],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badContainerManifest }, host)), /Plaintext secret/);

    // Invalid parameterBindings reference checks
    const badCtrlBindingManifest = path.join(dir, 'bad-ctrl.json');
    fs.writeFileSync(badCtrlBindingManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      pages: [{
        pageKey: 'usage-page',
        ui: uiWithTokens,
        datasources: [{
          kind: 'warehouse-sql',
          key: 'sql_usage',
          datasetId: 'token_usage',
          projectId: 1,
          sql: 'SELECT dt, token, tokens FROM llm_usage LIMIT 100',
        }],
        parameterBindings: [{ controlId: 'missing_ctrl', targetKey: 'sql_usage', paramName: 'start_date' }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badCtrlBindingManifest }, host)), /must exist in page controls/);

    const badTargetBindingManifest = path.join(dir, 'bad-target.json');
    fs.writeFileSync(badTargetBindingManifest, JSON.stringify({
      workspaceId: 'space-a2ui',
      pages: [{
        pageKey: 'usage-page',
        ui: uiWithTokens,
        datasources: [{
          kind: 'warehouse-sql',
          key: 'sql_usage',
          datasetId: 'token_usage',
          projectId: 1,
          sql: 'SELECT dt, token, tokens FROM llm_usage LIMIT 100',
        }],
        parameterBindings: [{ controlId: 'date_filter', targetKey: 'missing_key', paramName: 'start_date' }],
      }],
    }));
    assert.throws(() => applyWorkspaceManifest.validate!(ctx({ manifest: badTargetBindingManifest }, host)), /must exist in page datasources/);

    const pageKey = 'usage-page';
    const expectedSourceMessageId = `cli-page:${createHash('sha256').update(JSON.stringify(pageKey)).digest('hex')}`;
    const sqlMapping = {
      kind: 'warehouse-sql',
      key: 'sql_usage',
      datasetId: 'token_usage',
      projectId: 1,
      sql: 'SELECT dt, token, tokens FROM llm_usage LIMIT 100',
    };

    const manifestPath = path.join(dir, 'manifest.json');
    const writeManifest = (bindings: Array<{ controlId: string; targetKey: string; paramName: string }>) => {
      fs.writeFileSync(manifestPath, JSON.stringify({
        workspaceId: 'space-a2ui',
        pages: [{
          pageKey,
          ui: uiWithTokens,
          shareResults: true,
          datasources: [sqlMapping],
          parameterBindings: bindings,
        }],
      }));
    };

    const initialBindings = [{ controlId: 'date_filter', targetKey: 'sql_usage', paramName: 'start_date' }];
    const updatedBindings = [{ controlId: 'date_filter', targetKey: 'sql_usage', paramName: 'date_range' }];
    writeManifest(initialBindings);

    let storedBindings = initialBindings;
    let pageVisibility = 'space';
    const calls: Array<{ method: string; suffix: string; body?: any }> = [];

    await withMockWorkspaceApi(host, async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = new URL(url);
      const suffix = u.pathname.replace('/agent/api/cli/workspace/v1/agent-spaces/space-a2ui', '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, suffix, body });

      if (method === 'GET' && suffix === '/pages') {
        return Response.json({
          ok: true,
          data: {
            items: [{
              id: 'page-hashed',
              visibility: pageVisibility,
              sourceMessageId: expectedSourceMessageId,
              title: 'Token Usage',
            }],
          },
        });
      }
      if (method === 'GET' && suffix === '/pages/page-hashed') {
        return Response.json({
          ok: true,
          data: {
            id: 'page-hashed',
            version: 5,
            title: 'Token Usage',
            ui: uiWithTokens,
            reportJson: JSON.stringify(uiWithTokens),
            datasources: {
              mappings: [sqlMapping],
              parameterBindings: storedBindings,
            },
          },
        });
      }
      if (method === 'POST' && suffix === '/pages/page-hashed/datasources/bind') {
        storedBindings = body.parameterBindings;
        return Response.json({ ok: true, data: { pageId: 'page-hashed', version: 6 } });
      }
      throw new Error(`Unexpected call: ${method} ${suffix}`);
    }, async () => {
      // Unchanged when matched via sha256(JSON.stringify(pageKey)), detail.ui, datasources.mappings, and parameterBindings
      const unchangedRun = await applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifestPath }, host)) as any;
      assert.equal(unchangedRun.pages[0].pageId, 'page-hashed');
      assert.equal(unchangedRun.pages[0].action, 'unchanged');
      assert.equal(unchangedRun.pages[0].datasources[0].action, 'unchanged');
      assert.ok(!calls.some((c) => c.method === 'PATCH' || c.method === 'POST'));

      // Changing only parameterBindings triggers datasources/bind with updated parameterBindings
      calls.length = 0;
      writeManifest(updatedBindings);
      const updatedRun = await applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifestPath }, host)) as any;
      assert.equal(updatedRun.pages[0].action, 'unchanged');
      assert.equal(updatedRun.pages[0].datasources[0].action, 'bound');
      assert.equal(updatedRun.pages[0].version, 6);
      const bindCall = calls.find((c) => c.method === 'POST' && c.suffix === '/pages/page-hashed/datasources/bind');
      assert.ok(bindCall);
      assert.deepEqual(bindCall.body.parameterBindings, updatedBindings);

      pageVisibility = 'private';
      const privateManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      privateManifest.pages[0].shareResults = false;
      privateManifest.pages[0].parameterBindings = initialBindings;
      fs.writeFileSync(manifestPath, JSON.stringify(privateManifest));
      calls.length = 0;
      const privateResult = await applyWorkspaceManifest.execute(ctx({ manifest: manifestPath }, host)) as any;
      assert.equal(privateResult.pages[0].datasources[0].action, 'bound');
      assert.equal(calls.find(call => call.suffix.endsWith('/datasources/bind'))?.body.shareResults, false);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace apply converges meta, scripts, and pages concurrently (bounded <= 4) while preserving manifest order', async () => {
  const host = 'http://workspace-apply-concurrent.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-conc-'));
  try {
    const scriptFiles = ['s0', 's1', 's2', 's3', 's4'].map((name) => {
      const file = path.join(dir, `${name}.py`);
      fs.writeFileSync(file, `print('{"id": "${name}", "columns": [], "rows": []}')\n`);
      return { name, file };
    });

    const pages = ['p0', 'p1', 'p2', 'p3', 'p4'].map((pageKey) => ({
      pageKey,
      shareResults: true,
      ui: {
        schemaVersion: 3,
        kind: 'interactive',
        title: `Page ${pageKey}`,
        sources: [{ kind: 'user', description: `Source ${pageKey}` }],
        datasets: [{ id: 'd1', columns: [{ key: 'k', label: 'K', type: 'string', nullable: false }], rows: [] }],
        controls: [],
        ui: [{ id: 't1', _type: 'Text', text: `Hello ${pageKey}` }],
        actions: [],
      },
      datasources: [{ kind: 'warehouse-sql', key: 'ds1', datasetId: 'd1', projectId: 1, sql: 'SELECT 1' }],
    }));

    const meta = ['t0', 't1', 't2', 't3', 't4'].map((tableName) => ({
      sceneId: 'conc_scene',
      tableName,
      title: `Table ${tableName}`,
      fields: [{ key: 'f1', label: 'F1', type: 'text' }],
      actions: [],
    }));

    const manifestPath = path.join(dir, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify({
      workspaceId: 'space-a2ui',
      meta,
      scripts: scriptFiles.map((s) => ({ file: `./${s.name}.py`, destinationPath: `scripts/${s.name}.py` })),
      pages,
    }));

    let inFlightMeta = 0;
    let maxInFlightMeta = 0;
    let inFlightScripts = 0;
    let maxInFlightScripts = 0;
    let inFlightPages = 0;
    let maxInFlightPages = 0;
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    await withMockWorkspaceApi(host, async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = new URL(url);
      const suffix = u.pathname.replace('/agent/api/cli/workspace/v1/agent-spaces/space-a2ui', '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method === 'GET' && suffix === '/meta') return Response.json({ ok: true, data: { items: [] } });
      if (method === 'PUT' && suffix === '/meta') {
        inFlightMeta += 1;
        maxInFlightMeta = Math.max(maxInFlightMeta, inFlightMeta);
        // Reverse delay so later items resolve first, verifying deterministic ordering
        const idx = Number(String(body.tableName).slice(1));
        await delay((5 - idx) * 10);
        inFlightMeta -= 1;
        return Response.json({ ok: true, data: { meta: { ...body, revision: 1 } } });
      }
      if (method === 'POST' && suffix === '/pages/session-context') return scriptRuntimeReady();
      if (method === 'POST' && suffix === '/scripts/publish') {
        inFlightScripts += 1;
        maxInFlightScripts = Math.max(maxInFlightScripts, inFlightScripts);
        const idx = Number(String(body.scriptPath).match(/s(\d)/)?.[1] ?? 0);
        await delay((5 - idx) * 10);
        inFlightScripts -= 1;
        return Response.json({ ok: true, data: { assetId: `asset-${idx}`, scriptPath: body.scriptPath, scriptDigest: 'sha256:' + createHash('sha256').update(body.content).digest('hex') } });
      }
      if (method === 'GET' && suffix === '/pages') return Response.json({ ok: true, data: { items: [] } });
      if (method === 'POST' && suffix === '/pages') {
        inFlightPages += 1;
        maxInFlightPages = Math.max(maxInFlightPages, inFlightPages);
        const idx = Number(String(body.pageKey).slice(1));
        await delay((5 - idx) * 10);
        inFlightPages -= 1;
        return Response.json({ ok: true, data: { pageId: `page-${idx}`, version: 1, replayed: false } });
      }
      if (method === 'POST' && suffix.endsWith('/datasources/bind')) {
        return Response.json({ ok: true, data: { version: 2 } });
      }
      throw new Error(`Unexpected call: ${method} ${suffix}`);
    }, async () => {
      const result = await applyWorkspaceManifest.execute(ctx({ manifest: manifestPath }, host)) as any;
      assert.deepEqual(result.meta.map((m: any) => m.tableName), ['t0', 't1', 't2', 't3', 't4']);
      assert.deepEqual(result.scripts.map((s: any) => s.scriptPath), ['scripts/s0.py', 'scripts/s1.py', 'scripts/s2.py', 'scripts/s3.py', 'scripts/s4.py']);
      assert.deepEqual(result.pages.map((p: any) => p.pageKey), ['p0', 'p1', 'p2', 'p3', 'p4']);
      assert.ok(maxInFlightMeta >= 2 && maxInFlightMeta <= 4, `expected 2..4 concurrent meta upserts, got ${maxInFlightMeta}`);
      assert.ok(maxInFlightScripts >= 2 && maxInFlightScripts <= 4, `expected 2..4 concurrent script publishes, got ${maxInFlightScripts}`);
      assert.ok(maxInFlightPages >= 2 && maxInFlightPages <= 4, `expected 2..4 concurrent page creates, got ${maxInFlightPages}`);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace apply rejects a retired source before writing and still accepts JSON assets', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-manifest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const manifest = path.join(dir, 'manifest.json');
  const ui = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  ui.datasets = [{ id: 'events', columns: [{ key: 'event_id', label: 'Event ID', type: 'string', nullable: false }], rows: [] }];
  const input = (source: Record<string, unknown>) => {
    const mapping = { key: 'history', datasetId: 'events', ...source };
    fs.writeFileSync(manifest, JSON.stringify({
      workspaceId: 'space-a2ui', pages: [{ pageKey: 'overview', shareResults: true, ui, datasources: [mapping] }],
    }));
    return ctx({ manifest: '@' + manifest });
  };
  assert.throws(() => applyWorkspaceManifest.validate!(input({
    kind: 'csv-window', files: ['events.csv'], primaryKey: 'event_id',
  })), /kind is unsupported/);
  const preview = applyWorkspaceManifest.dryRun!(input({ kind: 'asset', assetPath: 'events.json' })) as any;
  assert.deepEqual(preview.body.pages[0].datasources, [{ key: 'history', kind: 'asset', datasetId: 'events' }]);
});

test('workspace asset upload sends one unmodified file per request for CSV and Excel', async (t) => {
  const { uploadWorkspaceAsset } = await import('../src/commands/workspace/asset/upload.ts');
  const host = 'http://asset-upload.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-upload-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [
    { name: 'visits.csv', type: 'text/csv', bytes: Buffer.from('id,note\r\n1,"first,\r\nline"\r\n2,end') },
    {
      name: 'visits.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: fs.readFileSync(new URL('./fixtures/local-data/13_multi_sheet.xlsx', import.meta.url)),
    },
  ];
  const received: typeof files = [];
  await withMockWorkspaceApi(host, async (url, init) => {
    assert.match(url, /documents\/upload$/);
    const form = init?.body as FormData;
    assert.deepEqual(Array.from(form.keys()).sort(), ['file', 'path']);
    assert.equal(form.get('path'), 'folder');
    const file = form.get('file') as File;
    received.push({ name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
    return Response.json({ ok: true, data: { path: 'folder/' + file.name, size: file.size, assetId: file.name } });
  }, async () => {
    for (const { name, bytes } of files) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, bytes);
      const input = ctx({ workspaceId: 'space-a2ui', file, path: 'folder' }, host);
      uploadWorkspaceAsset.validate!(input);
      const preview = await uploadWorkspaceAsset.dryRun!(input) as any;
      assert.deepEqual(preview.body, { file, path: 'folder' });
      assert.deepEqual(await uploadWorkspaceAsset.execute(input), {
        path: 'folder/' + name, size: bytes.length, assetId: name,
      });
    }
    assert.deepEqual(received, files);
  });
});

test('workspace apply achieves 0 mutations on second run across paginated pages, server-derived fields, trimmed SQL/meta, env/api_key identifiers, and unbinds removed datasources', async () => {
  const host = 'http://workspace-apply-idempotent-v2.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-idem-v2-'));
  try {
    const pageKey = 'paginated-deep-page';
    const sourceMessageId = `cli-page:${createHash('sha256').update(JSON.stringify(pageKey)).digest('hex')}`;
    const manifestFile = path.join(dir, 'idempotent.yaml');

    const writeYamlManifest = (includeExtraDatasource: boolean) => {
      fs.writeFileSync(manifestFile, `
meta:
  - sceneId: ops_scene
    tableName: ops_items
    title: "  Ops Items  "
    fields:
      - key: api_key
        label: "  API Key Label  "
        type: text
      - key: env
        label: "Environment"
        type: text
    actions:
      - actionId: trigger_hook
        label: "  Trigger  "
        allowedRoles: [OWNER, ADMIN]
        fromStatuses: [draft]
        toStatus: sent
        callback:
          kind: webhook
pages:
  - pageKey: ${pageKey}
    shareResults: true
    ui:
      schemaVersion: 3
      kind: interactive
      title: Deep Idempotency Page
      sources:
        - id: src_sql
          kind: user
          description: Warehouse source
      datasets:
        - id: sql_ds
          columns:
            - { key: env, label: Env, type: string, nullable: false }
            - { key: api_key, label: Key Name, type: string, nullable: false }
            - { key: spend, label: Spend, type: number, nullable: false, additive: true }
          rows: []
        - id: asset_ds
          columns:
            - { key: event_id, label: Event ID, type: string, nullable: false }
          rows: []
        - id: rpt_ds
          columns:
            - { key: dt, label: Date, type: date, nullable: false }
          rows: []
      controls:
        - id: env_ctrl
          kind: filter
          type: select
          label: Environment
          datasetId: sql_ds
          column: env
      ui:
        - id: kpi_block
          _type: Metrics
          title: Spend KPI
          datasetId: sql_ds
          pendingData: true
          items:
            - { id: total_spend, label: Spend, operation: sum, column: spend }
        - id: narrative_block
          _type: Text
          text: "Headline summary: {{total_spend}}"
          pendingData: true
          metricRefs:
            - { blockId: kpi_block, metricId: total_spend }
      actions: []
    datasources:
      - kind: warehouse-sql
        key: sql_main
        datasetId: sql_ds
        projectId: 1
        sql: |
          SELECT env, api_key, spend
          FROM ops_metrics
          WHERE env = :env
      - kind: asset
        key: asset_main
        datasetId: asset_ds
        assetPath: data/events.json
${includeExtraDatasource ? `      - kind: ae-report
        key: rpt_extra
        datasetId: rpt_ds
        projectId: 1
        reportId: 42
        mapping:
          datasetId: rpt_ds
          scope: detail
          titles: [Date]
          columns: { dt: 0 }
          keyColumns: [dt]
` : ''}    parameterBindings:
      - { controlId: env_ctrl, targetKey: sql_main, paramName: env }
`);
    };

    writeYamlManifest(true);
    // Validate accepts `env` and `api_key` field/column/param names without false-positive secret error
    applyWorkspaceManifest.validate!(ctx({ space: 'space-a2ui', manifest: manifestFile }, host));

    let boundKeys = new Set(['sql_main', 'asset_main', 'rpt_extra']);
    const mutations: string[] = [];
    let pageListCalls = 0;

    await withMockWorkspaceApi(host, async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = new URL(url);
      const suffix = u.pathname.replace('/agent/api/cli/workspace/v1/agent-spaces/space-a2ui', '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== 'GET') mutations.push(`${method} ${suffix}`);

      if (method === 'GET' && suffix === '/meta') {
        return Response.json({
          ok: true,
          data: {
            items: [{
              sceneId: 'ops_scene',
              tableName: 'ops_items',
              title: 'Ops Items',
              initialStatus: 'draft',
              permissions: {
                create: { roles: ['OWNER', 'ADMIN'] },
                update: { roles: ['OWNER', 'ADMIN'], scope: 'all' },
                delete: { roles: ['OWNER', 'ADMIN'], scope: 'all' },
              },
              fields: [
                { key: 'api_key', label: 'API Key Label', type: 'text' },
                { key: 'env', label: 'Environment', type: 'text' },
              ],
              actions: [{
                actionId: 'trigger_hook',
                label: 'Trigger',
                allowedRoles: ['OWNER', 'ADMIN'],
                fromStatuses: ['draft'],
                toStatus: 'sent',
                requireComment: false,
                callback: { kind: 'webhook', urlSecretKey: 'A2UI_CALLBACK_URL' },
              }],
              revision: 4,
            }],
          },
        });
      }

      if (method === 'GET' && suffix === '/pages') {
        pageListCalls += 1;
        if (u.searchParams.get('cursor') === 'page-cursor-2') {
          return Response.json({
            ok: true,
            data: {
              items: [{ id: 'page-deep-2', visibility: 'space', sourceMessageId, title: 'Deep Idempotency Page' }],
              nextCursor: null,
            },
          });
        }
        return Response.json({
          ok: true,
          data: {
            items: [{ id: 'page-other-1', visibility: 'space', pageKey: 'other-page', title: 'Other' }],
            nextCursor: 'page-cursor-2',
          },
        });
      }

      if (method === 'GET' && suffix === '/pages/page-deep-2') {
        const mappings: Record<string, unknown>[] = [];
        if (boundKeys.has('sql_main')) {
          mappings.push({
            kind: 'warehouse-sql',
            key: 'sql_main',
            datasetId: 'sql_ds',
            projectId: 1,
            sql: 'SELECT env, api_key, spend\nFROM ops_metrics\nWHERE env = :env',
          });
        }
        if (boundKeys.has('asset_main')) {
          mappings.push({
            kind: 'asset',
            key: 'asset_main',
            datasetId: 'asset_ds',
            assetPath: 'data/events.json',
          });
        }
        if (boundKeys.has('rpt_extra')) {
          mappings.push({
            kind: 'ae-report',
            key: 'rpt_extra',
            datasetId: 'rpt_ds',
            projectId: 1,
            reportId: 42,
            fingerprint: 'sha256:' + 'f'.repeat(64),
            mapping: {
              datasetId: 'rpt_ds',
              scope: 'detail',
              titles: ['Date'],
              columns: { dt: 0 },
              keyColumns: ['dt'],
            },
          });
        }
        return Response.json({
          ok: true,
          data: {
            id: 'page-deep-2',
            version: 7,
            visibility: 'space',
            title: 'Deep Idempotency Page',
            ui: {
              schemaVersion: 3,
              kind: 'interactive',
              title: 'Deep Idempotency Page',
              sources: [{
                id: 'src_sql',
                kind: 'user',
                description: 'Warehouse source',
                snapshotVersion: 7,
              }],
              datasets: [
                {
                  id: 'sql_ds',
                  columns: [
                    { key: 'env', label: 'Env', type: 'string', nullable: false },
                    { key: 'api_key', label: 'Key Name', type: 'string', nullable: false },
                    { key: 'spend', label: 'Spend', type: 'number', nullable: false, additive: true },
                  ],
                  rows: [{ rowId: 'live_row_1', values: { env: 'prod', api_key: 'main', spend: 120 } }],
                },
                {
                  id: 'asset_ds',
                  columns: [{ key: 'event_id', label: 'Event ID', type: 'string', nullable: false }],
                  rows: [{ rowId: 'asset_row_1', values: { event_id: 'ev_1' } }],
                },
                {
                  id: 'rpt_ds',
                  columns: [{ key: 'dt', label: 'Date', type: 'date', nullable: false }],
                  rows: boundKeys.has('rpt_extra') ? [{ rowId: 'rpt_row_1', values: { dt: '2026-12-01' } }] : [],
                },
              ],
              controls: [{
                id: 'env_ctrl',
                kind: 'filter',
                type: 'select',
                label: 'Environment',
                datasetId: 'sql_ds',
                column: 'env',
              }],
              ui: [
                {
                  id: 'kpi_block',
                  _type: 'Metrics',
                  title: 'Spend KPI',
                  datasetId: 'sql_ds',
                  snapshotVersion: 7,
                  items: [{ id: 'total_spend', label: 'Spend', operation: 'sum', column: 'spend' }],
                },
                {
                  id: 'narrative_block',
                  _type: 'Text',
                  text: 'Headline summary: {{total_spend}}',
                  snapshotVersion: 7,
                  metricRefs: [{ blockId: 'kpi_block', metricId: 'total_spend' }],
                },
              ],
              actions: [],
            },
            datasources: {
              mappings,
              parameterBindings: [{ controlId: 'env_ctrl', targetKey: 'sql_main', paramName: 'env' }],
            },
          },
        });
      }

      if (method === 'POST' && suffix === '/pages/page-deep-2/datasources/unbind') {
        boundKeys.delete(body.key);
        return Response.json({ ok: true, data: { pageId: 'page-deep-2', version: 8 } });
      }

      throw new Error(`Unexpected call: ${method} ${suffix}`);
    }, async () => {
      // Second-run idempotency check: 0 mutations despite server defaults, server-derived fields, populated rows, and cursor pagination
      const idemResult = await applyWorkspaceManifest.execute(ctx({ space: 'space-a2ui', manifest: manifestFile }, host)) as any;
      assert.equal(pageListCalls, 2, 'Expected cursor pagination across GET /pages');
      assert.deepEqual(mutations, []);
      assert.equal(idemResult.meta[0].action, 'unchanged');
      assert.equal(idemResult.pages[0].action, 'unchanged');
      assert.deepEqual(
        idemResult.pages[0].datasources,
        [
          { key: 'sql_main', action: 'unchanged' },
          { key: 'asset_main', action: 'unchanged' },
          { key: 'rpt_extra', action: 'unchanged' },
        ],
      );

      // Removing `rpt_extra` from the manifest unbinds the stale datasource cleanly
      writeYamlManifest(false);
      const unbindResult = await applyWorkspaceManifest.execute(ctx({ space: 'space-a2ui', manifest: manifestFile }, host)) as any;
      assert.deepEqual(mutations, ['POST /pages/page-deep-2/datasources/unbind']);
      assert.equal(unbindResult.pages[0].action, 'unchanged');
      assert.deepEqual(
        unbindResult.pages[0].datasources,
        [
          { key: 'rpt_extra', action: 'unbound' },
          { key: 'sql_main', action: 'unchanged' },
          { key: 'asset_main', action: 'unchanged' },
        ],
      );
      assert.deepEqual(unbindResult.pageReceipt.pages, [{ pageId: 'page-deep-2', version: 8, action: 'unbound' }]);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an unavailable personal script runtime blocks publishing and manifest writes before any workspace mutation', async (t) => {
  const host = 'http://script-unavailable.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-unavailable-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'transform.mjs');
  fs.writeFileSync(file, 'console.log("not transferred")');
  const manifest = path.join(dir, 'manifest.json');
  fs.writeFileSync(
    manifest,
    JSON.stringify({ workspaceId: 'space-a2ui', scripts: [{ file: './transform.mjs' }] }),
  );
  const calls: string[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      calls.push(url);
      assert.ok(url.endsWith('/pages/session-context'));
      assert.doesNotMatch(String(init?.body), /not transferred|transform/);
      return Response.json({
        ok: true,
        data: {
          userId: 'owner',
          companyId: 'company',
          spaceId: 'space-a2ui',
          capabilities: {
            spaceType: 'personal',
            scriptPublish: false,
            scriptUnavailableReason: 'runtime_unavailable',
          },
        },
      });
    },
    async () => {
      for (const run of [
        () => publishWorkspaceScript.execute(ctx({ workspaceId: 'space-a2ui', file, preview: true }, host)),
        () => publishWorkspaceScript.execute(ctx({ workspaceId: 'space-a2ui', file }, host)),
        () => applyWorkspaceManifest.execute(ctx({ manifest }, host)),
      ]) {
        await assert.rejects(run, (err: any) => {
          assert.equal(err.code, 'SCRIPT_RUNTIME_UNAVAILABLE');
          assert.doesNotMatch(err.message, /recover|restart|upgrade/i);
          return true;
        });
      }
      assert.equal(calls.length, 3);
    },
  );
});

test('review and binding previews distinguish a read-only live table from explicit record maintenance', async (t) => {
  const host = 'http://bind-mode.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approved-mode-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'mapping.json');
  const base = { kind: 'app-table', key: 'ledger', datasetId: 'rows', sceneId: 'shift', tableName: 'tasks' };
  for (const recordMode of [undefined, 'edit', 'unsupported']) {
    fs.writeFileSync(file, JSON.stringify({ ...base, recordMode }));
    const input = ctx({ workspaceId: 'space-a2ui', pageId: 'ledger', version: 1, mapping: file }, host);
    if (recordMode === 'unsupported') {
      assert.throws(() => bindPageSource.validate!(input), /recordMode/);
      continue;
    }
    const preview: any = await bindPageSource.dryRun!(input);
    assert.deepEqual(preview.body.mappingTarget, { ...base, recordMode: recordMode ?? 'read' });
    await withMockWorkspaceApi(
      host,
      (url, init) => {
        assert.ok(url.endsWith('/pages/ledger/datasources/bind'));
        assert.deepEqual(JSON.parse(String(init?.body)).mapping, preview.body.mappingTarget);
        return Response.json({ ok: true, data: { version: 2 } });
      },
      async () => {
        await bindPageSource.execute(input);
      },
    );
  }
});

test('workspace apply defaults omitted meta.actions to [] like workspace meta upsert', async (t) => {
  const host = 'http://apply-meta-default.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-apply-meta-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const manifestPath = path.join(dir, 'manifest.yaml');
  fs.writeFileSync(
    manifestPath,
    [
      'workspaceId: space-a2ui',
      'meta:',
      '  - sceneId: ops',
      '    tableName: checklist',
      '    title: Checklist',
      '    fields:',
      '      - key: title',
      '        label: Title',
      '        type: text',
    ].join('\n'),
  );
  const postedMeta: any[] = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      if (url.endsWith('/meta') && init?.method === 'GET') {
        return Response.json({ ok: true, data: { items: [] } });
      }
      if (url.endsWith('/meta') && init?.method === 'PUT') {
        postedMeta.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true, data: { meta: { revision: 1 } } });
      }
      return Response.json({ ok: true, data: {} });
    },
    async () => {
      const result: any = await applyWorkspaceManifest.execute(ctx({ manifest: '@' + manifestPath }, host));
      assert.equal(result.meta.length, 1);
      assert.equal(result.meta[0].action, 'created');
      assert.deepEqual(postedMeta[0].actions, []);
    },
  );
});

test('workspace record create and update accept inline JSON and @file for --row-json', async (t) => {
  const host = 'http://records-row-json.local';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-row-json-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rowFile = path.join(dir, 'row.json');
  fs.writeFileSync(rowFile, JSON.stringify({ title: 'From file', priority: 'high' }));

  const sent: Array<{ method: string; url: string; body: any }> = [];
  await withMockWorkspaceApi(
    host,
    (url, init) => {
      sent.push({ method: String(init?.method), url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true, data: { id: 'rec_1', version: 2 } });
    },
    async () => {
      await createProposalRecord.execute(ctx({
        workspaceId: 'space-a2ui',
        sceneId: 'ops',
        tableName: 'tasks',
        rowJson: '{"title":"Inline item"}',
      }, host));
      await updateProposalRecord.execute(ctx({
        workspaceId: 'space-a2ui',
        sceneId: 'ops',
        tableName: 'tasks',
        recordId: 'rec_1',
        recordVersion: 1,
        rowJson: '@' + rowFile,
      }, host));
    },
  );
  assert.deepEqual(sent[0].body.rowJson, { title: 'Inline item' });
  assert.deepEqual(sent[1].body.rowJson, { title: 'From file', priority: 'high' });
  assert.throws(
    () => createProposalRecord.validate!(ctx({
      workspaceId: 'space-a2ui', sceneId: 'ops', tableName: 'tasks', rowJson: '{}',
    }, host)),
    /non-empty object/,
  );
  assert.throws(
    () => createProposalRecord.validate!(ctx({
      workspaceId: 'space-a2ui', sceneId: 'ops', tableName: 'tasks', rowJson: '[]',
    }, host)),
    /non-empty object/,
  );
});
