import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workspacePageCommands } from '../src/commands/workspace/page/index.ts';
import { resolvePageLink, pageBrowserUrl } from '../src/commands/workspace/page/shared.ts';
import { recoverWorkspace } from '../src/commands/workspace/recover.ts';
import preference from '../src/commands/personal-semantic-preference/index.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

test('session.ts and check-evidence are physically removed and page patch is registered', () => {
  assert.equal(
    fs.existsSync(new URL('../src/commands/workspace/page/session.ts', import.meta.url)),
    false,
    'session.ts must be deleted',
  );
  assert.equal(
    fs.existsSync(new URL('../src/commands/workspace/page/legacy.ts', import.meta.url)),
    false,
    'legacy.ts must be renamed to commands.ts',
  );
  assert.equal(
    fs.existsSync(new URL('../src/commands/workspace/page/commands.ts', import.meta.url)),
    true,
    'commands.ts must exist',
  );
  assert.equal(
    workspacePageCommands.find((c) => c.command === 'check-evidence'),
    undefined,
    'check-evidence must be removed',
  );
  const patchCmd = workspacePageCommands.find((c) => c.command === 'patch');
  assert.ok(patchCmd, 'page patch must be registered');
  assert.equal(patchCmd.risk, 'write');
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
  assert.equal(workspacePageCommands.find((c) => c.command === 'context')?.risk, 'read');
});

test('two native windows sharing a cwd ignore another thread’s saved runtime and turn', async () => {
  const { readPageAgentIdentity } = await import('../src/core/cli-agent-context.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-native-window-'));
  const env = { ...process.env };
  try {
    const file = path.join(root, 'ctx.json');
    process.env.TA_CLI_CONTEXT_FILE = file;
    for (const name of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'WORKBUDDY_SESSION_ID', 'TA_CLI_AGENT_SESSION_ID', 'TA_CLI_AGENT_TURN_ID']) delete process.env[name];
    fs.writeFileSync(file, JSON.stringify({ agent_session_id: 'window-a', agent_client: 'codex', agent_turn_id: 'turn-a' }));
    process.env.CODEX_THREAD_ID = 'window-a';
    assert.equal(readPageAgentIdentity().agent_turn_id, 'turn-a');
    process.env.CODEX_THREAD_ID = 'window-b';
    assert.equal(readPageAgentIdentity().agent_session_id, 'window-b');
    assert.equal(readPageAgentIdentity().agent_turn_id, undefined);
    delete process.env.CODEX_THREAD_ID;
    delete process.env.CODEX_SESSION_ID;
    assert.equal(readPageAgentIdentity().agent_session_id, undefined);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('sandbox write returns the deployment path without publishing an internal API host', () => {
  const serverPath = '/agent/workspace/resident?agentSpaceId=s&pageId=page-123';
  assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true }), serverPath);
  assert.equal(
    pageBrowserUrl('https://ae.example', 's', 'page-123', serverPath, {}),
    'https://ae.example' + serverPath,
  );
  assert.equal(
    pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true, publicBase: 'https://public.example/custom' }),
    'https://public.example/custom/workspace/resident?agentSpaceId=s&pageId=page-123',
  );
  assert.equal(
    pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true, publicBase: 'https://public.example' }),
    'https://public.example' + serverPath,
  );
  assert.equal(
    pageBrowserUrl('http://sandbox-api', 's', 'page-123', undefined, { inTask: true, publicBase: 'https://public.example' }),
    'https://public.example' + serverPath,
  );
  assert.equal(
    pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true, publicBase: 'https://public.example//' }),
    'https://public.example' + serverPath,
  );
  for (const publicBase of ['/relative', 'https://user@public.example', 'https://public.example//agent/', 'file:///local', 'https://public.example/custom?bad=query']) {
    assert.equal(pageBrowserUrl('http://sandbox-api', 's', 'page-123', serverPath, { inTask: true, publicBase }), serverPath);
  }
  for (const invalid of ['//other.example/workspace/resident?pageId=another', '/agent/workspace/resident?agentSpaceId=s&pageId=another']) {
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
    page + '&reportChat=a%20b',
    page + '&reportChat=' + 'x'.repeat(192),
  ]) {
    assert.equal(pageBrowserUrl('https://ae.example', 's', 'page-a', invalid, { inTask: true }), page);
  }
});
