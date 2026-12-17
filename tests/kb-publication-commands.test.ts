import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kbList } from '../src/commands/te-kb/kb-list.js';
import { rmSource } from '../src/commands/te-kb/rm-source.js';
import {
  publicationCommands,
  readContextCreate,
  candidateDiscard,
} from '../src/commands/te-kb/publication.js';
import type { RuntimeContext } from '../src/framework/types.js';
const context = (values: Record<string, unknown> = {}): RuntimeContext =>
  ({
    host: () => 'https://example.test',
    str: (name) => (typeof values[name] === 'string' ? (values[name] as string) : ''),
    bool: (name) => values[name] === true,
    json: (name) => values[name],
  }) as RuntimeContext;
test('old list defaults remain compiled while published and contextual reads omit only implicit filters', async () => {
  assert.deepEqual((await kbList.dryRun!(context())).body, { buildStatus: 'compiled' });
  assert.deepEqual((await kbList.dryRun!(context({ view: 'published' }))).body, {
    view: 'published',
  });
  assert.deepEqual((await kbList.dryRun!(context({ 'read-context': 'one' }))).body, {});
  assert.deepEqual(
    (await kbList.dryRun!(context({ view: 'published', 'build-status': 'failed' }))).body,
    { view: 'published', buildStatus: 'failed' },
  );
});
test('new command surface preserves the existing approval workflow and requires deletion fencing', async () => {
  assert.deepEqual(
    publicationCommands.map((command) => `${command.resource} ${command.command}`),
    [
      'publication get',
      'candidate get',
      'candidate read',
      'candidate changes',
      'candidate discard',
      'read-context create',
      'read-context release',
    ],
  );
  assert.equal(candidateDiscard.risk, 'high-risk-write');
  assert.throws(
    () => rmSource.validate!(context({ name: 'Example', id: 'source', 'cancel-candidate': true })),
    /together/,
  );
  assert.deepEqual(
    (
      await rmSource.dryRun!(
        context({
          name: 'Example',
          id: 'source',
          'cancel-candidate': true,
          'expected-candidate-id': 'candidate',
        }),
      )
    ).body,
    { name: 'Example', id: 'source', cancelCandidate: true, expectedCandidateId: 'candidate' },
  );
  assert.throws(
    () =>
      readContextCreate.validate!(
        context({ sources: [{ scope: 'company', name: 'Example', versionId: 'other' }] }),
      ),
    /sources/,
  );
});

