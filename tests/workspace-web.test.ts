import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createWorkspaceWebTask, fetchWorkspaceWeb } from '../src/commands/workspace/index.ts';
import { setExternalCliTokenFile } from '../src/core/external-cli-token.ts';
import { fetchSigned } from '../src/core/te-agent-client.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const endpoint = '/agent/api/cli/workspace/v1/web';
const token = 'cli_synthetic_web_login';
type Entry = { requestId: string; query: string };
type Task = {
  requestId: string;
  state: 'pending' | 'approved' | 'denied';
  topic: string;
  intent: 'direct' | 'optional';
  expiresAt: number;
  queries: Entry[];
};

test('the external CLI runs direct research, records one native choice for optional work, and keeps child queries scoped to the task', async (t) => {
  const tasks = new Map<string, Task>();
  const submitted: Record<string, unknown>[] = [];
  let malformed = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const reply = (data: unknown) => res.end(JSON.stringify({ ok: true, data }));
    const reject = () => {
      res.statusCode = 403;
      res.end(
        JSON.stringify({
          ok: false,
          error: { type: 'permission', code: 'WEB_SCOPE_DENIED', message: 'Public research scope denied' },
        }),
      );
    };
    if (url.pathname === '/v1/ta/cli/config')
      return res.end(JSON.stringify({ versions: {}, businesses: {} }));
    if (url.pathname === '/v1/ta/cli/token/renew') return res.end(JSON.stringify({ return_code: 0 }));
    if (req.headers['cli-token'] !== token) return reject();
    if (
      url.pathname === '/agent/api/cli/workspace/v1/target' &&
      url.searchParams.get('agentSpaceId') === 'resolved'
    )
      return reply({ agentSpaceId: 'resolved', spaceType: 'shared', role: 'MEMBER' });
    if (url.pathname !== endpoint || req.method !== 'POST') return reject();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString());
    submitted.push(input);
    if (input.workspaceId !== 'resolved') return reject();
    const newEntries = (terms: string[]) => terms.map((query) => ({ requestId: randomUUID(), query }));
    const sendTask = (task: Task) =>
      reply({
        requestId: task.requestId,
        state: task.state,
        topic: task.topic,
        intent: task.intent,
        expiresAt: task.expiresAt,
        ...(task.state === 'approved' && { queries: task.queries }),
      });
    if (input.action === 'task' && Array.isArray(input.queries)) {
      const task: Task = {
        requestId: randomUUID(),
        state: input.intent === 'direct' ? 'approved' : 'pending',
        topic: input.topic,
        intent: input.intent,
        expiresAt: Date.now() + 600000,
        queries: newEntries(input.queries),
      };
      tasks.set(task.requestId, task);
      return malformed ? reply({ ...task, state: 'pending' }) : sendTask(task);
    }
    const task = tasks.get(input.requestId);
    if (task && input.action === 'status') return sendTask(task);
    if (task && input.action === 'decide' && task.state === 'pending') {
      task.state = input.choice === 'allow' ? 'approved' : 'denied';
      return sendTask(task);
    }
    if (task?.state === 'approved' && input.action === 'extend') {
      task.queries.push(...newEntries(input.queries));
      return sendTask(task);
    }
    const owner = [...tasks.values()].find((item) =>
      item.queries.some((q) => q.requestId === input.requestId),
    );
    if (owner?.state === 'approved' && input.action === 'search')
      return reply({ requestId: input.requestId, hits: [{ hitId: 2, kind: 'lead' }] });
    if (owner?.state === 'approved' && input.action === 'fetch' && input.hitId === 2)
      return reply({ requestId: input.requestId, kind: 'verified-body', body: 'published test page' });
    return reject();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const host = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const home = await mkdtemp(path.join(tmpdir(), 'workspace-web-cli-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const entry = process.env.AE_CLI_WEB_TEST_ENTRY
    ? [process.env.AE_CLI_WEB_TEST_ENTRY]
    : ['--import', 'tsx', 'src/index.ts'];
  const invoke = (...args: string[]) =>
    run(process.execPath, [...entry, '--host', host, 'workspace', 'web', ...args], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        AE_CLI_TOKEN: token,
        AE_CLI_TOKEN_HOST: host,
        CODEX_THREAD_ID: 'qa-external-public-research',
        TE_CLAUDE_BASE_PATH: '/agent',
      },
      timeout: 60000,
    });
  const data = async (command: string, ...args: string[]) =>
    JSON.parse((await invoke(command, '--workspace-id', 'resolved', ...args)).stdout).data;
  const create = (intent: string, topic: string, terms: string[]) =>
    data('task', '--intent', intent, '--topic', topic, '--queries', JSON.stringify(terms));
  const under = (command: string, id: string, ...args: string[]) =>
    data(command, '--request-id', id, ...args);
  const publicTopic = 'public_fixture_topic',
    firstQuery = 'public_fixture_phrase',
    nextQuery = 'related_fixture_phrase';
  const help = (await invoke('--help')).stdout;
  for (const name of ['task', 'decide', 'status', 'extend', 'search', 'fetch'])
    assert.match(help, new RegExp('\\b' + name + '\\b'));
  assert.doesNotMatch(help, /^\s+request(?:\s|$)/m);

  const direct: Task = await create('direct', publicTopic, [firstQuery]);
  assert.deepEqual(submitted, [
    { action: 'task', workspaceId: 'resolved', intent: 'direct', topic: publicTopic, queries: [firstQuery] },
  ]);
  assert.equal(direct.state, 'approved');
  assert.equal(direct.topic, publicTopic);
  assert.equal(direct.intent, 'direct');
  assert.deepEqual(
    Object.keys(direct).sort(),
    ['requestId', 'expiresAt', 'queries', 'state', 'topic', 'intent'].sort(),
  );
  const child = direct.queries[0]!;
  assert.notEqual(child.requestId, direct.requestId);
  assert.equal(child.query, firstQuery);
  assert.equal((await under('search', child.requestId)).hits[0].kind, 'lead');
  assert.equal((await under('fetch', child.requestId, '--hit-id', '2')).kind, 'verified-body');
  assert.deepEqual(submitted.slice(1, 3), [
    { action: 'search', workspaceId: 'resolved', requestId: child.requestId },
    { action: 'fetch', workspaceId: 'resolved', requestId: child.requestId, hitId: 2 },
  ]);
  const extended: Task = await under('extend', direct.requestId, '--queries', JSON.stringify([nextQuery]));
  assert.equal(extended.expiresAt, direct.expiresAt);
  assert.equal(extended.queries.at(-1)?.query, nextQuery);
  assert.deepEqual(submitted.at(-1), {
    action: 'extend',
    workspaceId: 'resolved',
    requestId: direct.requestId,
    queries: [nextQuery],
  });
  assert.equal((await under('search', extended.queries.at(-1)!.requestId)).hits.length, 1);
  const pending = await create('optional', publicTopic, [firstQuery]);
  assert.equal(pending.state, 'pending');
  assert.equal('queries' in pending, false);
  assert.equal((await under('status', pending.requestId)).state, 'pending');
  const approved: Task = await under('decide', pending.requestId, '--choice', 'allow');
  assert.equal(approved.state, 'approved');
  assert.deepEqual(submitted.at(-1), {
    action: 'decide',
    workspaceId: 'resolved',
    requestId: pending.requestId,
    choice: 'allow',
  });
  assert.equal((await under('search', approved.queries[0]!.requestId)).hits.length, 1);
  const declined = await create('optional', publicTopic, [firstQuery]);
  assert.equal((await under('decide', declined.requestId, '--choice', 'deny')).state, 'denied');
  await assert.rejects(
    under('extend', declined.requestId, '--queries', JSON.stringify([nextQuery])),
    (err: { stderr?: string }) => /WEB_SCOPE_DENIED/.test(err.stderr ?? ''),
  );
  await assert.rejects(under('search', direct.requestId), (err: { stderr?: string }) =>
    /WEB_SCOPE_DENIED/.test(err.stderr ?? ''),
  );
  const count = submitted.length;
  await assert.rejects(create('auto', publicTopic, [firstQuery]));
  await assert.rejects(create('direct', publicTopic, [firstQuery, firstQuery]));
  await assert.rejects(create('direct', publicTopic, ['hidden\u202e']));
  await assert.rejects(under('decide', pending.requestId, '--choice', 'maybe'));
  await assert.rejects(under('fetch', child.requestId, '--hit-id', '1.5'));
  await assert.rejects(
    invoke('status', '--wait', '--workspace-id', 'resolved', '--request-id', pending.requestId),
  );
  await assert.rejects(invoke('request', '--workspace-id', 'resolved', '--query', firstQuery));
  const preview = await data(
    'task',
    '--intent',
    'direct',
    '--topic',
    publicTopic,
    '--queries',
    JSON.stringify([firstQuery]),
    '--dry-run',
  );
  assert.equal(preview.body.input, '[redacted]');
  assert.equal(submitted.length, count);
  malformed = true;
  await assert.rejects(create('direct', publicTopic, [firstQuery]), (err: { stderr?: string }) =>
    /expected public research task/.test(err.stderr ?? ''),
  );
  const logDir = path.join(home, '.ae-cli', 'log');
  const logs = (
    await Promise.all((await readdir(logDir)).map((name) => readFile(path.join(logDir, name), 'utf8')))
  ).join('\n');
  assert.match(logs, /workspace web task/);
  for (const value of [
    publicTopic,
    firstQuery,
    nextQuery,
    direct.requestId,
    child.requestId,
    'published test page',
  ])
    assert.ok(!logs.includes(value), 'Public task contents or IDs were written to the command log');
});

