import {createdPageTurn} from '../src/commands/workspace/page/session.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workspacePageCommands } from '../src/commands/workspace/page/index.ts';
import { pageStore, scopedPageKey, resolvePageLink, pageBrowserUrl } from '../src/commands/workspace/page/session.ts';
import { recoverWorkspace } from '../src/commands/workspace/recover.ts';
import preference from '../src/commands/personal-semantic-preference/index.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

test('verified actor, origin, workspace and session isolate receipts and immutable write targets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-session-'));
  try {
    const scope = {
      host: 'https://ae.example/agent',
      userId: 'u',
      companyId: 'c',
      spaceId: 's',
      session: 'conversation-1',
    };
    const use = (overrides = {}) => pageStore(root, scopedPageKey({ ...scope, ...overrides }));
    const store = use();
    const first = store.pin({ pageId: 'page-a', version: 1, blockId: 'queue' });
    const next = store.pin({ pageId: 'page-b', version: 2 });
    assert.notEqual(first, next);
    store.assertTarget(first, { pageId: 'page-a', version: 1, blockId: 'queue' });
    for (const target of [
      { pageId: 'page-b', version: 1 },
      { pageId: 'page-a', version: 2 },
      { pageId: 'page-a', version: 1, blockId: 'other' },
    ]) {
      assert.throws(() => store.assertTarget(first, target), /target/);
    }
    for (const change of [
      { userId: 'u2' },
      { companyId: 'b' },
      { host: 'https://other' },
      { spaceId: 'other' },
      { session: 'conv2' },
    ]) {
      assert.throws(() => use(change).assertTarget(first, { pageId: 'page-a', version: 1 }), /target/);
    }
    assert.throws(() => store.assertTarget('../escape', { pageId: 'page-a', version: 1 }), /target/);
    assert.throws(() => use({ session: '' }));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test('browser selection pins every chosen card under one key across confirmed page revisions', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-selected-cards-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = pageStore(root, scopedPageKey({
    host: 'https://ae.example', userId: 'u', companyId: 'c', spaceId: 's', session: 'one',
  }));
  const page = { pageId: 'weekly', version: 4 };
  const block = { ...page, blockId: 'summary' };
  const metric = { ...page, blockId: 'counts', metricId: 'visits' };
  const selection = [{ ...block, elementPath: '0.1' }, { ...metric, elementPath: '1' }, page];
  for (const invalid of [[], [block, { ...metric, version: 5 }], [block, { ...metric, pageId: 'other' }]]) {
    assert.throws(() => store.pin(invalid, 'turn'), /target/);
  }
  const key = store.pin(selection, 'turn');
  assert.equal(store.pin(selection, 'turn'), key);
  store.assertTarget(key, block);
  store.assertTarget(key, metric);
  for (const other of [page, { ...page, blockId: 'other' }, { ...page, blockId: 'counts' },
    { ...metric, metricId: 'users' }, { ...metric, pageId: 'another' }, { ...metric, version: 5 }]) {
    assert.throws(() => store.assertTarget(key, other), /target/);
  }
  assert.throws(() => store.pin([block, { ...metric, metricId: 'users' }], 'turn'), /target/);
  assert.throws(() => store.pin([block], 'turn'), /target/);
  store.advance(key, metric, { ...page, version: 5 });
  store.assertTarget(key, { ...block, version: 5 });
  store.assertTarget(key, { ...metric, version: 5 });
  assert.throws(() => store.assertTarget(key, { ...page, version: 5 }), /target/);
  assert.throws(() => store.assertTarget(key, { ...metric, metricId: 'users', version: 5 }), /target/);

  store.pin(page, 'page-turn');
  assert.throws(() => store.pin(selection, 'page-turn'), /target/);
});

test('browser links stay on the verified host and keep exactly one deployment prefix', () => {
  assert.equal(
    resolvePageLink('https://ae.example/agent', '/workspace/resident?pageId=1'),
    'https://ae.example/agent/workspace/resident?pageId=1',
  );
  assert.equal(
    resolvePageLink('https://ae.example/agent', '/agent/workspace/resident?pageId=1'),
    'https://ae.example/agent/workspace/resident?pageId=1',
  );
  for (const link of ['//untrusted.example', 'https://untrusted.example/', 'javascript:alert(1)'])
    assert.throws(() => resolvePageLink('https://ae.example/agent', link));
});
test('Agent recovery is refused before transport and read-only page probes stay read risk', async () => {
  const before = process.env.TA_CLI_AGENT_SESSION_ID;
  try {
    process.env.TA_CLI_AGENT_SESSION_ID = 'active';
    await assert.rejects(async () => recoverWorkspace.execute({} as RuntimeContext), /interactive/);
  } finally {
    if (before === undefined) delete process.env.TA_CLI_AGENT_SESSION_ID;
    else process.env.TA_CLI_AGENT_SESSION_ID = before;
  }
  const get = preference.find((c) => c.command === 'get')!;
  assert.equal(get.risk, 'read');
  assert.equal(get.flags.some((f) => f.name === 'mark-used'), true);
  for (const name of ['context', 'check-evidence'])
    assert.equal(workspacePageCommands.find((c) => c.command === name)?.risk, 'read');
});

