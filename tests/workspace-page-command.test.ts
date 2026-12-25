import assert from 'node:assert/strict';
import { patchWorkspacePageCard, listWorkspacePageRevisions, confirmWorkspacePage, unarchiveWorkspacePage } from '../src/commands/workspace/page/index.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import workspaceCommands, {
  readPageEvidence, listWorkspacePages, getWorkspacePage,
  createWorkspacePage, updateWorkspacePage, archiveWorkspacePage,
} from '../src/commands/workspace/index.ts';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const uiFile = new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url).pathname;
const report = JSON.parse(fs.readFileSync(uiFile, 'utf8'));
const host = 'http://workspace-page.local';
function ctx(values: Record<string, unknown> = {}): RuntimeContext {
  const input: Record<string, unknown> = { workspaceId: 'space-1', pageId: 'page/1', ui: uiFile, title: 'Weekly overview', version: 2, ...values };
  return {
    has: (name: string) => Object.hasOwn(input, name) && input[name] !== undefined,
    str: (name: string) => typeof input[name] === 'string' ? input[name] as string : '',
    num: (name: string) => typeof input[name] === 'number' ? input[name] as number : 0,
    bool: (name: string) => input[name] === true,
    host: () => host,
  } as RuntimeContext;
}

test('page commands have distinct paths, documented help, and correct preview contracts', () => {
  const pageCommands = workspaceCommands.filter((command) => command.resource === 'page');
  assert.equal(pageCommands.length, 22);
  const flags = pageCommands.find(c => c.command === 'create')!.flags.map(f=>f.name);
  assert.ok(flags.includes('ui'));
  assert.ok(!flags.includes('plan') && !flags.includes('plan-json'));
  assert.equal(pageCommands.find((command) => command.command === 'read-evidence'), readPageEvidence);
  for (const retired of ['build', 'compose', 'read-missing', 'validate', 'query-preview', 'query-bind', 'query-binding', 'refresh', 'run-context', 'stage', 'approve-batch']) {
    assert.equal(pageCommands.find((command) => command.command === retired), undefined, `${retired} must be retired`);
  }
  const cases = [
    [listWorkspacePages, 'GET', '/pages', undefined],
    [getWorkspacePage, 'GET', '/pages/page%2F1', undefined],
    [createWorkspacePage, 'POST', '/pages', { title: 'Weekly overview', ui: report, visibility: 'space', shareConsent: true }],
    [updateWorkspacePage, 'PATCH', '/pages/page%2F1', { version: 2, title: 'Weekly overview', ui: report }],
    [archiveWorkspacePage, 'PATCH', '/pages/page%2F1', { version: 2, archived: true }],
  ] as const;
  for (const [command, method, suffix, body] of cases) {
    const input = ctx();
    command.validate?.(input);
    const preview = command.dryRun!(input) as { method: string; url: string; body?: unknown; params?: Record<string, unknown> };
    assert.equal(preview.method, method);
    assert.equal(preview.url, `${host}/agent/api/cli/workspace/v1/agent-spaces/space-1${suffix}`);
    if (command === createWorkspacePage) {
      const { pageKey, ...payload } = preview.body as Record<string, unknown>;
      assert.equal(typeof pageKey, 'string');
      assert.deepEqual(payload, body);
    } else {
      assert.deepEqual(preview.body, body);
    }
    assert.equal(preview.params?.target_url, `${host}/agent/api/cli/workspace/v1/target?agentSpaceId=space-1`);
    assert.ok(command.flags.every((flag) => flag.desc));
  }
});

test('updates require valid CAS and content', () => {
  for (const version of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => archiveWorkspacePage.validate!(ctx({ version })), /positive safe integer/);
  }
  assert.throws(() => updateWorkspacePage.validate!(ctx({ title: undefined, ui: undefined })), /Provide --title/);
  const titleOnly = ctx({ ui: undefined });
  assert.deepEqual((updateWorkspacePage.dryRun!(titleOnly) as { body: unknown }).body, { version: 2, title: 'Weekly overview' });
  assert.throws(() => createWorkspacePage.validate!(ctx({ ui: '/missing/report.json' })), /readable regular UTF-8 JSON/);
});

test('page writes register new space assets and leave the access of existing pages unchanged', () => {
  const created = createWorkspacePage.dryRun!(ctx()) as { body: Record<string, unknown> };
  assert.equal(created.body.visibility, 'space');
  assert.equal(created.body.shareConsent, true);
  assert.throws(() => createWorkspacePage.validate!(ctx({ shareConsent: false })), /preview/i);
  const edited = updateWorkspacePage.dryRun!(ctx({ title: undefined })) as { body: Record<string, unknown> };
  assert.deepEqual(edited.body, { version: 2, ui: report });

  const consentOnly = ctx({ title: undefined, ui: undefined, shareConsent: true });
  assert.throws(() => updateWorkspacePage.validate!(consentOnly), /Provide --title/);
});