test('published list pins and releases an actual context and rejects old Host capability gaps', async () => {
  const { setCliTokenManual, clearCliToken } = await import('../src/core/cli-token.js');
  const originalFetch = globalThis.fetch;
  const host = 'https://kb-publication-contract.invalid';
  const ctx = { ...context({ view: 'published' }), host: () => host };
  const seen: { url: string; context: string | null; method: string | undefined }[] = [];
  setCliTokenManual('test-publication-token', host);
  try {
    globalThis.fetch = async (url, init) => {
      seen.push({
        url: String(url),
        context: new Headers(init?.headers).get('X-KB-Read-Context'),
        method: init?.method,
      });
      if (String(url).endsWith('/read-contexts'))
        return Response.json({ readContextId: 'pinned-one' });
      if (String(url).endsWith('/list')) return Response.json({ items: [{ id: 'formal' }] });
      return Response.json({ released: true });
    };
    assert.deepEqual(JSON.parse(JSON.stringify(await kbList.execute(ctx))), {
      items: [{ id: 'formal' }],
    });
    const kbRequests = seen.filter((request) => request.url.includes('/knowledge-bases/'));
    assert.equal(kbRequests.length, 3);
    assert.equal(kbRequests[1].context, 'pinned-one');
    assert.equal(kbRequests[2].method, 'DELETE');
    seen.length = 0;
    globalThis.fetch = async (url) => {
      seen.push({ url: String(url), context: null, method: undefined });
      return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
    };
    await assert.rejects(kbList.execute(ctx));
    assert.equal(seen.length, 1);
    assert.ok(seen[0].url.endsWith('/read-contexts'));
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

test('kb +list preserves optional kbKind verbatim and stays compatible when omitted by legacy servers', async () => {
  const { setCliTokenManual, clearCliToken } = await import('../src/core/cli-token.js');
  const { formatOutput } = await import('../src/framework/output.js');
  const originalFetch = globalThis.fetch;
  const host = 'https://kb-list-kind-contract.invalid';
  const ctx = { ...context(), host: () => host };
  setCliTokenManual('test-kb-list-token', host);
  try {
    const newPayload = {
      items: [
        {
          scope: 'company',
          name: 'Project Semantics',
          kbKind: 'project_semantic',
          buildStatus: 'compiled',
          bindings: [{ targetType: 'project', targetId: '42' }],
        },
        {
          scope: 'company',
          name: 'Company Handbook',
          buildStatus: 'compiled',
        },
      ],
    };
    globalThis.fetch = async () => Response.json({ data: newPayload });
    const withKind = await kbList.execute(ctx);
    assert.deepEqual(JSON.parse(JSON.stringify(withKind)), newPayload);
    assert.equal(withKind.items[0].kbKind, 'project_semantic');
    assert.equal('kbKind' in withKind.items[1], false);
    const jsonEnvelope = JSON.parse(await formatOutput(withKind, 'json'));
    assert.equal(jsonEnvelope.ok, true);
    assert.deepEqual(jsonEnvelope.data, newPayload);
    const tableOutput = await formatOutput(withKind, 'table');
    assert.match(tableOutput, /kbKind/);
    assert.match(tableOutput, /project_semantic/);

    const legacyPayload = {
      items: [{ scope: 'company', name: 'Legacy KB', buildStatus: 'compiled' }],
    };
    globalThis.fetch = async () => Response.json({ data: legacyPayload });
    const withoutKind = await kbList.execute(ctx);
    assert.deepEqual(JSON.parse(JSON.stringify(withoutKind)), legacyPayload);
    const legacyEnvelope = JSON.parse(await formatOutput(withoutKind, 'json'));
    assert.equal(legacyEnvelope.ok, true);
    assert.deepEqual(legacyEnvelope.data, legacyPayload);
    const legacyTable = await formatOutput(withoutKind, 'table');
    assert.match(legacyTable, /Legacy KB/);
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

test('candidate context dry-run requires one company KB and leaves the formal body unchanged', async () => {
  const sources = [{ scope: 'company', name: 'Example' }];
  assert.deepEqual((await readContextCreate.dryRun!(context({ sources }))).body, { sources });
  assert.deepEqual(
    (await readContextCreate.dryRun!(context({ sources, candidate: 'candidate-1' }))).body,
    { sources, candidateId: 'candidate-1' },
  );
  for (const invalid of [undefined, [], [...sources, ...sources], [{ ...sources[0], scope: 'personal' }]]) {
    assert.throws(() => readContextCreate.validate!(context({ sources: invalid, candidate: 'candidate-1' })));
  }
  assert.throws(() => readContextCreate.validate!(context({ sources, candidate: '../candidate' })));
});

test('candidate create sends its dry-run body and rejects a silent formal fallback', async () => {
  const { setCliTokenManual, clearCliToken } = await import('../src/core/cli-token.js');
  const host = 'https://kb-candidate-contract.invalid';
  const ctx = {
    ...context({ sources: [{ scope: 'company', name: 'Example' }], candidate: 'candidate-1' }),
    host: () => host,
  };
  const preview = await readContextCreate.dryRun!(ctx);
  const originalFetch = globalThis.fetch;
  let received: unknown;
  let views: unknown[] = [{ viewKind: 'snapshot' }];
  setCliTokenManual('test-publication-token', host);
  try {
    globalThis.fetch = async (_url, init) => {
      received = JSON.parse(String(init?.body));
      return Response.json({ readContextId: 'opaque-context', views });
    };
    await assert.rejects(readContextCreate.execute(ctx), /candidate read context/);
    assert.deepEqual(received, preview.body);
    views = [{ viewKind: 'candidate', candidateId: 'candidate-1' }];
    assert.equal((await readContextCreate.execute(ctx)).readContextId, 'opaque-context');
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});