test('signed platform tasks cannot invoke external research and body reads keep their upstream time budget', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'workspace-web-credentials-'));
  const file = path.join(home, 'token.json');
  const server = createServer((req, res) => {
    if (req.url?.includes('/token/renew')) return res.end(JSON.stringify({ return_code: 0 }));
    return res.end(
      JSON.stringify({
        ok: true,
        data: req.url?.includes('/target?') ? { agentSpaceId: 'space' } : { kind: 'verified-body' },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const requestId = randomUUID();
  const ctx = {
    host: () => host,
    str: (k: string) => (k === 'workspaceId' ? 'space' : k === 'requestId' ? requestId : ''),
    num: () => 2,
  } as RuntimeContext;
  try {
    await writeFile(file, JSON.stringify({ url: host, token }));
    setExternalCliTokenFile(file);
    const timers = mock.method(globalThis, 'setTimeout');
    try {
      await fetchWorkspaceWeb.execute(ctx);
      assert.ok(timers.mock.calls.some((c) => c.arguments[1] === 90_000));
    } finally {
      timers.mock.restore();
    }
    await writeFile(
      file,
      JSON.stringify({
        url: host,
        token,
        taskContext: {
          version: 1,
          grant: 'signed.task',
          executionId: 'run',
          sandboxId: 'runtime',
          companyId: 'company',
        },
      }),
    );
    await assert.rejects(createWorkspaceWebTask.execute(ctx), /platform/i);
    await assert.rejects(
      fetchSigned({
        method: 'POST',
        path: '/api/cli/workspace/v1/web',
        hostOverride: host,
        body: JSON.stringify({ action: 'task', intent: 'direct' }),
      }),
      (error) => (error as { code?: string }).code === 'WEB_TASK_NOT_SUPPORTED',
    );
  } finally {
    setExternalCliTokenFile(undefined);
    server.close();
    await rm(home, { recursive: true, force: true });
  }
});