test('UI files must be regular files within the configured byte limit before reading', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-limit-'));
  const previous = process.env.AGENT_INTERACTIVE_UI_MAX_BYTES;
  try {
    delete process.env.AGENT_INTERACTIVE_UI_MAX_BYTES;
    assert.throws(() => createWorkspacePage.validate!(ctx({ ui: temporary })), /regular/);
    const file = path.join(temporary, 'boundary.json');
    const raw = JSON.stringify({ ...report, title: 'Weekly 📊' });
    const check = (limit: number) => {
      fs.writeFileSync(file, raw + ' '.repeat(limit - Buffer.byteLength(raw)));
      createWorkspacePage.validate!(ctx({ reportFile: undefined, ui: '@' + file }));
      fs.appendFileSync(file, ' ');
      const expected = new RegExp(limit + ' bytes');
      assert.throws(() => createWorkspacePage.validate!(ctx({ reportFile: undefined, ui: file })), expected);
    };
    check(10 * 1024 * 1024);
    process.env.AGENT_INTERACTIVE_UI_MAX_BYTES = '512';
    check(512);
  } finally {
    if (previous === undefined) delete process.env.AGENT_INTERACTIVE_UI_MAX_BYTES;
    else process.env.AGENT_INTERACTIVE_UI_MAX_BYTES = previous;
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test('page authoring rejects blocks in place of the current UI before transport', async () => {
  const { ui, ...rest } = report;
  const blocks = ui.map(({ _type, ...block }: Record<string, unknown>) => ({ ...block, type: _type }));
  for (const command of [updateWorkspacePage, createWorkspacePage]) {
    for (const schemaVersion of [2, 3]) {
      const input = ctx({ ui: JSON.stringify({ ...rest, schemaVersion, blocks }) });
      assert.throws(() => command.dryRun!(input), /A2UI v3/, command.command);
      await assert.rejects(async () => command.execute(input), /A2UI v3/, command.command);
    }
    const current = command.dryRun!(ctx()) as { body: { ui: unknown } };
    assert.deepEqual(current.body.ui, report);
  }
});

test('invalid UI envelopes fail locally before any network request', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-input-'));
  try {
    for (const invalid of ['{', '[]']) {
      const input = path.join(temporary, 'report.json');
      fs.writeFileSync(input, invalid);
      assert.throws(() => createWorkspacePage.validate!(ctx({ ui: input })), /ui/);
    }
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});

test('page transport resolves target first, uses CLI auth, preserves payloads and conflict errors', async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-runtime-'));
  const previousRoot = process.env.SANDBOX_RUNTIME_ROOT;
  const previousBase = process.env.TE_CLAUDE_BASE_PATH;
  const originalFetch = globalThis.fetch;
  try {
    fs.mkdirSync(path.join(temporary, '.ae-config'));
    fs.writeFileSync(path.join(temporary, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'cli_page_test' }));
    process.env.SANDBOX_RUNTIME_ROOT = temporary;
    delete process.env.TE_CLAUDE_BASE_PATH;
    clearCliToken(host);
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const cardFile = path.join(temporary, 'card.json');
    fs.writeFileSync(cardFile, JSON.stringify({ id: 'summary', _type: 'Text', text: 'New' }));
    let conflict = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/v1/ta/cli/token/renew')) return new Response(JSON.stringify({ return_code: 0 }));
      assert.equal(new Headers(init?.headers).get('cli-token'), 'cli_page_test');
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/target?')) return Response.json({ ok: true, data: { agentSpaceId: 'space-1', spaceType: 'shared', role: 'MEMBER' } });
      if (conflict) return Response.json({ ok: false, error: { type: 'api', code: 'PAGE_VERSION_CONFLICT', message: 'Version conflict' } }, { status: 409 });
      return Response.json({ ok: true, data: { pageId: 'saved', version: 3, url: '/pages/saved', replayed: false } });
    }) as typeof fetch;
    for (const command of [listWorkspacePages, getWorkspacePage, createWorkspacePage, updateWorkspacePage, archiveWorkspacePage]) {
      calls.length = 0;
      const input = ctx();
      const result = await command.execute(input) as any;
      assert.equal(result.pageId, 'saved');
      assert.equal(calls.length, 2);
      if (command === createWorkspacePage || command === updateWorkspacePage) {
        assert.equal(result.browserUrl, host + '/agent/workspace/resident?agentSpaceId=space-1&pageId=' + (command === createWorkspacePage ? 'saved' : 'page%2F1'));
      }
      assert.match(calls[0].url, /\/target\?/);
      assert.match(calls[1].url, /\/agent-spaces\/space-1\/pages/);
      const previewBody = (command.dryRun!(input) as { body: Record<string, unknown> }).body;
      const sent = calls.at(-1)!.body as Record<string, unknown>;
      if (command === createWorkspacePage) {
        assert.notEqual(sent.pageKey, previewBody.pageKey);
        assert.deepEqual(sent, { ...previewBody, pageKey: sent.pageKey });
      } else {
        assert.deepEqual(sent, previewBody);
      }
    }
    for (const command of [patchWorkspacePageCard, listWorkspacePageRevisions, confirmWorkspacePage, unarchiveWorkspacePage]) {
      calls.length = 0;
      const input = ctx({ card: `@${cardFile}`, blockId: 'summary' });
      const preview = command.dryRun!(input) as { body?: unknown; method: string; url: string };
      await command.execute(input);
      assert.equal(calls.length, 2);
      assert.equal(calls[1].method, preview.method);
      assert.equal(new URL(calls[1].url).search, new URL(preview.url).search);
      assert.deepEqual(calls[1].body, preview.body);
    }
    conflict = true;
    calls.length = 0;
    await assert.rejects(updateWorkspacePage.execute(ctx()), (error: any) => error.code === 'PAGE_VERSION_CONFLICT' && error.status === 409);
    assert.equal(calls.length, 2, 'CAS conflicts must not retry');
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
    if (previousRoot === undefined) delete process.env.SANDBOX_RUNTIME_ROOT;
    else process.env.SANDBOX_RUNTIME_ROOT = previousRoot;
    if (previousBase === undefined) delete process.env.TE_CLAUDE_BASE_PATH;
    else process.env.TE_CLAUDE_BASE_PATH = previousBase;
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test('workspace commands reject retired options before a request', () => {
  for (const [resource, command, flag, value] of [
    ['asset', 'upload', '--csv-part-bytes', '1048576'],
    ['page', 'create', '--page-key', 'manual'],
    ['page', 'create', '--page-keys', '["a","b"]'],
    ['page', 'context', '--files', '["data.csv"]'],
    ['page', 'context', '--source-ids', '[]'],
  ]) {
    const result = spawnSync(process.execPath, [
      '--import', 'tsx', 'src/index.ts', '--no-update-check', 'workspace', resource, command, flag, value,
      ...(resource === 'asset' ? ['--file', 'tests/fixtures/local-data/01_normal_ecommerce.csv'] : []),
      '--workspace-id', 'space-a', '--host', host, '--dry-run',
    ], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown option/i);
    assert.ok(result.stderr.includes(flag));
  }
});

test('create and update reject retired visibility flags before any page write', () => {
  for (const action of ['create', 'update']) {
    const args = ['--import', 'tsx', 'src/index.ts', '--no-update-check', 'workspace', 'page', action];
    const help = spawnSync(process.execPath, [...args, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0, help.stderr);
    assert.doesNotMatch(help.stdout, /--visibility|--report-file|--page-key/);
    for (const flag of ['--ui', '--stdin', '--title', '--space', ...(action === 'create' ? [] : ['--page-id', '--version'])]) {
      assert.ok(help.stdout.includes(flag), flag);
    }
    const target = action === 'update' ? ['--page-id', 'page-a', '--version', '2'] : [];
    for (const value of ['private', 'space']) {
      const result = spawnSync(process.execPath, [
        ...args, '--workspace-id', 'space-a', '--host', host, ...target, '--ui', uiFile,
        '--visibility', value, '--dry-run',
      ], { encoding: 'utf8' });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /unknown option ['"]?--visibility/i);
      assert.doesNotMatch(result.stdout, /"visibility"|"pageId"/);
    }
  }
});

test('Skill keeps native pages distinct and links a raw v3 fixture', () => {
  const reference = fs.readFileSync(new URL('../skills/ae-page-builder/references/pages-and-datasources.md', import.meta.url), 'utf8');
  const skill = fs.readFileSync(new URL('../skills/ae-page-builder/SKILL.md', import.meta.url), 'utf8');
  assert.doesNotMatch(skill + reference, /--visibility/);
  assert.match(skill, /private preview[^\n]*do not (?:run|call|use) `page create`/i);
  assert.match(reference, /OWNER\/ADMIN/);
  assert.match(reference, /409/);
  assert.match(reference, /No sharing confirmation/);
  assert.match(reference, /not create conversations/);
  assert.equal(report.schemaVersion, 3);
  assert.equal(report.ui[0]._type, 'Text');
  assert.equal(report.ui[0].text, 'Weekly overview');
});

assert.equal(archiveWorkspacePage.risk, 'high-risk-write');

test('piped UI derives its title once and dry-run describes workspace visibility without resolving it', () => {
  const args = ['--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'create', '--workspace-id', 'space-a', '--host', host, '--stdin', '--dry-run'];
  const env = { ...process.env, AGENT_INTERACTIVE_UI_MAX_BYTES: '300000' };
  const input = JSON.stringify(report).padEnd(300000);
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', env, input });
  assert.equal(result.status,0,result.stderr);
  const preview = JSON.parse(result.stdout).data;
  assert.equal(preview.body.title, report.title);
  assert.equal(preview.body.visibility, 'space');
  assert.equal(preview.body.shareConsent, true);
  assert.deepEqual(preview.body.ui, report);
  const oversized = spawnSync(process.execPath, args, { encoding: 'utf8', env, input: input + ' ' });
  assert.equal(oversized.status, 1);
  assert.match(JSON.parse(oversized.stderr || oversized.stdout).error.message, /300000 bytes/);
});

test('CLI applies the trimmed title limit without changing the imported title', () => {
  const title = 'a'.repeat(120);
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'create', '--workspace-id', 'space-a', '--host', host, '--ui', uiFile, '--title', ` ${title} `, '--dry-run'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const preview = JSON.parse(result.stdout).data;
  assert.equal(preview.body.title, title);
  assert.deepEqual(preview.body.ui, report);
});

test('non-regular UI inputs fail without blocking on a named pipe', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-page-pipe-'));
  try {
    const file = path.join(dir, 'input.fifo');
    const created = spawnSync('mkfifo', [file], { encoding: 'utf8' });
    assert.equal(created.status, 0, created.stderr);
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/index.ts', 'workspace', 'page', 'create', '--workspace-id', 'space-a', '--host', host, '--title', 'Pipe', '--ui', file, '--dry-run'], { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.error, undefined, 'A named pipe must be rejected before a blocking read');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /regular/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('page create and update preserve custom donut labels alongside default donuts', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'donut-page-'));
  const file = path.join(directory, 'page.json');
  const chart = { id: 'distribution', _type: 'Chart', title: 'Distribution', datasetId: 'slices',
    chartType: 'donut', x: 'category', series: ['amount'] };
  const donutLabel = { mode: 'list', content: ['category', 'percent'], showTotal: false };
  const page = {
    ...report,
    datasets: [{
      id: 'slices',
      columns: [
        { key: 'category', label: 'Category', type: 'string', nullable: false },
        { key: 'amount', label: 'Amount', type: 'number', nullable: false, additive: true, format: 'number' },
      ],
      rows: Array.from('ABCDEFGHIJKL', (category, i) => ({ rowId: category, values: { category, amount: 12 - i } })),
    }],
    ui: [chart, { ...chart, id: 'details', title: 'Details', donutLabel }],
  };
  try {
    fs.writeFileSync(file, JSON.stringify(page));
    for (const command of [createWorkspacePage, updateWorkspacePage]) {
      const input = ctx({ ui: file });
      command.validate!(input);
      const { body } = command.dryRun!(input) as { body: { ui: unknown } };
      assert.deepEqual(body.ui, page);
    }
    for (const invalid of [
      { chartType: 'bar', donutLabel },
      { donutLabel: { mode: 'left' } },
      { donutLabel: { position: 'bottom' } },
      { donutLabel: { content: [] } },
      { donutLabel: { content: ['value', 'value'] } },
    ]) {
      fs.writeFileSync(file, JSON.stringify({ ...page, ui: [{ ...chart, ...invalid }] }));
      assert.throws(() => createWorkspacePage.validate!(ctx({ ui: file })), { code: 'A2UI_VIEW_INVALID' });
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('create and update preserve a single multi-target local control without binding a query', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-filter-'));
  const file = path.join(dir, 'page.json');
  const targets = [{ datasetId: 'first', column: 'author' }, { datasetId: 'second', column: 'assignee' }];
  const ui = { ...report,
    datasets: targets.map(({ datasetId, column }) => ({
      id: datasetId, columns: [{ key: column, label: column, type: 'string', nullable: true }], rows: [],
    })),
    controls: [{ id: 'contact', kind: 'filter', type: 'select', label: 'Contact',
      ...targets[0], additionalTargets: [targets[1]] }],
  };
  try {
    for (const command of [createWorkspacePage, updateWorkspacePage]) {
      fs.writeFileSync(file, JSON.stringify(ui));
      const preview = command.dryRun!(ctx({ ui: '@' + file })) as { body: { ui: unknown } };
      assert.deepEqual(preview.body.ui, ui);
      assert.equal('parameterBindings' in preview.body, false);
      fs.writeFileSync(file, JSON.stringify({ ...ui, parameterBindings: [
        { controlId: 'contact', targetKey: 'warehouse', paramName: 'owner' },
      ] }));
      assert.throws(() => command.validate!(ctx({ ui: '@' + file })), /contact.*parameterBindings/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