test('a supplied turn identity fixes the first page and admits only revisions produced by its writes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-turn-'));
  try {
    const store = pageStore(
      root,
      scopedPageKey({ host: 'https://test', companyId: 'c', userId: 'u', spaceId: 's', session: 'one' }),
    );
    const a = { pageId: 'a', version: 1 };
    const key = store.pin(a, 'turn1');
    const created = createdPageTurn('turn1','b');
    const second=store.pin({pageId:'b',version:1},created);
    store.advance(second,{pageId:'b',version:1},{pageId:'b',version:2});
    store.assertTarget(second,{pageId:'b',version:2});
    store.assertTarget(key,a);
    assert.throws(()=>store.assertTarget(key,{pageId:'b',version:2}), /target/);
    assert.equal(store.pin(a, 'turn1'), key);
    assert.throws(() => store.pin({ pageId: 'b', version: 1 }, 'turn1'), /target/);
    assert.throws(() => store.pin({ ...a, version: 2 }, 'turn1'), /target/);
    assert.notEqual(store.pin({ pageId: 'b', version: 1 }, 'turn2'), key);
    store.advance(key, a, { pageId: 'a', version: 2 });
    assert.equal(store.pin({ ...a, version: 2 }, 'turn1'), key);
    store.assertTarget(key, { ...a, version: 2 });
    assert.throws(() => store.assertTarget(key, { ...a, version: 3 }), /target/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('two native windows sharing a cwd ignore another thread’s saved runtime and turn', async () => {
  const { readPageAgentIdentity } = await import('../src/core/cli-agent-context.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-native-window-'));
  const env = { ...process.env };
  try {
    const file = path.join(root, 'ctx.json');
    process.env.TA_CLI_CONTEXT_FILE = file;
    for (const name of ['CLAUDE_CODE_SESSION_ID','CLAUDE_SESSION_ID','WORKBUDDY_SESSION_ID','TA_CLI_AGENT_SESSION_ID','TA_CLI_AGENT_TURN_ID']) delete process.env[name];
    fs.writeFileSync(file,JSON.stringify({agent_session_id:'window-a',agent_client:'codex',agent_turn_id:'turn-a'}));
    process.env.CODEX_THREAD_ID='window-a';
    assert.equal(readPageAgentIdentity().agent_turn_id,'turn-a');
    process.env.CODEX_THREAD_ID='window-b';
    assert.equal(readPageAgentIdentity().agent_session_id,'window-b');
    assert.equal(readPageAgentIdentity().agent_turn_id,undefined);
    delete process.env.CODEX_THREAD_ID; delete process.env.CODEX_SESSION_ID;
    assert.equal(readPageAgentIdentity().agent_session_id,undefined);
  } finally {
    for(const k of Object.keys(process.env)) if(!(k in env)) delete process.env[k];
    Object.assign(process.env,env);fs.rmSync(root,{recursive:true,force:true});
  }
});

test('sandbox write returns the deployment path without publishing an internal API host', () => {
  const serverPath = '/agent/workspace/resident?agentSpaceId=s&pageId=page-123';
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true }), serverPath);
  assert.equal(pageBrowserUrl('https://ae.example', 's', 'page-123', serverPath, {}),
    'https://ae.example' + serverPath);
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath,
    { inTask: true, publicBase: 'https://public.example/custom' }), 'https://public.example/custom/workspace/resident?agentSpaceId=s&pageId=page-123');
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath,
    { inTask: true, publicBase: 'https://public.example' }), 'https://public.example' + serverPath);
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', undefined,
    { inTask: true, publicBase: 'https://public.example' }), 'https://public.example' + serverPath);
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath,
    {inTask:true, publicBase:'https://public.example//'}), 'https://public.example' + serverPath);
  for (const publicBase of ['/relative', 'https://user@public.example', 'https://public.example//agent/', 'file:///local', 'https://public.example/custom?bad=query']) {
    assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, {inTask:true, publicBase}), serverPath);
  }
  for (const invalid of ['//other.example/workspace/resident?pageId=another',
    '/agent/workspace/resident?agentSpaceId=s&pageId=another']) {
    assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', invalid, { inTask: true }), serverPath);
  }
});

test('one portal link keeps its own verified page and chat, with no stray query arguments', () => {
  const page = '/agent/workspace/resident?agentSpaceId=s&pageId=page-a';
  const thread = page + '&reportChat=chat-b';
  assert.equal(
    pageBrowserUrl('https://ae.example', 's', 'page-a', thread + '&other=1', { inTask: true }),
    thread,
  );
  assert.equal(
    pageBrowserUrl('https://ae.example', 's', 'page-a', thread, {
      inTask: true,
      publicBase: 'https://outside.example/custom',
    }),
    'https://outside.example/custom/workspace/resident?agentSpaceId=s&pageId=page-a&reportChat=chat-b',
  );
  for (const invalid of [
    page + '&reportChat=../wrong',
    thread + '&reportChat=second',
    thread.replace('page-a', 'page-c'),
  ]) {
    assert.equal(pageBrowserUrl('https://ae.example', 's', 'page-a', invalid, { inTask: true }), page);
  }
});
