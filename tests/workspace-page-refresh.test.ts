import { bindPageSource, runPageSources, unbindPageSource, getWorkspacePageSchedule, setWorkspacePageSchedule } from "../src/commands/workspace/page/index.ts";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RuntimeContext } from '../src/framework/types.ts';

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    str: (key) => typeof values[key] === 'string' ? values[key] : '',
    num: (key) => Number(values[key] ?? 0),
    bool: (key) => values[key] === true,
    has: (key) => Object.hasOwn(values, key) && values[key] !== undefined,
    host: () => 'http://fixture.invalid',
  } as RuntimeContext;
}

test('schedule dry-run supports --snapshot optimistic locking and compatible version payload', () => {
  const snapshot = 'a'.repeat(64);
  const values = { workspaceId: 'space', pageId: 'page', version: 3, snapshot, enabled: false, cron: '0 9 * * *' };
  const preview = setWorkspacePageSchedule.dryRun!(ctx(values)) as any;
  assert.equal(preview.method, 'PUT');
  assert.ok(preview.url.endsWith('/pages/page/schedule'));
  assert.deepEqual(preview.body, { version: 3, snapshot, enabled: false, cronExpression: '0 9 * * *' });

  // Compatible payload when --snapshot is omitted
  const legacyValues = { workspaceId: 'space', pageId: 'page', version: 3, enabled: true, cron: '0 9 * * *' };
  const legacyPreview = setWorkspacePageSchedule.dryRun!(ctx(legacyValues)) as any;
  assert.deepEqual(legacyPreview.body, { version: 3, enabled: true, cronExpression: '0 9 * * *' });

  assert.equal(setWorkspacePageSchedule.risk, 'high-risk-write');
  assert.equal((getWorkspacePageSchedule.dryRun!(ctx(values)) as any).method, 'GET');
  assert.throws(() => setWorkspacePageSchedule.validate!(ctx({ ...values, snapshot: 'not-hex' })), /snapshot/);
  assert.throws(() => setWorkspacePageSchedule.validate!(ctx({ ...values, cron: '' })), /cron/);
  const { enabled: _enabled, ...missing } = values;
  assert.throws(() => setWorkspacePageSchedule.validate!(ctx(missing)), /explicit/);
  assert.throws(() => setWorkspacePageSchedule.validate!(ctx({ ...values, version: 0 })), /version/);
});

test('keyed datasource commands preserve the target, require reviewed inputs and redact private values in previews', () => {
  const base = { workspaceId: 'space', pageId: 'page', version: 4 };
  const run = (values: Record<string, unknown>) => runPageSources.dryRun!(ctx({ ...base, ...values })) as any;
  assert.deepEqual(run({}).body, { version: 4 });
  assert.deepEqual(run({ key: 'cost' }).body, { version: 4, key: 'cost' });
  assert.throws(() => run({ key: '' }), /valid page datasource key/);
  assert.throws(() => unbindPageSource.validate!(ctx(base)), /valid page datasource key/);
  assert.equal(unbindPageSource.risk, 'high-risk-write');
  assert.equal(bindPageSource.risk, 'high-risk-write');
});

test('datasource-bind accepts warehouse-sql mappings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-warehouse-sql-'));
  try {
    const file = path.join(dir, 'sql-mapping.json');
    fs.writeFileSync(file, JSON.stringify({
      kind: 'warehouse-sql',
      key: 'sql_src',
      datasetId: 'overview_data',
      projectId: 9,
      sql: 'SELECT dt, spend FROM ad_daily LIMIT 100',
    }));
    const preview = bindPageSource.dryRun!(ctx({ workspaceId: 'space', pageId: 'page', version: 2, mapping: '@' + file, shareResults: true })) as any;
    assert.equal(preview.method, 'POST');
    assert.ok(preview.url.endsWith('/pages/page/datasources/bind'));
    assert.equal(preview.body.shareResults, true);
    assert.equal(preview.body.shareWith, 'space-members');
    assert.deepEqual(preview.body.mappingTarget, { kind: 'warehouse-sql', key: 'sql_src', datasetId: 'overview_data' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('datasource-bind supports --parameter-bindings from inline JSON and @file.json with validation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-param-bindings-'));
  try {
    const mappingFile = path.join(dir, 'mapping.json');
    fs.writeFileSync(mappingFile, JSON.stringify({
      kind: 'warehouse-sql',
      key: 'sql_src',
      datasetId: 'overview_data',
      projectId: 9,
      sql: 'SELECT dt, spend FROM ad_daily WHERE dt >= {{start_date}} LIMIT 100',
    }));

    const bindings = [
      { controlId: 'date_filter', targetKey: 'sql_src', paramName: 'start_date' },
    ];
    const inlinePreview = bindPageSource.dryRun!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: JSON.stringify(bindings),
      shareResults: true,
    })) as any;
    assert.deepEqual(inlinePreview.body.parameterBindings, bindings);

    const bindingsFile = path.join(dir, 'bindings.json');
    fs.writeFileSync(bindingsFile, JSON.stringify(bindings));
    const filePreview = bindPageSource.dryRun!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: '@' + bindingsFile,
    })) as any;
    assert.deepEqual(filePreview.body.parameterBindings, bindings);

    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: '{"not":"array"}',
    })), /JSON array/);

    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: 'not-json',
    })), /valid JSON array/);

    const tooMany = Array.from({ length: 31 }, (_, i) => ({
      controlId: `c_${i}`,
      targetKey: 'sql_src',
      paramName: `p_${i}`,
    }));
    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: JSON.stringify(tooMany),
    })), /at most 30/);

    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: JSON.stringify([{ controlId: '../bad', targetKey: 'sql_src', paramName: 'p1' }]),
    })), /controlId/);

    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: JSON.stringify([{ controlId: 'c1', targetKey: 'constructor', paramName: 'p1' }]),
    })), /targetKey/);

    assert.throws(() => bindPageSource.validate!(ctx({
      workspaceId: 'space',
      pageId: 'page',
      version: 2,
      mapping: '@' + mappingFile,
      parameterBindings: JSON.stringify([{ controlId: 'c1', targetKey: 'sql_src', paramName: 'bad;param' }]),
    })), /paramName/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('binding rejects a retired source and redacts the JSON asset path from previews', () => {
  const context = (source: Record<string, unknown>) => ctx({
    workspaceId: 'space', pageId: 'page', version: 2,
    mapping: JSON.stringify({ key: 'items', datasetId: 'items', ...source }),
  });
  const removed = context({ kind: 'csv-window', files: ['sample.csv'], primaryKey: 'code' });
  assert.throws(() => bindPageSource.validate!(removed), /--mapping/);
  assert.throws(() => bindPageSource.dryRun!(removed), /--mapping/);
  const preview = bindPageSource.dryRun!(context({ kind: 'asset', assetPath: 'private/items.json' })) as any;
  assert.deepEqual(preview.body.mappingTarget, { kind: 'asset', key: 'items', datasetId: 'items' });
  assert.doesNotMatch(JSON.stringify(preview.body), /private/);
});
