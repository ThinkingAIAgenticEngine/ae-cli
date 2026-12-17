import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  patchWorkspacePageCard,
  listWorkspacePageRevisions,
  confirmWorkspacePage,
  unarchiveWorkspacePage,
  createWorkspacePage,
  scaffoldWorkspacePage,
  cloneWorkspacePage,
} from '../src/commands/workspace/page/index.ts';
import { parseInteractiveView } from '../src/generated/a2ui-validator.js';
import type { RuntimeContext } from '../src/framework/types.ts';

function ctx(values: Record<string, unknown> = {}): RuntimeContext {
  const input = { workspaceId: 'space-a', pageId: 'page-a', version: 3, ...values };
  return {
    has: (k: string) => Object.hasOwn(input, k) && (input as any)[k] !== undefined,
    str: (k: string) => (typeof (input as any)[k] === 'string' ? (input as any)[k] : ''),
    num: (k: string) => Number((input as any)[k] ?? 0),
    bool: (k: string) => (input as any)[k] === true,
    host: () => 'http://test.local',
  } as RuntimeContext;
}

test('page extensions preview exact HTTP contracts without resolving a target', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-card-'));
  try {
    const card = { id: 'summary', _type: 'Text', text: 'Updated' };
    const file = path.join(dir, 'card.json');
    fs.writeFileSync(file, JSON.stringify(card));
    const patch = patchWorkspacePageCard.dryRun!(ctx({ blockId: 'summary', card: `@${file}` })) as any;
    assert.equal(patch.method, 'POST');
    assert.ok(patch.url.endsWith('/pages/page-a/patch-card'));
    assert.deepEqual(patch.body, { version: 3, blockId: 'summary', card });
    const revisions = listWorkspacePageRevisions.dryRun!(ctx({ limit: 20, version: undefined })) as any;
    assert.equal(revisions.method, 'GET');
    assert.ok(revisions.url.endsWith('/pages/page-a/revisions?limit=20'));
    assert.deepEqual((confirmWorkspacePage.dryRun!(ctx()) as any).body, { version: 3 });
    assert.equal(unarchiveWorkspacePage.risk, 'high-risk-write');
    assert.deepEqual((unarchiveWorkspacePage.dryRun!(ctx()) as any).body, { version: 3, archived: false });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('creation previews generate independent keys and support the space alias', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-ui-'));
  try {
    const ui = JSON.parse(
      fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'),
    );
    const file = path.join(dir, 'ui.json');
    fs.writeFileSync(file, JSON.stringify(ui));
    const input = ctx({
      workspaceId: undefined,
      space: 'shared-a',
      title: 'Overview',
      ui: `@${file}`,
    });
    const result = createWorkspacePage.dryRun!(input) as any;
    assert.ok(result.url.includes('/agent-spaces/shared-a/pages'));
    assert.equal(result.body.visibility, 'space');
    assert.deepEqual(result.body.ui, ui);
    assert.ok(result.body.pageKey);
    assert.notEqual((createWorkspacePage.dryRun!(input) as any).body.pageKey, result.body.pageKey);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('page creation derives its title without changing the JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-defaults-'));
  try {
    const ui = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
    const file = path.join(dir, 'page.json');
    fs.writeFileSync(file, JSON.stringify(ui));
    for (const source of [{ ui: file }, { ui: `@${file}` }]) {
      const preview = createWorkspacePage.dryRun!(ctx(source)) as any;
      assert.equal(preview.body.title, ui.title);
      assert.equal(preview.body.visibility, 'space');
      assert.equal(preview.body.shareConsent, true);
      assert.deepEqual(preview.body.ui, ui);
    }
    const renamed = createWorkspacePage.dryRun!(ctx({ ui: file, title: 'New registered title' })) as any;
    assert.equal(renamed.body.title, 'New registered title');
    assert.deepEqual(renamed.body.ui, ui);
    for (const title of ['', '  ', 'x'.repeat(121)]) {
      assert.throws(() => createWorkspacePage.validate!(ctx({ ui: file, title })), /title/);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('UI inputs reject unsafe or ambiguous requests before transport', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-invalid-'));
  try {
    const file = path.join(dir, 'ui.json');
    fs.writeFileSync(file, '{}');
    assert.throws(() => createWorkspacePage.validate!(ctx({ ui: file })), /A2UI v3/);
    const page = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
    delete page.title;
    fs.writeFileSync(file, JSON.stringify(page));
    assert.throws(() => createWorkspacePage.validate!(ctx({ ui: file })), /title/);
    assert.throws(
      () => createWorkspacePage.validate!(ctx({ title: 'Overview', ui: file, stdin: true })),
      /either/,
    );
    fs.copyFileSync(new URL('../skills/ae-page-builder/examples/private-demo.json', import.meta.url), file);
    assert.throws(
      () => createWorkspacePage.dryRun!(ctx({ title: 'Overview', ui: file, space: 'other' })),
      /same workspace/,
    );
    assert.throws(() => listWorkspacePageRevisions.validate!(ctx({ version: undefined, includeUi: true })), /requires/);
    assert.throws(() => listWorkspacePageRevisions.validate!(ctx({ version: undefined, limit: 101 })), /between/);
    fs.writeFileSync(file, 'x'.repeat(32768 + 1));
    assert.throws(() => patchWorkspacePageCard.validate!(ctx({ card: file })), /32768 bytes/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('piped UI reads survive a temporary gap between chunks', (t) => {
  const report = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  const raw = JSON.stringify(report);
  const parts = [raw.slice(0, 12), null, raw.slice(12), ''];
  t.mock.getter(process, 'stdin', () => ({ isTTY: false }) as typeof process.stdin);
  t.mock.method(fs, 'readSync', (fd: number, chunk: Buffer) => {
    assert.equal(fd, 0);
    const part = parts.shift();
    if (part === null) throw Object.assign(new Error('Try again'), { code: 'EAGAIN' });
    assert.notEqual(part, undefined);
    return chunk.write(part!);
  });
  const input = ctx({ stdin: true });
  createWorkspacePage.validate!(input);
  const preview = createWorkspacePage.dryRun!(input) as any;
  assert.deepEqual(preview.body.ui, report);
});

test('page scaffold generates zero-arg v3 skeletons for standard templates and requires scene/table with app-table stub for review', async () => {
  assert.equal(scaffoldWorkspacePage.usesAeHost, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-scaffold-'));
  try {
    for (const template of ['overview', 'comparison', 'drilldown', 'trend'] as const) {
      const result = await scaffoldWorkspacePage.execute(ctx({ template, title: `My ${template}` })) as any;
      assert.equal(result.template, template);
      assert.equal(result.ui.title, `My ${template}`);
      assert.equal(result.ui.proposalReview, undefined);
      for (const block of result.ui.ui) {
        if (block.datasetId) assert.equal(block.pendingData, undefined, `${template}/${block.id} has no query yet`);
      }
      const parsed = parseInteractiveView(result.ui);
      assert.equal(parsed.ok, true, `${template}: ${parsed.ok ? '' : parsed.reason}`);
      assert.equal(result.datasourceStubs.length, template === 'drilldown' ? 2 : 1);
      assert.deepEqual(result.datasourceStub, result.datasourceStubs[0]);
      assert.ok(result.datasourceStub.key);
      assert.ok(result.datasourceStub.datasetId);
    }

    // review template requires explicit --scene-id and --table-name (zero default table)
    assert.throws(() => scaffoldWorkspacePage.validate!(ctx({ template: 'review' })), /--scene-id and --table-name/);
    assert.throws(() => scaffoldWorkspacePage.validate!(ctx({ template: 'review', sceneId: 'creative_ops' })), /--scene-id and --table-name/);

    const customReview = await scaffoldWorkspacePage.execute(ctx({
      template: 'review',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
    })) as any;
    assert.equal(customReview.ui.proposalReview, undefined);
    assert.equal(customReview.datasourceStubs.length, 1);
    assert.deepEqual(customReview.datasourceStub, {
      key: 'review_source',
      datasetId: 'review_records',
      kind: 'app-table',
      sceneId: 'creative_ops',
      tableName: 'asset_reviews',
    });
    assert.equal(parseInteractiveView(customReview.ui).ok, true);

    const outputFile = path.join(dir, 'scaffolded.json');
    const saved = await scaffoldWorkspacePage.execute(ctx({ template: 'overview', output: outputFile })) as any;
    assert.equal(saved.saved, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(outputFile, 'utf8')), saved.ui);
    assert.throws(() => scaffoldWorkspacePage.validate!(ctx({ template: 'overview', output: outputFile })), /already exists/);
    assert.throws(() => scaffoldWorkspacePage.validate!(ctx({ template: 'unknown' })), /--template must be one of/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('page clone previews target space, pageKey, and title without altering source page', () => {
  const preview = cloneWorkspacePage.dryRun!(ctx({
    workspaceId: 'space-src',
    pageId: 'page-src',
    targetWorkspaceId: 'space-dst',
    pageKey: 'cloned-overview',
    title: 'Cloned Overview',
  })) as any;
  assert.equal(preview.method, 'POST');
  assert.ok(preview.url.endsWith('/agent-spaces/space-src/pages/page-src/clone'));
  assert.deepEqual(preview.body, {
    targetSpaceId: 'space-dst',
    pageKey: 'cloned-overview',
    title: 'Cloned Overview',
  });
  const minimal = cloneWorkspacePage.dryRun!(ctx({ workspaceId: 'space-src', pageId: 'page-src' })) as any;
  assert.deepEqual(minimal.body, {});
});
