import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishWorkspacePageReference, exportWorkspacePageSnapshot } from '../src/commands/workspace/page/publication.ts';
import { createWorkspacePage } from '../src/commands/workspace/page/commands.ts';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';
function ctx(values: Record<string, unknown>): RuntimeContext {
 return { str: (key) => typeof values[key] === 'string' ? values[key] : '', num: (key) => Number(values[key] ?? 0), bool: (key) => values[key] === true, host: () => 'http://fixture.invalid', has: (key) => Object.hasOwn(values, key) } as RuntimeContext;
}
test('reference publication keeps an explicit page without requiring sharing consent', () => {
 const input = { workspaceId: 'space', pageId: 'page', version: 2, name: 'live.ae-report.json', shareConsent: true };
 const preview = publishWorkspacePageReference.dryRun!(ctx(input)) as any;
 assert.ok(preview.url.endsWith('/pages/page/publish-reference'));
 assert.deepEqual(preview.body, { version: 2, name: 'live.ae-report.json', destinationPath: '', shareConsent: true });
 publishWorkspacePageReference.validate!(ctx({ ...input, shareConsent: false }));
 publishWorkspacePageReference.validate!(ctx({ ...input, shareConsent: undefined }));
 assert.throws(() => publishWorkspacePageReference.validate!(ctx({ ...input, name: '../bad.ae-report.json' })), /filename/);
});
test('snapshot dry-run refuses existing files before sending any request', () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-snapshot-'));
 try {
  const output = path.join(dir, 'snapshot.json'); fs.writeFileSync(output, 'keep');
  assert.throws(() => exportWorkspacePageSnapshot.validate!(ctx({ version: 2, output })), /exists/);
  assert.equal(fs.readFileSync(output, 'utf8'), 'keep');
 } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('snapshot preview can plan current-version lookup without making requests', () => {
 const output = path.join(os.tmpdir(), `page-preview-${process.pid}.json`);
 const preview = exportWorkspacePageSnapshot.dryRun!(ctx({ workspaceId: 'space', pageId: 'page', output })) as any;
 assert.equal(preview.method, 'GET');
 assert.ok(preview.url.endsWith('/pages/page'));
 assert.equal(preview.params.version, 'current');
 assert.ok(preview.params.snapshot_url.endsWith('/pages/page/export-snapshot?version=:current-version'));
 for (const version of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
  assert.throws(() => exportWorkspacePageSnapshot.validate!(ctx({ output, version })), /positive safe integer/);
 }
});

test('export preserves exact historical values and import verifies them against the destination before writing', async (t) => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-copy-'));
 const sourceHost = 'http://page-source.invalid';
 const targetHost = 'http://page-target.invalid';
 const report = {
  schemaVersion: 3, kind: 'interactive', title: 'Saved funding report', draft: true,
  summary: '2026-W47: fixed example retained',
  sources: [{ kind: 'user', description: 'Saved example values' }],
  datasets: [
   { id: 'proposals', columns: [{ key: 'balance', label: 'Balance', type: 'number', nullable: false }], rows: [{ rowId: 'source-record', values: { balance: 34600 } }] },
   { id: 'accounts', columns: [{ key: 'account', label: 'Account', type: 'string', nullable: false }], rows: [] },
  ],
  controls: [],
  ui: [
   { id: 'review', _type: 'Table', title: '2026-11-18 fixed title', datasetId: 'proposals', columns: ['balance'] },
   { id: 'note', _type: 'Text', text: 'GA-8801: $5,600, 1.40 days' },
  ],
  actions: [],
 };
 const layout={...report, summary:'Awaiting data',sources:[{kind:'suggestion',description:'Awaiting query'}],datasets:report.datasets.map(d=>({...d,rows:[]})),ui:[{id:'note',_type:'Text',text:'Awaiting data'}]};
 const output = path.join(dir, 'page.json');
 const envKeys = ['AE_CLI_TOKEN', 'AE_CLI_TOKEN_HOST', 'TE_CLAUDE_BASE_PATH', 'AE_API_PREFIX', 'TE_AGENT_CONVERSATION_ID'];
 const previousEnv = envKeys.map(key => process.env[key]);
 const calls: Array<{ method: string; url: string }> = [];
 let responseVersion = 2;
 let failureStatus = 0;
 let targetSpaceType: 'personal' | 'shared' = 'shared';
 t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.pathname === '/v1/ta/cli/token/renew') return Response.json({ return_code: 0 });
  const method = init?.method ?? 'GET';
  calls.push({ method, url: url.href });
  assert.equal(new Headers(init?.headers).get('cli-token'), 'cli_page_copy_fixture');
  if (url.pathname.endsWith('/target')) {
   assert.equal(url.searchParams.get('agentSpaceId'), url.origin === sourceHost ? 'source-space' : 'target-space');
   return Response.json({ ok: true, data: { agentSpaceId: url.origin === sourceHost ? 'source-space' : 'target-space', spaceType: url.origin === sourceHost ? 'personal' : targetSpaceType, role: 'OWNER' } });
  }
  if (url.origin === sourceHost) {
   assert.equal(method, 'GET');
   if (url.pathname === '/agent/api/cli/workspace/v1/agent-spaces/source-space/pages/source-page') {
    return Response.json({ ok: true, data: { id: 'source-page', version: 2 } });
   }
   assert.equal(url.pathname, '/agent/api/cli/workspace/v1/agent-spaces/source-space/pages/source-page/export-snapshot');
   assert.equal(url.searchParams.get('version'), '2');
   if (failureStatus) return Response.json({ ok: false, error: { type: 'validation', code: 'PAGE_VERSION_CONFLICT', message: 'Page version changed' } }, { status: failureStatus });
   return Response.json({ ok: true, data: { pageId: 'source-page', version: responseVersion, snapshot: report } });
  }
  assert.equal(url.origin, targetHost);
  assert.equal(method, 'POST');
  assert.equal(url.pathname, '/agent/api/cli/workspace/v1/agent-spaces/target-space/pages');
  const body = JSON.parse(String(init?.body));
  if (body.ui.datasets.some((d: any) => d.rows.length)) {
   return Response.json({ ok: false, error: { type: 'validation', code: 'PAGE_EVIDENCE_ROWS', message: 'Destination receipt required' } }, { status: 409 });
  }
  const { pageKey, ...payload } = body;
  assert.equal(typeof pageKey, 'string');
  assert.deepEqual(payload, {
   title: layout.title, ui: layout,
   visibility: 'space',
   shareConsent: true,
  });
  return Response.json({ ok: true, data: { pageId: 'created-page', version: 1, url: '/agent/workspace/resident?pageId=created-page' } });
 });
 try {
  process.env.AE_CLI_TOKEN = 'cli_page_copy_fixture';
  process.env.AE_CLI_TOKEN_HOST = sourceHost;
  delete process.env.TE_CLAUDE_BASE_PATH;
  delete process.env.AE_API_PREFIX;
  delete process.env.TE_AGENT_CONVERSATION_ID;
  const exportCtx = { ...ctx({ workspaceId: 'source-space', pageId: 'source-page', version: 2, output }), host: () => sourceHost };
  const exported = await exportWorkspacePageSnapshot.execute(exportCtx);
  assert.equal(exported.saved, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), report);

  process.env.AE_CLI_TOKEN_HOST = targetHost;
  const importCtx = { ...ctx({ workspaceId: 'target-space', ui: output }), host: () => targetHost };
  createWorkspacePage.validate!(importCtx);
  await assert.rejects(createWorkspacePage.execute(importCtx), (e:any)=>e.code==='PAGE_EVIDENCE_ROWS');
  assert.equal(calls.filter(c=>c.method==='POST' && c.url.endsWith('/pages')).length, 1);
  const file=path.join(dir,'layout.json');
  fs.writeFileSync(file,JSON.stringify(layout));
  for (targetSpaceType of ['shared','personal'] as const) {
   const valid={...ctx({workspaceId:'target-space',ui:file}),host:()=>targetHost};
   const before=calls.length;
   assert.equal((await createWorkspacePage.execute(valid)).pageId,'created-page');
   assert.equal(calls.length-before, 2);
  }
  process.env.AE_CLI_TOKEN_HOST = sourceHost;
  fs.unlinkSync(output);
  const currentCtx = { ...ctx({ workspaceId: 'source-space', pageId: 'source-page', output }), host: () => sourceHost };
  const beforeCurrent = calls.length;
  const current = await exportWorkspacePageSnapshot.execute(currentCtx);
  assert.equal(current.version, 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), report);
  assert.equal(calls.length - beforeCurrent, 4);
  fs.unlinkSync(output);
  responseVersion = 3;
  await assert.rejects(exportWorkspacePageSnapshot.execute(exportCtx), /mismatched/);
  assert.equal(fs.existsSync(output), false);

  responseVersion = 2;
  failureStatus = 409;
  for (const input of [exportCtx, currentCtx]) {
   const before = calls.length;
   await assert.rejects(exportWorkspacePageSnapshot.execute(input), (error: any) => error.code === 'PAGE_VERSION_CONFLICT' && error.status === 409);
   assert.equal(calls.length - before, input === currentCtx ? 4 : 2);
   assert.equal(fs.existsSync(output), false);
  }
 } finally {
  envKeys.forEach((key, index) => { if (previousEnv[index] === undefined) delete process.env[key]; else process.env[key] = previousEnv[index]; });
  clearCliToken(sourceHost);
  clearCliToken(targetHost);
  fs.rmSync(dir, { recursive: true, force: true });
 }
});
