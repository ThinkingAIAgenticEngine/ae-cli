import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fetchSigned } from '../src/core/te-agent-client.ts';
import { setExternalCliTokenFile } from '../src/core/external-cli-token.ts';

test('authenticated page evidence and mutations carry the current run only to their intended routes', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'page-run-transport-'));
  const requests: Array<{
    url: string;
    grant: unknown;
    execution: unknown;
    company: unknown;
    sandbox: unknown;
  }> = [];
  const server = createServer((req, res) => {
    requests.push({
      url: req.url!,
      grant: req.headers['x-task-cli-grant'],
      execution: req.headers['x-task-cli-execution'],
      company: req.headers['x-task-cli-company'],
      sandbox: req.headers['x-task-cli-sandbox'],
    });
    req.resume();
    res.end('{}');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const host = `http://127.0.0.1:${address.port}`;
  const file = path.join(dir, 'token.json');
  try {
    await writeFile(file, JSON.stringify({ url: host, token: 'cli_test', taskContext: { version: 1, grant: 'signed.task', executionId: 'execution-a', sandboxId: 'sandbox-a', companyId: 'company-a' } }));
    setExternalCliTokenFile(file);
    for (const [method, resource] of [
      ['GET', '/mcp-servers/system-exa-web/tools'],
      ['GET', '/mcp-servers/example/auth/status'],
      ['POST', '/mcp-servers/example/auth/start'],
      ['GET', '/mcp-credentials/mcp-token'],
    ] as const) {
      await (await fetchSigned({ method, path: '/api/sandbox/agent' + resource, hostOverride: host })).text();
      assert.equal(requests.at(-1)?.grant, 'signed.task', resource);
    }
    const base = '/api/cli/workspace/v1/agent-spaces/space-a/pages';
    for (const [method, suffix, expected] of [
      ['POST', '/read-evidence', 'signed.task'], ['POST', '', 'signed.task'],
      ['PATCH', '/page-a', 'signed.task'], ['POST', '/page-a/patch', 'signed.task'], ['GET', '/page-a/patch', undefined],
      ['POST', '/page-a/patch-card', 'signed.task'],
      ['POST', '/page-a/confirm', 'signed.task'], ['GET', '/page-a/confirm', undefined],
      ['POST', '/page-a/clone', 'signed.task'], ['GET', '/page-a/clone', undefined],
      ['POST', '/page-a/publish-reference', 'signed.task'], ['GET', '/page-a/publish-reference', undefined],
      ['POST', '/page-a/datasources/bind', 'signed.task'],
      ['POST', '/page-a/datasources/unbind', 'signed.task'], ['GET', '/page-a/datasources/unbind', undefined],
      ['POST', '/page-a/datasources/run', 'signed.task'], ['GET', '/page-a/datasources/run', undefined],
      ['POST', '/page-a/datasources/schedule', 'signed.task'], ['PUT', '/page-a/datasources/schedule', undefined], ['POST', '/page-a/datasources/schedule/more', undefined],
      ['PUT', '/page-a/schedule', 'signed.task'], ['GET', '/page-a/schedule', undefined], ['POST', '/page-a/schedule', undefined],
      ['GET', '/page-a/datasources/bind', undefined], ['POST', '/page-a/datasources/bind/more', undefined],
      ['GET', '/read-evidence', undefined],
      ['GET', '/page-a', undefined], ['GET', '', undefined], ['POST', '/run', undefined],
      ['GET', '/runs/current', undefined], ['POST', '/runs/run-a', undefined],
    ] as const) {
      const response = await fetchSigned({ method, path: base + suffix, hostOverride: host });
      await response.text();
      const recorded = requests.at(-1);
      assert.equal(recorded?.grant, expected, `${method} ${suffix}`);
      if (expected) {
        assert.equal(recorded?.execution, 'execution-a', `${method} ${suffix}`);
        assert.equal(recorded?.company, 'company-a', `${method} ${suffix}`);
        assert.equal(recorded?.sandbox, 'sandbox-a', `${method} ${suffix}`);
      } else {
        assert.equal(recorded?.execution, undefined, `${method} ${suffix}`);
        assert.equal(recorded?.company, undefined, `${method} ${suffix}`);
        assert.equal(recorded?.sandbox, undefined, `${method} ${suffix}`);
      }
    }
    const workspaceWrites = [
      ['PUT', '/meta'], ['POST', '/records'], ['PATCH', '/records/row_4'],
      ['POST', '/records/row_4/act'], ['PUT', '/secrets'], ['DELETE', '/secrets?key=example'],
    ] as const;
    for (const [method, resource, expected] of [
      ...workspaceWrites.map(([method, path]) => [method, path, 'signed.task'] as const),
      ['GET', '/meta', undefined], ['GET', '/records', undefined], ['GET', '/secrets', undefined],
      ['POST', '/records/row_4/act/more', undefined], ['PATCH', '/records/..', undefined],
      ['PUT', '/secrets/extra', undefined], ['POST', '/metadata', undefined],
      ['PUT', '/portal/schedule', 'signed.task'],
      ['GET', '/portal/schedule', undefined],
      ['POST', '/portal/links', undefined],
      ['POST', '/scripts/publish', 'signed.task'],
      ['GET', '/scripts/publish', undefined],
    ] as const) {
      await (await fetchSigned({ method, path: '/api/cli/workspace/v1/agent-spaces/space-a' + resource, hostOverride: host })).text();
      const recorded = requests.at(-1);
      assert.equal(recorded?.grant, expected, `${method} ${resource}`);
      if (expected) {
        assert.equal(recorded?.execution, 'execution-a', `${method} ${resource}`);
        assert.equal(recorded?.company, 'company-a', `${method} ${resource}`);
        assert.equal(recorded?.sandbox, 'sandbox-a', `${method} ${resource}`);
      }
    }
    for (const space of ['.', '..', '%2e%2e', 'a\\b', '%2F']) {
      const response = await fetchSigned({ method: 'POST', path: `/api/cli/workspace/v1/agent-spaces/${space}/pages/read-evidence`, hostOverride: host });
      await response.text();
      assert.equal(requests.at(-1)?.grant, undefined);
    }
    await writeFile(file, JSON.stringify({ url: host, token: 'cli_test' }));
    const previousConversation = process.env.TE_AGENT_CONVERSATION_ID;
    try {
      process.env.TE_AGENT_CONVERSATION_ID = 'test-ordinary-chat';
      const before = requests.length;
      for (const [method, suffix] of [
        ['POST', '/read-evidence'], ['POST', ''], ['PATCH', '/page-a'],
        ['POST', '/page-a/patch'], ['POST', '/page-a/patch-card'],
        ['POST', '/page-a/confirm'], ['POST', '/page-a/clone'], ['POST', '/page-a/publish-reference'],
        ['POST', '/page-a/datasources/bind'], ['POST', '/page-a/datasources/unbind'], ['POST', '/page-a/datasources/run'],
        ['PUT', '/page-a/schedule'], ['POST', '/page-a/datasources/schedule'],
      ] as const) {
        await assert.rejects(() => fetchSigned({ method, path: base + suffix, hostOverride: host }), /signed.*run/i);
      }
      await assert.rejects(() => fetchSigned({ method: 'PUT', path: '/api/cli/workspace/v1/agent-spaces/space-a/portal/schedule', hostOverride: host }), /signed.*run/i);
      await assert.rejects(() => fetchSigned({ method: 'POST', path: '/api/cli/workspace/v1/agent-spaces/space-a/scripts/publish', hostOverride: host }), /signed.*run/i);
      for (const [method, resource] of workspaceWrites) {
        await assert.rejects(() => fetchSigned({ method, path: '/api/cli/workspace/v1/agent-spaces/space-a' + resource, hostOverride: host }), /signed.*run/i);
      }
      assert.equal(requests.length, before);
      delete process.env.TE_AGENT_CONVERSATION_ID;
      for (const [method, resource] of workspaceWrites) {
        await (await fetchSigned({ method, path: '/api/cli/workspace/v1/agent-spaces/space-a' + resource, hostOverride: host })).text();
        assert.equal(requests.at(-1)?.grant, undefined);
      }
      await (await fetchSigned({ method: 'POST', path: base + '/read-evidence', hostOverride: host })).text();
      assert.equal(requests.at(-1)?.grant, undefined);
    } finally {
      if (previousConversation === undefined) delete process.env.TE_AGENT_CONVERSATION_ID;
      else process.env.TE_AGENT_CONVERSATION_ID = previousConversation;
    }
    const countBeforeMismatch = requests.length;
    await assert.rejects(() => fetchSigned({ method: 'POST', path: base + '/read-evidence', hostOverride: 'http://other.invalid' }), /host/);
    assert.equal(requests.length, countBeforeMismatch);
  } finally {
    setExternalCliTokenFile(undefined);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test('Agent create, update, and patch write directly with signed headers', async () => {
  const { createWorkspacePage, updateWorkspacePage, patchWorkspacePage } = await import('../src/commands/workspace/index.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'preflight-'));
  const file = path.join(dir, 'token.json');
  const ui = path.join(dir, 'page.json');
  const patchFile = path.join(dir, 'patch.json');
  const report = { schemaVersion: 3, kind: 'interactive', sources: [{ kind: 'suggestion', description: 'Example' }], actions: [], datasets: [], title: 'Original', ui: [{ id: 'claim', _type: 'Text', text: 'Example' }] };
  const patchDoc = { nodes: { replace: [{ blockId: 'claim', node: { id: 'claim', _type: 'Text', text: 'Updated' } }] } };
  const calls: Array<{ method: string; path: string; body: unknown; grant: unknown }> = [];
  let mode = 'failure';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.url!.includes('/v1/ta/cli/token/renew')) {
      res.end(JSON.stringify({ return_code: 0 }));
      return;
    }
    if (req.url!.includes('/target?')) {
      res.end(JSON.stringify({ ok: true, data: { agentSpaceId: 'space-a' } }));
      return;
    }
    calls.push({
      method: req.method!,
      path: req.url!,
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
      grant: req.headers['x-task-cli-grant'],
    });
    if (mode === 'failure') {
      res.statusCode = 409;
      res.end(
        JSON.stringify({
          ok: false,
          error: { type: 'validation', code: 'PAGE_EVIDENCE_TEXT', message: 'claim needs evidence' },
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({
        ok: true,
        data: { pageId: 'a', version: 8, url: '/workspace/resident?agentSpaceId=space-a&pageId=a' },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  try {
    await writeFile(
      file,
      JSON.stringify({
        url: host,
        token: 'cli_test',
        taskContext: {
          version: 1,
          grant: 'signed.task',
          executionId: 'execution-a',
          sandboxId: 'sandbox-a',
          companyId: 'company-a',
        },
      }),
    );
    await writeFile(ui, JSON.stringify(report));
    await writeFile(patchFile, JSON.stringify(patchDoc));
    setExternalCliTokenFile(file);
    const values: Record<string, string | number> = { workspaceId: 'space-a', ui, patch: patchFile, pageId: 'a', version: 7 };
    const ctx = {
      str: (key: string) => typeof values[key] === 'string' ? values[key] as string : '',
      bool: () => false,
      num: (key: string) => typeof values[key] === 'number' ? values[key] as number : 7,
      host: () => host,
      has: (key: string) => key in values,
    } as unknown as Parameters<typeof createWorkspacePage.execute>[0];

    await assert.rejects(() => createWorkspacePage.execute(ctx), /claim needs evidence/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.ok(calls[0].path.endsWith('/pages'));

    mode = 'ok';
    await createWorkspacePage.execute(ctx);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].method, 'POST');
    assert.ok(calls[1].path.endsWith('/pages'));

    await updateWorkspacePage.execute(ctx);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].method, 'PATCH');
    assert.ok(calls[2].path.endsWith('/pages/a'));
    assert.deepEqual(calls[2].body, { version: 7, ui: report });

    await patchWorkspacePage.execute(ctx);
    assert.equal(calls.length, 4);
    assert.equal(calls[3].method, 'POST');
    assert.ok(calls[3].path.endsWith('/pages/a/patch'));
    assert.deepEqual(calls[3].body, { version: 7, ...patchDoc });
    assert.ok(calls.every((c) => c.grant === 'signed.task'));
  } finally {
    setExternalCliTokenFile(undefined);
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a portal cannot lose the signed run by switching from pages to workspace Thread writes', async () => {
  const { requestThings } = await import('../src/commands/things/client.ts');
  const { callCapabilityApi } = await import('../src/core/capability-api.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'things-task-'));
  const host = 'https://ae.test';
  const file = path.join(dir, 'token.json');
  const previous = process.env.TE_AGENT_CONVERSATION_ID;
  const fetch = globalThis.fetch;
  const requests: RequestInit[] = [];
  const context = { host: () => host } as import('../src/framework/types.ts').RuntimeContext;
  const route = 'agent-spaces/space-a/things';
  const token = { url: host, token: 'cli_test' };
  try {
    process.env.TE_AGENT_CONVERSATION_ID = 'conversation-a';
    globalThis.fetch = async (_input, init) => {
      requests.push(init!);
      return Response.json({ ok: true, data: {} });
    };
    setExternalCliTokenFile(file);
    await writeFile(
      file,
      JSON.stringify({
        ...token,
        taskContext: {
          version: 1,
          grant: 'signed.task',
          executionId: 'run',
          companyId: 'company',
          sandboxId: 'box',
        },
      }),
    );
    for (const method of ['POST', 'PATCH', 'DELETE'] as const) {
      await requestThings(context, method, route, { title: 'demo' });
      const sent = requests.at(-1)!;
      assert.equal(sent.redirect, 'error');
      const headers = new Headers(sent.headers);
      assert.deepEqual(
        ['grant', 'execution', 'company', 'sandbox'].map((k) => headers.get('x-task-cli-' + k)),
        ['signed.task', 'run', 'company', 'box'],
      );
      assert.equal(sent.body, '{"title":"demo"}');
    }
    await requestThings(context, 'GET', route);
    await callCapabilityApi(host, 'analysis', 'capabilities/analysis.table.list/execute', 'POST');
    for (const req of requests.slice(-2))
      assert.equal(new Headers(req.headers).has('x-task-cli-grant'), false);
    const before = requests.length;
    for (const apiBaseUrl of ['https://other.test/agent', host + '/other-service']) {
      await assert.rejects(
        callCapabilityApi(host, 'things', route, 'POST', {}, { apiBaseUrl }),
        { name: 'CliValidationError', message: 'Unexpected Thread write endpoint for the current run.' },
      );
    }
    await writeFile(file, JSON.stringify(token));
    await assert.rejects(requestThings(context, 'POST', route, {}), {
      name: 'CliValidationError',
      code: 'THING_RUN_CONTEXT_REQUIRED',
      message: 'This chat needs a signed run context for Thread writes.',
    });
    assert.equal(requests.length, before);
    delete process.env.TE_AGENT_CONVERSATION_ID;
    await requestThings(context, 'POST', route, {});
    assert.equal(requests.length, before + 1);
    assert.equal(new Headers(requests.at(-1)!.headers).has('x-task-cli-grant'), false);
  } finally {
    setExternalCliTokenFile(undefined);
    globalThis.fetch = fetch;
    if (previous === undefined) delete process.env.TE_AGENT_CONVERSATION_ID;
    else process.env.TE_AGENT_CONVERSATION_ID = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
